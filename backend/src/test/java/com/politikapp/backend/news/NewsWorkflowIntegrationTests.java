package com.politikapp.backend.news;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.politikapp.backend.auth.entity.AuthUser;
import com.politikapp.backend.auth.repository.AuthUserRepository;
import com.politikapp.backend.auth.security.JwtService;
import com.politikapp.backend.news.entity.GovernmentSource;
import com.politikapp.backend.news.dto.NewsDtos.ReviewArticleRequest;
import com.politikapp.backend.news.repository.GovernmentSourceRepository;
import com.politikapp.backend.news.service.AdminNewsService;
import com.politikapp.backend.news.service.ApprovedSourceClient;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

@SpringBootTest(properties = {"app.news.retrieval-enabled=true", "app.news.scheduled-enabled=false"})
@AutoConfigureMockMvc
class NewsWorkflowIntegrationTests {
    private static final String LOGS = "/api/admin/activity-logs";
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper json;
    @Autowired private GovernmentSourceRepository sources;
    @Autowired private AuthUserRepository users;
    @Autowired private JwtService jwt;
    @Autowired private AdminNewsService adminNews;
    @Autowired private PlatformTransactionManager transactions;
    @MockitoBean private ApprovedSourceClient transport;

    @Test
    void retrievalReviewPublicationInteractionsAndRemovalUseRealApisAndDatabase() throws Exception {
        String unique = UUID.randomUUID().toString();
        String url = "https://www.dbm.gov.ph/article-" + unique;
        var source = new GovernmentSource();
        source.setName("Test fixture source " + unique);
        source.setBaseUrl("https://www.dbm.gov.ph/");
        source.setFeedUrl("https://www.dbm.gov.ph/test-feed-" + unique);
        source.setRetrievalType("RSS");
        source.setActive(true);
        sources.save(source);
        String date = DateTimeFormatter.RFC_1123_DATE_TIME.format(Instant.now().atZone(ZoneOffset.UTC));
        String rss = "<rss><channel><item><title>National budget review</title><link>" + url
                + "</link><pubDate>" + date + "</pubDate></item></channel></rss>";
        String page = "<html><h1>National budget review</h1><article>"
                + "This is test fixture content describing a national budget review, not a factual government record. "
                + "It is used only in the isolated test database to verify extraction, review and publication behavior."
                + "</article></html>";
        when(transport.get(any(), any(URI.class))).thenAnswer(call -> {
            URI uri = call.getArgument(1);
            return new ApprovedSourceClient.Download(
                    (uri.toString().equals(source.getFeedUrl()) ? rss : page).getBytes(StandardCharsets.UTF_8),
                    "text/html", uri);
        });
        String admin = token("ADMIN");
        String user = token("CONTRIBUTOR");
        String adminId = jwt.parseToken(admin).get("uid", String.class);
        var administrator = users.findById(UUID.fromString(adminId)).orElseThrow();
        String adminName = "TC-306 Administrator " + unique;
        administrator.setFullName(adminName);
        users.save(administrator);
        Instant start = Instant.now().minusSeconds(1);
        mvc.perform(post("/api/admin/news/fetch").header("Authorization", "Bearer " + user))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/admin/news/fetch").header("Authorization", "Bearer " + admin))
                .andExpect(status().isAccepted());
        String state = "RUNNING";
        for (int attempt = 0; attempt < 100 && state.equals("RUNNING"); attempt++) {
            var result = mvc.perform(get("/api/admin/news/fetch-status").header("Authorization", "Bearer " + admin))
                    .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
            state = json.readTree(result).path("state").asText();
            if (state.equals("RUNNING")) Thread.sleep(20);
        }
        org.junit.jupiter.api.Assertions.assertEquals("COMPLETED", state);
        String pending = mvc.perform(get("/api/admin/news?status=PENDING_REVIEW").header("Authorization", "Bearer " + admin))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        String id = json.readTree(pending).path("content").get(0).path("id").asText();
        mvc.perform(get("/api/news/{id}", id)).andExpect(status().isNotFound());
        action(id, "publish", admin, 409);
        action(id, "process-ai", admin, 200);
        String updatedTitle = "TC-306 Reviewed national budget " + unique;
        String edit = json.createObjectNode().put("suggestedTitle", updatedTitle)
                .put("aiSummary", "Reviewed community budget summary.")
                .put("reviewNotes", "private-fixture-secret").toString();
        for (int attempt = 0; attempt < 2; attempt++) {
            mvc.perform(patch("/api/admin/news/{id}", id).header("Authorization", "Bearer " + admin)
                    .contentType(MediaType.APPLICATION_JSON).content(edit)).andExpect(status().isOk());
        }
        action(id, "approve", admin, 200);
        mvc.perform(get("/api/news/{id}", id)).andExpect(status().isNotFound());
        action(id, "publish", admin, 200);
        action(id, "approve", admin, 409);
        action(id, "process-ai", admin, 409);
        mvc.perform(get("/api/news/{id}", id)).andExpect(status().isOk())
                .andExpect(jsonPath("$.reviewNotes").doesNotExist())
                .andExpect(jsonPath("$.extraction").isEmpty());
        mvc.perform(post("/api/news/{id}/comments", id).contentType(MediaType.APPLICATION_JSON)
                .content("{\"content\":\"Guest\"}")).andExpect(status().isUnauthorized());
        String comment = mvc.perform(post("/api/news/{id}/comments", id).header("Authorization", "Bearer " + user)
                .contentType(MediaType.APPLICATION_JSON).content("{\"content\":\"Test comment\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.authorLabel").value("Anonymous"))
                .andReturn().getResponse().getContentAsString();
        String commentId = json.readTree(comment).path("id").asText();
        for (int expected : new int[]{1, 0}) {
            mvc.perform(post("/api/comments/{id}/vote", commentId).header("Authorization", "Bearer " + user)
                    .contentType(MediaType.APPLICATION_JSON).content("{\"voteType\":\"UP\"}"))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.upvotes").value(expected));
        }
        for (String voteType : new String[]{"UP", "DOWN", "DOWN"}) {
            mvc.perform(post("/api/comments/{id}/vote", commentId).header("Authorization", "Bearer " + user)
                    .contentType(MediaType.APPLICATION_JSON).content("{\"voteType\":\"" + voteType + "\",\"active\":true}"))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.voteType").value(voteType))
                    .andExpect(jsonPath("$.upvotes").value("UP".equals(voteType) ? 1 : 0))
                    .andExpect(jsonPath("$.downvotes").value("DOWN".equals(voteType) ? 1 : 0));
        }
        mvc.perform(get("/api/news/{id}/comments", id).header("Authorization", "Bearer " + user))
                .andExpect(status().isOk()).andExpect(jsonPath("$[0].voteType").value("DOWN"));
        mvc.perform(post("/api/comments/{id}/vote", commentId).header("Authorization", "Bearer " + user)
                .contentType(MediaType.APPLICATION_JSON).content("{\"voteType\":\"DOWN\",\"active\":false}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.downvotes").value(0))
                .andExpect(jsonPath("$.voted").value(false));
        mvc.perform(post("/api/news/{id}/save", id).header("Authorization", "Bearer " + user))
                .andExpect(status().isNoContent());
        mvc.perform(get("/api/me/saved-posts").header("Authorization", "Bearer " + user))
                .andExpect(status().isOk()).andExpect(jsonPath("$[0].id").value(id));
        action(id, "unpublish", admin, 200);
        mvc.perform(get("/api/news/{id}", id)).andExpect(status().isNotFound());
        mvc.perform(get("/api/news/{id}/comments", id)).andExpect(status().isNotFound());
        mvc.perform(get("/api/me/saved-posts").header("Authorization", "Bearer " + user))
                .andExpect(status().isOk()).andExpect(jsonPath("$").isEmpty());
        action(id, "unpublish", admin, 409);
        action(id, "process-ai", admin, 200);
        mvc.perform(post("/api/admin/news/{id}/reject", id).header("Authorization", "Bearer " + admin)
                .contentType(MediaType.APPLICATION_JSON).content("{\"reason\":\"Test rejection\"}"))
                .andExpect(status().isOk());
        action(id, "publish", admin, 409);
        mvc.perform(get("/api/news/{id}", id)).andExpect(status().isNotFound());

        administrator.setFullName("Renamed after audit events");
        users.save(administrator);
        mvc.perform(get(LOGS)).andExpect(status().isUnauthorized());
        mvc.perform(get(LOGS).header("Authorization", "Bearer " + user)).andExpect(status().isForbidden());
        var activity = json.readTree(mvc.perform(get(LOGS).param("search", id)
                        .header("Authorization", "Bearer " + admin)).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString()).path("content");
        var actions = new ArrayList<String>();
        Instant previous = Instant.now().plusSeconds(1);
        for (var log : activity) {
            String action = log.path("action").asText();
            if (!"PROCESS_AI".equals(action)) actions.add(action);
            assertEquals(adminId, log.path("actorId").asText());
            assertEquals(adminName, log.path("actorName").asText());
            assertEquals(id, log.path("recordId").asText());
            Instant timestamp = Instant.parse(log.path("timestamp").asText());
            assertFalse(timestamp.isBefore(start));
            assertFalse(timestamp.isAfter(previous));
            previous = timestamp;
            assertFalse(log.has("previousValues"));
        }
        assertEquals(List.of("REJECT", "UNPUBLISH", "PUBLISH", "APPROVE", "UPDATE"), actions);
        mvc.perform(get(LOGS).param("search", id).param("category", "NEWS").param("size", "2")
                        .header("Authorization", "Bearer " + admin)).andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(5)).andExpect(jsonPath("$.totalPages").value(3))
                .andExpect(jsonPath("$.content[0].category").value("NEWS"))
                .andExpect(jsonPath("$.content[0].actionLabel").value("Rejected article"))
                .andExpect(jsonPath("$.totals.news").value(org.hamcrest.Matchers.greaterThanOrEqualTo(5)))
                .andExpect(jsonPath("$.totals.all").value(org.hamcrest.Matchers.greaterThan(5)));
        mvc.perform(get(LOGS).param("search", id).param("category", "POLITICIAN_PROFILE")
                        .header("Authorization", "Bearer " + admin)).andExpect(status().isOk())
                .andExpect(jsonPath("$.content").isEmpty());
        mvc.perform(get(LOGS).param("search", "Edited article " + updatedTitle).param("category", "NEWS")
                        .header("Authorization", "Bearer " + admin)).andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1));
        mvc.perform(get(LOGS).param("search", id).param("action", "PROCESS_AI")
                        .header("Authorization", "Bearer " + admin)).andExpect(status().isOk())
                .andExpect(jsonPath("$.content[0].category").value("OTHER"));
        for (var log : activity) {
            String[] states = switch (log.path("action").asText()) {
                case "APPROVE" -> new String[] {"PENDING_REVIEW", "APPROVED"};
                case "PUBLISH" -> new String[] {"APPROVED", "PUBLISHED"};
                case "UNPUBLISH" -> new String[] {"PUBLISHED", "UNPUBLISHED"};
                case "REJECT" -> new String[] {"PENDING_REVIEW", "REJECTED"};
                default -> null;
            };
            if (states == null) continue;
            mvc.perform(get(LOGS + "/{id}", log.path("id").asText()).header("Authorization", "Bearer " + admin))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.previousValues.Status").value(states[0]))
                    .andExpect(jsonPath("$.updatedValues.Status").value(states[1]));
        }
        mvc.perform(get(LOGS).param("search", "tc-306 administrator " + unique).param("action", "PUBLISH")
                        .header("Authorization", "Bearer " + admin)).andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1));

        String first = activity.get(0).path("id").asText();
        String second = activity.get(1).path("id").asText();
        mvc.perform(get(LOGS).param("search", id).param("size", "1").param("page", "1")
                        .header("Authorization", "Bearer " + admin)).andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(activity.size())).andExpect(jsonPath("$.content[0].id").value(second));
        String editLog = json.readTree(mvc.perform(get(LOGS)
                        .param("search", "TC-306 reviewed national budget " + unique).param("action", "UPDATE")
                        .param("from", start.toString()).param("to", Instant.now().plusSeconds(1).toString())
                        .header("Authorization", "Bearer " + admin)).andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1))
                .andReturn().getResponse().getContentAsString()).path("content").get(0).path("id").asText();
        String details = mvc.perform(get(LOGS + "/{id}", editLog).header("Authorization", "Bearer " + admin))
                .andExpect(status().isOk()).andExpect(jsonPath("$.activity.recordTitle").value(updatedTitle))
                .andExpect(jsonPath("$.updatedValues.Headline").value(updatedTitle))
                .andExpect(jsonPath("$.updatedValues['Review notes']").value("[redacted]"))
                .andReturn().getResponse().getContentAsString();
        assertFalse(details.contains("private-fixture-secret"));
        mvc.perform(get(LOGS + "/{id}", first)).andExpect(status().isUnauthorized());
        mvc.perform(get(LOGS + "/{id}", first).header("Authorization", "Bearer " + user)).andExpect(status().isForbidden());
        mvc.perform(delete(LOGS + "/{id}", first).header("Authorization", "Bearer " + admin)).andExpect(status().isForbidden());
        mvc.perform(put(LOGS + "/{id}", first).header("Authorization", "Bearer " + admin)).andExpect(status().isForbidden());
        mvc.perform(get(LOGS + "/{id}", UUID.randomUUID()).header("Authorization", "Bearer " + admin))
                .andExpect(status().isNotFound());
        mvc.perform(get(LOGS).param("search", "%_").header("Authorization", "Bearer " + admin))
                .andExpect(status().isOk()).andExpect(jsonPath("$.content").isEmpty());
        mvc.perform(get(LOGS).param("search", id).param("to", start.toString()).header("Authorization", "Bearer " + admin))
                .andExpect(status().isOk()).andExpect(jsonPath("$.content").isEmpty());
        mvc.perform(get(LOGS).param("from", start.toString()).param("to", start.toString())
                        .header("Authorization", "Bearer " + admin)).andExpect(status().isBadRequest());
        mvc.perform(get(LOGS).param("size", "101").header("Authorization", "Bearer " + admin))
                .andExpect(status().isBadRequest());

        new TransactionTemplate(transactions).executeWithoutResult(tx -> {
            adminNews.update(UUID.fromString(id), new ReviewArticleRequest(
                    "Rolled back title", "Rolled back summary", null, null, null, null), UUID.fromString(adminId));
            tx.setRollbackOnly();
        });
        mvc.perform(get("/api/admin/news/{id}", id).header("Authorization", "Bearer " + admin))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("REJECTED"));
        mvc.perform(get(LOGS).param("search", id).header("Authorization", "Bearer " + admin))
                .andExpect(status().isOk()).andExpect(jsonPath("$.totalElements").value(activity.size()));
    }

    private void action(String id, String action, String token, int expected) throws Exception {
        mvc.perform(post("/api/admin/news/{id}/{action}", id, action).header("Authorization", "Bearer " + token))
                .andExpect(status().is(expected));
    }

    private String token(String role) {
        var user = new AuthUser();
        user.setUserId(UUID.randomUUID());
        user.setEmail(UUID.randomUUID() + "@test.invalid");
        user.setUsername(UUID.randomUUID().toString());
        user.setFullName("Test fixture user");
        user.setPasswordHash("test-fixture-hash");
        user.setRole(role);
        user.setAccountStatus("ACTIVE");
        users.save(user);
        return jwt.generateAccessToken(user.getUserId(), user.getEmail(), role);
    }
}
