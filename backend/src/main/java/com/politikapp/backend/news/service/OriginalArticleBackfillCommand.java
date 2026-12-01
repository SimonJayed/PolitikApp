package com.politikapp.backend.news.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.net.URI;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Properties;
import java.util.Set;
import java.util.UUID;
import org.jsoup.Jsoup;

/** Runs outside the web application. Previews by default and updates only layout metadata. */
public final class OriginalArticleBackfillCommand {
    private static final Set<String> SOURCES = Set.of("da.gov.ph", "officialgazette.gov.ph");
    private static final String SOURCE_HOSTS = "da.gov.ph,www.da.gov.ph,officialgazette.gov.ph,www.officialgazette.gov.ph";
    private static final String READ = """
            select a.source_url, s.base_url, a.original_content, a.extraction_data, a.source_id
              from public.news_articles a join public.government_sources s on s.id = a.source_id
             where a.id = ? and a.status = 'PUBLISHED'
               and a.reviewed_by is not null and a.reviewed_at is not null and a.published_at is not null
            """;
    private static final String UPDATE = """
            update public.news_articles set extraction_data = ?
             where id = ? and source_id = ? and status = 'PUBLISHED'
               and reviewed_by is not null and reviewed_at is not null and published_at is not null
               and source_url = ? and original_content is not distinct from ?
               and extraction_data is not distinct from ?
               and exists (select 1 from public.government_sources s where s.id = news_articles.source_id and s.base_url = ?)
            """;

    private OriginalArticleBackfillCommand() {}

    public static void main(String[] args) throws Exception {
        var ids = new LinkedHashSet<UUID>();
        boolean apply = false;
        for (String arg : args) {
            if ("--apply".equals(arg)) apply = true;
            else ids.add(UUID.fromString(arg));
        }
        if (ids.isEmpty()) throw new IllegalArgumentException("Supply published DA or Gazette article IDs.");
        var settings = new Properties();
        if (Files.isRegularFile(Path.of(".env"))) {
            try (var input = Files.newBufferedReader(Path.of(".env"))) { settings.load(input); }
        }
        var snapshots = new ArrayList<Article>();
        try (var connection = connect(settings)) {
            connection.setReadOnly(true);
            connection.setAutoCommit(false);
            for (UUID id : ids) {
                var row = read(connection, id);
                if (row != null) snapshots.add(row);
                else System.out.println(id + " SKIPPED (unpublished, missing, or outside the requested sources)");
            }
            connection.rollback();
        }

        var json = new ObjectMapper();
        var source = new ApprovedSourceClient(SOURCE_HOSTS);
        var archive = new GazetteIssuanceArchive(new ApprovedSourceClient(GazetteIssuanceArchive.HOST));
        var extractor = new SourceTextExtractor();
        var updates = new ArrayList<Update>();
        for (var row : snapshots) {
            var saved = row.original();
            if (OriginalArticleService.hasLayout(OriginalArticleService.storedView(saved.metadata(), json).html())) {
                System.out.println(row.id() + " ALREADY_STRUCTURED");
                continue;
            }
            var view = OriginalArticleService.recover(saved, source, extractor, archive);
            if (view == null) {
                System.out.println(row.id() + " NO_VERIFIED_LAYOUT " + saved.url());
                continue;
            }
            String metadata = merge(saved.metadata(), view, json);
            if (metadata == null) {
                System.out.println(row.id() + " SKIPPED (existing metadata is malformed)");
                continue;
            }
            updates.add(new Update(row, metadata));
            int paragraphs = Jsoup.parseBodyFragment(view.html()).select("p").size();
            System.out.printf("%s READY paragraphs=%d %s%n", row.id(), paragraphs,
                    view.archiveUrl() == null ? saved.url() : view.archiveUrl());
        }
        if (apply && !updates.isEmpty()) {
            try (var connection = connect(settings)) {
                write(connection, updates);
            }
        } else {
            System.out.printf("%s prepared=%d%n", apply ? "APPLY" : "PREVIEW (read-only)", updates.size());
        }
    }

    private static Connection connect(Properties settings) throws SQLException {
        return DriverManager.getConnection(setting(settings, "DATABASE_URL"),
                setting(settings, "DATABASE_USERNAME"), setting(settings, "DATABASE_PASSWORD"));
    }

    private static String setting(Properties settings, String key) {
        String value = System.getenv(key);
        if (value == null) value = settings.getProperty(key);
        return value == null ? null : value.strip().replaceFirst("^(['\"])(.*)\\1$", "$2");
    }

    private static Article read(Connection connection, UUID id) throws SQLException {
        try (var statement = connection.prepareStatement(READ)) {
            statement.setObject(1, id);
            try (var rows = statement.executeQuery()) {
                if (!rows.next()) return null;
                var original = new OriginalArticleService.StoredOriginal(
                        rows.getString(1), rows.getString(2), rows.getString(3), rows.getString(4));
                if (!SOURCES.contains(host(original.url())) || !host(original.url()).equals(host(original.baseUrl()))) return null;
                return new Article(id, rows.getObject(5, UUID.class), original);
            }
        }
    }

    private static String host(String value) {
        try {
            String host = URI.create(value).getHost();
            return host == null ? "" : host.toLowerCase(Locale.ROOT).replaceFirst("^www\\.", "");
        } catch (IllegalArgumentException | NullPointerException invalid) {
            return "";
        }
    }

    static String merge(String metadata, OriginalArticleService.OriginalView view, ObjectMapper json) {
        try {
            var root = metadata == null || metadata.isBlank() ? json.createObjectNode() : json.readTree(metadata);
            if (!(root instanceof ObjectNode object)) return null;
            if (object.has("sourceMetadata") && !object.path("sourceMetadata").isObject()) return null;
            var source = object.withObjectProperty("sourceMetadata");
            source.put("originalHtml", view.html());
            if (view.archiveUrl() == null) source.remove("originalArchiveUrl");
            else source.put("originalArchiveUrl", view.archiveUrl());
            return object.toString();
        } catch (com.fasterxml.jackson.core.JsonProcessingException malformed) {
            return null;
        }
    }

    static void write(Connection connection, List<Update> updates) throws SQLException {
        connection.setAutoCommit(false);
        try (var statement = connection.prepareStatement(UPDATE)) {
            for (var update : updates) {
                var row = update.article();
                var saved = row.original();
                statement.setString(1, update.metadata());
                statement.setObject(2, row.id());
                statement.setObject(3, row.sourceId());
                statement.setString(4, saved.url());
                statement.setString(5, saved.text());
                statement.setString(6, saved.metadata());
                statement.setString(7, saved.baseUrl());
                if (statement.executeUpdate() != 1) {
                    throw new SQLException("Article changed since preview; batch rolled back for " + row.id());
                }
            }
            connection.commit();
        } catch (SQLException failure) {
            connection.rollback();
            throw failure;
        }
        System.out.println("APPLIED updated=" + updates.size());
    }

    record Article(UUID id, UUID sourceId, OriginalArticleService.StoredOriginal original) {}
    record Update(Article article, String metadata) {}
}
