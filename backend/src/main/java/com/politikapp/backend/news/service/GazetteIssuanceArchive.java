package com.politikapp.backend.news.service;

import com.politikapp.backend.news.entity.GovernmentSource;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.URI;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.Locale;
import java.util.regex.Pattern;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import org.jsoup.nodes.Node;

/** Verifies archival copies against the Gazette issue's date, number, and saved description. */
final class GazetteIssuanceArchive {
    static final String HOST = "elibrary.judiciary.gov.ph";
    private static final URI ROOT = URI.create("https://" + HOST);
    private static final Pattern GAZETTE_PATH = Pattern.compile(
            "^/(\\d{4})/(\\d{2})/(\\d{2})/(proclamation|executive-order|memorandum-circular)-no-(\\d+)-s-\\1/?$");
    private static final DateTimeFormatter MONTH = DateTimeFormatter.ofPattern("MMM/uuuu", Locale.ENGLISH);
    private static final DateTimeFormatter ISSUE_DATE = DateTimeFormatter.ofPattern("MMMM dd, uuuu", Locale.ENGLISH);
    private final ApprovedSourceClient client;
    private final GovernmentSource archive = new GovernmentSource();
    private final ApprovedSourceClient lawphil = new ApprovedSourceClient("lawphil.net");

    GazetteIssuanceArchive(ApprovedSourceClient client) {
        this.client = client;
        archive.setBaseUrl(ROOT.toString());
    }

    OriginalArticleService.OriginalView find(URI gazette, String savedText) throws IOException {
        var issue = issue(gazette);
        if (issue == null) return null;
        if ("executive-order".equals(issue.type())) return executiveOrder(issue, savedText);
        if (!"proclamation".equals(issue.type())) return null;
        var date = issue.date();
        String number = issue.numberLabel();
        var index = page(ROOT.resolve("/thebookshelf/docmonth/" + MONTH.format(date) + "/7"));
        var links = index.select("a[href*=/thebookshelf/showdocs/7/]").stream()
                .filter(link -> number.equalsIgnoreCase(link.select("strong").text()))
                .map(link -> link.absUrl("href"))
                .filter(link -> link.matches("https://" + Pattern.quote(HOST) + "/thebookshelf/showdocs/7/\\d+"))
                .distinct().toList();
        if (links.size() != 1) return null;

        var document = page(URI.create(links.get(0)));
        var content = document.selectFirst("#left .single_content");
        if (content == null) return null;
        var heading = content.selectFirst("h2");
        var description = content.selectFirst("h3");
        String expected = number + ", " + ISSUE_DATE.format(date);
        if (heading == null || description == null
                || !withoutBrackets(heading.text()).equalsIgnoreCase(expected)
                || !descriptionMatches(description.text(), savedText, number)) {
            return null;
        }

        var start = heading;
        while (start.parent() != content) start = start.parent();
        var body = new Element("div");
        for (Node node = start; node != null; node = node.nextSibling()) {
            body.appendChild(node.clone());
        }
        if (body.select("p").stream().noneMatch(paragraph -> !paragraph.text().isBlank())) return null;
        String html = SourceTextExtractor.originalHtml(body, document.baseUri(), "");
        return html.length() <= 180_000 ? new OriginalArticleService.OriginalView(html, document.baseUri()) : null;
    }

    private Document page(URI uri) throws IOException {
        var download = client.get(archive, uri);
        return Jsoup.parse(new ByteArrayInputStream(download.bytes()), null, download.uri().toString());
    }

    private OriginalArticleService.OriginalView executiveOrder(Issue issue, String savedText) throws IOException {
        var source = new GovernmentSource();
        source.setBaseUrl("https://lawphil.net");
        int year = issue.date().getYear();
        var uri = URI.create(source.getBaseUrl() + "/executive/execord/eo" + year + "/eo_" + issue.number() + "_" + year + ".html");
        var download = lawphil.get(source, uri);
        var document = Jsoup.parse(new ByteArrayInputStream(download.bytes()), null, download.uri().toString());
        String label = issue.numberLabel() + ", " + ISSUE_DATE.format(issue.date());
        for (var section : document.select("blockquote")) {
            // An unclosed inline tag can wrap later paragraphs in this older archive template.
            var paragraphs = section.select("p");
            for (int i = 0; i + 1 < paragraphs.size(); i++) {
                if (!withoutBrackets(paragraphs.get(i).text()).equalsIgnoreCase(label)) continue;
                if (!descriptionMatches(paragraphs.get(i + 1).text(), savedText, issue.numberLabel())) return null;
                var body = section.clone();
                body.select("a.id, a[href=#top]").remove();
                String html = SourceTextExtractor.originalHtml(body, document.baseUri(), "");
                return html.length() <= 180_000 && OriginalArticleService.hasLayout(html)
                        ? new OriginalArticleService.OriginalView(html, document.baseUri()) : null;
            }
        }
        return null;
    }

    static boolean matchesPublisherExcerpt(URI original, URI downloaded, String html, String savedText) {
        var expected = issue(original);
        if (expected == null || !expected.equals(issue(downloaded)) || html == null || savedText == null) return false;
        return Jsoup.parseBodyFragment(html).select("p, h1, h2, h3, h4, h5, h6").stream()
                .limit(12)
                .anyMatch(block -> !block.text().isBlank() && descriptionMatches(block.text(), savedText, expected.numberLabel()));
    }

    private static Issue issue(URI gazette) {
        if (!"officialgazette.gov.ph".equalsIgnoreCase(gazette.getHost())
                && !"www.officialgazette.gov.ph".equalsIgnoreCase(gazette.getHost())) return null;
        var match = GAZETTE_PATH.matcher(gazette.getPath());
        if (!match.matches()) return null;
        var date = LocalDate.parse(match.group(1) + "-" + match.group(2) + "-" + match.group(3));
        return new Issue(date, match.group(4), match.group(5));
    }

    private static String withoutBrackets(String value) {
        return OriginalArticleService.normalized(value.replace("[", "").replace("]", ""));
    }

    private static String words(String text) {
        // The archive transcription can differ in punctuation around the same description.
        return OriginalArticleService.normalized(org.jsoup.parser.Parser.unescapeEntities(text, false)
                .replaceAll("[\\p{P}]+", " ")).toUpperCase(Locale.ROOT);
    }

    private static boolean descriptionMatches(String archiveDescription, String savedText, String number) {
        // Gazette excerpts sometimes include the masthead and repeat the number before the description.
        var saved = words(savedText).replaceFirst("^(?:MALACAÑAN PALACE MANILA BY THE PRESIDENT OF THE PHILIPPINES "
                + "|OFFICE OF THE PRESIDENT OF THE PHILIPPINES MALACAÑANG )"
                + Pattern.quote(words(number)) + " ", "");
        return !saved.isBlank() && words(archiveDescription).equals(saved);
    }

    private record Issue(LocalDate date, String type, String number) {
        String numberLabel() { return type.replace('-', ' ').toUpperCase(Locale.ROOT) + " NO. " + number; }
    }
}
