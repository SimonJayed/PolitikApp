package com.politikapp.backend.news.service;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.politikapp.backend.news.entity.GovernmentSource;
import com.politikapp.backend.news.entity.NewsArticle;
import com.politikapp.backend.news.repository.NewsCommentRepository;
import com.politikapp.backend.news.repository.CommentVoteRepository;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import org.junit.jupiter.api.Test;

class NewsPresentationTests {
    private SourceTextExtractor.Extracted extract(String html) throws Exception {
        return new SourceTextExtractor().extract(new ApprovedSourceClient.Download(html.getBytes(StandardCharsets.UTF_8),
                "text/html", URI.create("https://www.da.gov.ph/news/aid")));
    }

    @Test
    void extractsPermittedOriginalImageAndSeparatesMetadataFromBody() throws Exception {
        var extracted = extract("""
                <html><head><meta property="og:image" content="/photos/aid.jpg"><meta name="author" content="DA Press Office">
                <meta property="article:published_time" content="2026-10-25T08:00:00+08:00"></head><body>
                <article><h1>Government launches agriculture assistance</h1><p class="byline">Author: DA Press Office | 25 October 2026</p>
                <p>Farmers will receive PHP 50 million in assistance. Applications open in November.</p><div class="social-share">Share this post on Facebook</div></article>
                <footer>All content is in the public domain unless otherwise stated.</footer></body></html>
                """);
        assertEquals("DA Press Office", extracted.author());
        assertEquals(Instant.parse("2026-10-25T00:00:00Z"), extracted.publishedAt());
        assertNotNull(extracted.image());
        assertEquals("https://www.da.gov.ph/photos/aid.jpg", extracted.image().url());
        assertEquals("https://www.da.gov.ph/news/aid", extracted.image().sourceUrl());
        assertFalse(extracted.text().contains("Author:"));
        assertFalse(extracted.text().contains("Share this"));
        assertFalse(extracted.text().contains("Government launches agriculture assistance"));
        assertTrue(extracted.text().contains("PHP 50 million"));
    }

    @Test
    void removesInlineBylineAndDateWithoutDeletingTheActualSentence() throws Exception {
        var extracted = extract("<article><h1>Agriculture assistance announcement</h1><p>Author: DA Press Office | 25 October 2026 Agriculture Secretary announced support for farmers.</p></article>");
        assertEquals("Agriculture Secretary announced support for farmers.", extracted.text());
        assertEquals("Government launches aid to residents.", SourceTextExtractor.cleanLeadingMetadata("Government launches aid to residents.", "Government launches aid"));
    }

    @Test
    void omitsImagesWhenRightsAreUnknownRestrictedOrNotFromTheSource() throws Exception {
        assertNull(extract("<head><meta property='og:image' content='/photo.jpg'></head><article>Source text</article>").image());
        for (String meta : new String[]{"<meta name='robots' content='noimageindex'>", "<meta name='copyright' content='All rights reserved'>"}) {
            assertNull(extract("<head><meta property='og:image' content='/photo.jpg'>" + meta + "</head><body>All content is in the public domain<article>Source text</article></body>").image());
        }
        for (String url : new String[]{"https://unrelated.example/photo.jpg", "javascript:alert(1)", "/assets/logo.png"}) {
            assertNull(extract("<head><meta property='og:image' content='" + url + "'></head><body>All content is in the public domain</body>").image());
        }
        assertNull(extract("<head><meta property='og:image' content='/photo.jpg'></head><body><figcaption>Photo courtesy of Reuters</figcaption>All content is in the public domain</body>").image());
    }

    @Test
    void preservesImageCaptionAndDoesNotInventAPhotographer() throws Exception {
        var result = extract("<article><h1>Government project update</h1><figure><img src='/photo.jpg' alt='Project site'><figcaption>Project site in the province.</figcaption></figure></article><footer>All content is in the public domain</footer>");
        assertEquals("Project site", result.image().alt());
        assertEquals("Project site in the province.", result.image().attribution());
    }

