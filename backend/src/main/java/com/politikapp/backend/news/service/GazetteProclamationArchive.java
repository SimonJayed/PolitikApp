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

/** Finds an official archival copy of a Gazette proclamation using the issue's date, number, and saved description. */
final class GazetteProclamationArchive {
    static final String HOST = "elibrary.judiciary.gov.ph";
    private static final URI ROOT = URI.create("https://" + HOST);
    private static final Pattern GAZETTE_PATH = Pattern.compile(
            "^/(\\d{4})/(\\d{2})/(\\d{2})/proclamation-no-(\\d+)-s-\\1/?$");
    private static final DateTimeFormatter MONTH = DateTimeFormatter.ofPattern("MMM/uuuu", Locale.ENGLISH);
    private static final DateTimeFormatter ISSUE_DATE = DateTimeFormatter.ofPattern("MMMM dd, uuuu", Locale.ENGLISH);
    private final ApprovedSourceClient client;
    private final GovernmentSource archive = new GovernmentSource();

    GazetteProclamationArchive(ApprovedSourceClient client) {
        this.client = client;
        archive.setBaseUrl(ROOT.toString());
    }

    OriginalArticleService.OriginalView find(URI gazette, String savedText) throws IOException {
        if (!"officialgazette.gov.ph".equalsIgnoreCase(gazette.getHost())
                && !"www.officialgazette.gov.ph".equalsIgnoreCase(gazette.getHost())) return null;
        var issue = GAZETTE_PATH.matcher(gazette.getPath());
        if (!issue.matches()) return null;
        var date = LocalDate.parse(issue.group(1) + "-" + issue.group(2) + "-" + issue.group(3));
        String number = "PROCLAMATION NO. " + issue.group(4);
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
                || !OriginalArticleService.normalized(heading.text().replace("[", "").replace("]", "")).equalsIgnoreCase(expected)
                || !words(description.text()).equalsIgnoreCase(words(savedText))) {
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

    private static String words(String text) {
        // The archive transcription can differ in punctuation around the same description.
        return OriginalArticleService.normalized(text.replaceAll("[\\p{P}]+", " "));
    }
}
