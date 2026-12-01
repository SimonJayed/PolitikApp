package com.politikapp.backend.news.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.politikapp.backend.news.entity.GovernmentSource;
import java.io.IOException;
import java.net.URI;
import java.time.DateTimeException;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Semaphore;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Element;
import org.jsoup.nodes.Node;
import org.jsoup.nodes.TextNode;
import org.springframework.stereotype.Service;

@Service
public class OriginalArticleService {
    private static final long CACHE_MILLIS = Duration.ofMinutes(10).toMillis();
    private static final int CACHE_LIMIT = 64;
    private final NewsService news;
    private final ApprovedSourceClient client;
    private final SourceTextExtractor extractor;
    private final ObjectMapper json;
    private final GazetteIssuanceArchive gazetteArchive =
            new GazetteIssuanceArchive(new ApprovedSourceClient(GazetteIssuanceArchive.HOST));
    private final Semaphore recoverySlots = new Semaphore(3);
    private final Map<UUID, CachedOriginal> cache = new LinkedHashMap<>(16, .75f, true);

    public OriginalArticleService(NewsService news, ApprovedSourceClient client, SourceTextExtractor extractor, ObjectMapper json) {
        this.news = news;
        this.client = client;
        this.extractor = extractor;
        this.json = json;
    }

    public OriginalView read(UUID id) {
        // Validate publication for every read, even when a restored layout is cached.
        StoredOriginal saved = news.originalSnapshot(id);
        var stored = storedView(saved.metadata(), json);
        String storedHtml = stored.html();
        if (hasLayout(storedHtml) || saved.text() == null || saved.text().isBlank()) {
            return stored;
        }
        var fallback = new OriginalView(saved.text().matches("(?s).*\\r?\\n[^\\S\\r\\n]*\\r?\\n.*") ? null : storedHtml);

        var previous = cached(id, saved);
        if (previous != null) return previous.view();
        if (!recoverySlots.tryAcquire()) return fallback;
        try {
            var restored = recover(saved, client, extractor, gazetteArchive);
            if (restored != null) {
                synchronized (cache) {
                    cache.put(id, new CachedOriginal(saved, restored, System.currentTimeMillis() + CACHE_MILLIS));
                    if (cache.size() > CACHE_LIMIT) cache.remove(cache.keySet().iterator().next());
                }
            }
            if (restored == null) restored = fallback;
            return restored;
        } finally {
            recoverySlots.release();
        }
    }

    private CachedOriginal cached(UUID id, StoredOriginal saved) {
        synchronized (cache) {
            var hit = cache.get(id);
            return hit != null && hit.expiresAt() > System.currentTimeMillis() && hit.saved().equals(saved) ? hit : null;
        }
    }

    static OriginalView storedView(String metadata, ObjectMapper json) {
        if (metadata == null) return new OriginalView(null);
        try {
            var root = json.readTree(metadata);
            if (root == null) return new OriginalView(null);
            var source = root.path("sourceMetadata");
            String html = source.path("originalHtml").asText(null);
            String archiveUrl = source.path("originalArchiveUrl").asText(null);
            return new OriginalView(html == null || html.isBlank() ? null : html, archiveUrl);
        } catch (JsonProcessingException failure) {
            return new OriginalView(null);
        }
    }

    static boolean hasLayout(String html) {
        if (html == null) return false;
        var body = Jsoup.parseBodyFragment(html).body();
        return body.select("p, div, section, blockquote, li, dt, dd, pre, h1, h2, h3, h4, h5, h6").stream()
                .filter(block -> !block.text().isBlank())
                .filter(block -> block.getAllElements().stream().skip(1).noneMatch(Element::isBlock))
                .limit(2).count() == 2
                || body.select("br").stream().anyMatch(br -> textBeside(br, false) && textBeside(br, true));
    }

    private static boolean textBeside(Node from, boolean forward) {
        for (Node node = forward ? from.nextSibling() : from.previousSibling();
                node != null; node = forward ? node.nextSibling() : node.previousSibling()) {
            if (node instanceof TextNode text && !text.isBlank()) return true;
            if (node instanceof Element element && !element.text().isBlank()) return true;
        }
        return false;
    }

    static OriginalView recover(StoredOriginal saved, ApprovedSourceClient client, SourceTextExtractor extractor,
                                GazetteIssuanceArchive gazetteArchive) {
        if (saved.text() == null || saved.text().isBlank()) return null;
        try {
            var uri = URI.create(saved.url());
            String html = recoverPublisher(saved, uri, client, extractor);
            if (hasLayout(html)) return new OriginalView(html);
            return gazetteArchive.find(uri, saved.text());
        } catch (IOException | IllegalArgumentException | DateTimeException failure) {
            return null;
        }
    }

    private static String recoverPublisher(StoredOriginal saved, URI uri, ApprovedSourceClient client, SourceTextExtractor extractor) {
        try {
            var source = new GovernmentSource();
            source.setBaseUrl(saved.baseUrl());
            var downloaded = client.get(source, uri);
            var extracted = extractor.extract(downloaded);
            String text = normalized(saved.text());
            // Older stores sometimes included the publisher header and footer. Verify the complete
            // source-marked body appears intact before omitting the surrounding page chrome.
            String body = normalized(extracted.legacyText());
            boolean exactMatch = text.equals(body) || text.equals(normalized(extracted.text()));
            boolean wrappedBody = extracted.scopedBody() && !body.isBlank()
                    && (" " + text + " ").contains(" " + body + " ");
            boolean gazetteExcerpt = extracted.scopedBody()
                    && GazetteIssuanceArchive.matchesPublisherExcerpt(uri, downloaded.uri(), extracted.originalHtml(), saved.text());
            return exactMatch || wrappedBody || gazetteExcerpt ? extracted.originalHtml() : null;
        } catch (IOException | IllegalArgumentException failure) {
            return null;
        }
    }

    static String normalized(String text) {
        return text == null ? "" : text.replaceAll("[\\s\\p{Z}]+", " ").strip();
    }

    record StoredOriginal(String url, String baseUrl, String text, String metadata) {}
    record CachedOriginal(StoredOriginal saved, OriginalView view, long expiresAt) {}
    public record OriginalView(String html, String archiveUrl) {
        OriginalView(String html) { this(html, null); }
    }
}