    @Test
    void departmentOfAgricultureDetailsAndInlinePhotoCreditRemainSeparate() throws Exception {
        var result = extract("<head><meta property='og:image' content='/photos/source.jpg'></head><article><div class='details'>Author: DA Press Office | 25 October 2026</div><p>The department announced a support program. <em>### (By DA – OSEC Comms; AFID file photo)</em></p></article><footer>All content is in the public domain unless otherwise stated.</footer>");
        assertEquals("DA Press Office", result.author());
        assertNotNull(result.publishedAt());
        assertEquals("The department announced a support program.", result.text());
        assertTrue(result.image().attribution().contains("AFID file photo"));
    }

    @Test
    void recoversPublisherParagraphsFromFlattenedSavedHtml() throws Exception {
        var json = new ObjectMapper();
        var news = mock(NewsService.class);
        var client = mock(ApprovedSourceClient.class);
        var originals = new OriginalArticleService(news, client, new SourceTextExtractor(), json);
        var id = java.util.UUID.randomUUID();
        var uri = URI.create("https://www.da.gov.ph/da-backs-hog-raisers-tariff-hike-bid-vows-immediate-relief/");
        String text = "The DA is also pursuing a general safeguard measures investigation into rising pork imports that may result in a longer import ban. "
                + "The push for tighter import controls comes as declining farmgate prices threaten the viability of backyard and commercial hog operations.";
        String flat = "<p>" + text + "</p>";
        var metadata = json.createObjectNode();
        metadata.putObject("sourceMetadata").put("originalHtml", flat);
        when(news.originalSnapshot(id)).thenReturn(new OriginalArticleService.StoredOriginal(
                uri.toString(), "https://www.da.gov.ph", text, metadata.toString()));
        String publisher = "<div class=content><div class=col-sm-8><article><p>" + text.replace(
                "ban. The push", "ban.</p><p>The push") + "</p></article></div></div>";
        when(client.get(any(), eq(uri))).thenReturn(
                download("<article><p>Replaced by the publisher.</p><p>Different content.</p></article>", uri),
                download(publisher, uri));

        assertEquals(flat, originals.read(id).html());
        // A stored article update invalidates the read cache for the old snapshot.
        metadata.putObject("sourceMetadata").put("originalHtml", flat).put("author", "DA Press Office");
        when(news.originalSnapshot(id)).thenReturn(new OriginalArticleService.StoredOriginal(
                uri.toString(), "https://www.da.gov.ph", text, metadata.toString()));
        var recovered = org.jsoup.Jsoup.parseBodyFragment(originals.read(id).html()).select("p");
        assertEquals(2, recovered.size());
        assertEquals(text, recovered.text());
        assertEquals(2, org.jsoup.Jsoup.parseBodyFragment(originals.read(id).html()).select("p").size());
        verify(client, times(2)).get(any(), eq(uri));
    }

    @Test
    void scopesGazetteFormatToTheArticleAndKeepsHeadingAndListMarkup() throws Exception {
        var uri = URI.create("https://officialgazette.gov.ph/2016/07/23/executive-order-no-02-s-2016/");
        var page = download("""
                <div class=entry-content>Related issuances</div>
                <article><div class=entry-content>
                <div>MALACAÑAN PALACE<br>MANILA</div>
                <h2>EXECUTIVE ORDER NO. 02</h2>
                <ol><li>Definition.</li><li>Coverage.</li></ol>
                </div></article>
                """, uri);
        var result = new SourceTextExtractor().extract(page);
        var body = org.jsoup.Jsoup.parseBodyFragment(result.originalHtml());
        assertFalse(body.text().contains("Related issuances"));
        assertEquals(1, body.select("p > br").size());
        assertEquals(1, body.select("h2").size());
        assertEquals(2, body.select("ol > li").size());
    }

    @Test
    void restoresAnOfficialGazetteProclamationOnlyWhenItsArchiveIdentityMatches() throws Exception {
        var client = mock(ApprovedSourceClient.class);
        var archive = new GazetteProclamationArchive(client);
        var gazette = URI.create("https://www.officialgazette.gov.ph/2026/10/19/proclamation-no-1485-s-2026/");
        var index = URI.create("https://elibrary.judiciary.gov.ph/thebookshelf/docmonth/Oct/2026/7");
        var archived = URI.create("https://elibrary.judiciary.gov.ph/thebookshelf/showdocs/7/104210");
        String description = "DECLARING TUESDAY, 10 NOVEMBER 2026, A SPECIAL (NON-WORKING) DAY IN THE "
                + "MUNICIPALITY OF DINAS, PROVINCE OF ZAMBOANGA DEL SUR";
        when(client.get(any(), eq(index))).thenReturn(download(
                "<a href='" + archived + "'><strong>PROCLAMATION NO. 1485</strong></a>", index));
        when(client.get(any(), eq(archived))).thenReturn(download("""
                <div id=left><div class=single_content>
                <a href='/thebookshelf/showdocsfriendly/7/104210'>View printer friendly version</a>
                <center><h2>[ PROCLAMATION NO. 1485, October 19, 2026 ]</h2><h3>%s</h3></center>
                <p><strong>WHEREAS,</strong> on 10 November 2026, Tuesday, the Municipality of Dinas will mark the celebration of its founding anniversary;</p>
                </div></div>
                """.formatted(description.replace("DINAS,", "DINAS,.")), archived));

        var view = archive.find(gazette, description);
        assertNotNull(view);
        assertEquals(archived.toString(), view.archiveUrl());
        assertTrue(view.html().contains("<p><strong>WHEREAS,"));
        assertFalse(view.html().contains("printer friendly"));
        assertNull(archive.find(gazette, description.replace("DINAS", "ANGELES")));
        assertNull(archive.find(URI.create(gazette.toString().replace("/19/", "/18/")), description));
    }

    private ApprovedSourceClient.Download download(String html, URI uri) {
        return new ApprovedSourceClient.Download(html.getBytes(StandardCharsets.UTF_8), "text/html", uri);
    }

    @Test
    void sourceMetadataSurvivesAiExtractionReplacementAndFailure() throws Exception {
        var json = new ObjectMapper();
        var article = new NewsArticle();
        article.setExtractionData("{\"sourceMetadata\":{\"author\":\"DA Press Office\"},\"oldModelField\":true}");
        NewsSourceMetadata.replaceExtraction(article, json.readTree("{\"summary\":\"New draft\",\"sourceMetadata\":{\"author\":\"Model fabrication\"}}"), json);
        assertEquals("DA Press Office", json.readTree(article.getExtractionData()).path("sourceMetadata").path("author").asText());
        NewsSourceMetadata.replaceExtraction(article, null, json);
        assertTrue(json.readTree(article.getExtractionData()).has("sourceMetadata"));
        assertFalse(json.readTree(article.getExtractionData()).has("summary"));
    }

    @Test
    void publicMapperExposesOnlySourceMetadataWithoutChangingReviewedContent() throws Exception {
        var json = new ObjectMapper();
        var source = new GovernmentSource(); source.setName("Department of Agriculture");
        var article = new NewsArticle(); article.setSource(source); article.setSourceUrl("https://www.da.gov.ph/news/aid");
        article.setOriginalTitle("Reviewed headline"); article.setAiSummary("Reviewed summary stays unchanged.");
        article.setAiKeyPoints("Applications open on November 1.\nThe allocation is PHP 50 million.");
        article.setStatus("PUBLISHED"); article.setReviewedAt(Instant.now());
        article.setExtractionData("""
                {"sourceMetadata":{"author":"DA Press Office","image":{"url":"https://www.da.gov.ph/photo.jpg","alt":"Government article image","attribution":"Source article","license":"Source public-domain notice","sourceUrl":"https://www.da.gov.ph/news/aid"}},"evidenceExcerpts":["private draft evidence"],"uncertaintyFlags":["private draft flag"]}
                """);
        var mapper = new NewsMapper(mock(NewsCommentRepository.class), mock(CommentVoteRepository.class), json);
        var response = mapper.toArticleResponse(article, false, false);
        assertTrue(response.extraction().isEmpty());
        assertNotNull(response.image());
        assertEquals("DA Press Office", response.sourceAuthor());
        assertEquals("Reviewed summary stays unchanged.", response.summary());
        assertEquals(2, response.keyPoints().size());
        assertEquals("Reviewed summary stays unchanged.", article.getAiSummary());
        article.setExtractionData("{\"sourceMetadata\":{\"image\":{\"url\":\"javascript:alert(1)\",\"license\":\"unknown\"}}}");
        assertNull(mapper.toArticleResponse(article, false, false).image());
    }
}
