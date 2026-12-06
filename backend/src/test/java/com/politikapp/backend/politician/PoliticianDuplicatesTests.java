package com.politikapp.backend.politician;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static com.politikapp.backend.politician.service.PoliticianNameSimilarity.parse;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.politikapp.backend.auth.entity.AuthUser;
import com.politikapp.backend.auth.repository.AuthUserRepository;
import com.politikapp.backend.auth.security.JwtService;
import com.politikapp.backend.politician.service.PoliticianNameSimilarity;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

@SpringBootTest(properties = "spring.datasource.url=jdbc:h2:mem:politician_duplicates;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE")
@AutoConfigureMockMvc
class PoliticianDuplicatesTests {
    private static final String PATH = "/api/politicians";
    private static final String MARCOS = "Ferdinand \"Bongbong\" Romualdez Marcos Jr.";
    private static final String DUTERTE = "Rodrigo Roa Duterte";
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper json;
    @Autowired private AuthUserRepository users;
    @Autowired private JwtService jwt;

    @Test
    void documentedAliasMatchesWithoutCollapsingDistinctCongressNames() {
        var alias = parse("Bongbong Marcos Jr.");
        assertTrue(PoliticianNameSimilarity.matchesSourceName(alias, parse(MARCOS), List.of(alias)));
        assertFalse(PoliticianNameSimilarity.matchesSourceName(parse("Ferdinand Alexander A Marcos"),
                parse(MARCOS), List.of(parse("Ferdinand Marcos"), alias)));
        assertEquals(0, PoliticianNameSimilarity.score(parse("Carmelo B Lazatin II"), parse("Carmelo F Lazatin")));
    }

    @Test
    void concurrentCreatesAndReplayRequireReviewAgainstCurrentRecords() throws Exception {
        String auth = adminAuthorization();
        // Published executive roster records, copied into the isolated test database through the admin API.
        String payload = presidency(MARCOS, "2022-06-30", "2028-06-30");
        var ready = new CountDownLatch(2);
        var start = new CountDownLatch(1);
        var executor = Executors.newFixedThreadPool(2);
        List<MvcResult> concurrent;
        Callable<MvcResult> submit = () -> {
            ready.countDown();
            start.await();
            return mvc.perform(post(PATH).header("Authorization", auth).contentType("application/json").content(payload)).andReturn();
        };
        try {
            var first = executor.submit(submit);
            var second = executor.submit(submit);
            if (!ready.await(10, TimeUnit.SECONDS)) throw new IllegalStateException("Requests did not start");
            start.countDown();
            concurrent = List.of(first.get(15, TimeUnit.SECONDS), second.get(15, TimeUnit.SECONDS));
        } finally {
            executor.shutdownNow();
        }
        assertEquals(List.of(201, 409), concurrent.stream().map(result -> result.getResponse().getStatus()).sorted().toList());
        var created = body(concurrent.stream().filter(result -> result.getResponse().getStatus() == 201).findFirst().orElseThrow());
        var warning = body(concurrent.stream().filter(result -> result.getResponse().getStatus() == 409).findFirst().orElseThrow());
        String id = created.path("politicianId").asText();
        assertEquals(id, warning.path("matches").get(0).path("politicianId").asText());
        assertEquals("POLITICIAN_DUPLICATE_REVIEW_REQUIRED", warning.path("code").asText());

        for (String spelling : List.of(MARCOS, "  FERDINAND   ROMUALDEZ MARCOS JR ", "Marcos, Ferdinand R., Jr.",
                "Ferdinad Romualdez Marcos Jr.")) {
            mvc.perform(post(PATH + "/duplicate-check").header("Authorization", auth).contentType("application/json")
                            .content(json.writeValueAsString(Map.of("fullName", spelling))))
                    .andExpect(status().isOk()).andExpect(jsonPath("$[0].politicianId").value(id));
        }
        mvc.perform(post(PATH + "/duplicate-check").header("Authorization", auth).contentType("application/json")
                        .content(json.writeValueAsString(Map.of("fullName", MARCOS, "excludeId", id))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(0));
        mvc.perform(put(PATH + "/" + id).header("Authorization", auth).contentType("application/json")
                        .content(json.writeValueAsString(Map.of("fullName", "Ferdinand R. Marcos Jr.", "position", "PRESIDENT",
                                "jurisdiction", "National"))))
                .andExpect(status().isOk());

        mvc.perform(get(PATH + "/" + id + "/duplicate-review")).andExpect(status().isUnauthorized());
        mvc.perform(get(PATH + "/" + id + "/duplicate-review").header("Authorization", auth))
                .andExpect(status().isOk()).andExpect(jsonPath("$.politicianId").value(id));
        mvc.perform(post(PATH).header("Authorization", auth).contentType("application/json")
                        .content(presidency(DUTERTE, "2016-06-30", "2022-06-30")))
                .andExpect(status().isCreated());

        String oldConfirmation = warning.path("confirmation").asText();
        warning = body(mvc.perform(post(PATH).header("Authorization", auth).header("Duplicate-Confirmation", oldConfirmation)
                        .contentType("application/json").content(payload)).andExpect(status().isConflict()).andReturn());
        String confirmation = warning.path("confirmation").asText();
        assertNotEquals(oldConfirmation, confirmation);
        UUID requestKey = UUID.randomUUID();
        var confirmed = body(mvc.perform(post(PATH).header("Authorization", auth)
                        .header("Idempotency-Key", requestKey).header("Duplicate-Confirmation", confirmation)
                        .contentType("application/json").content(payload))
                .andExpect(status().isCreated()).andReturn());
        mvc.perform(post(PATH).header("Authorization", auth).header("Idempotency-Key", requestKey)
                        .contentType("application/json").content(payload))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.politicianId").value(confirmed.path("politicianId").asText()));
        mvc.perform(post(PATH).header("Authorization", auth).header("Duplicate-Confirmation", confirmation)
                        .contentType("application/json").content(payload))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.matches.length()").value(2));
    }

    private String adminAuthorization() {
        var user = new AuthUser();
        user.setUserId(UUID.randomUUID());
        user.setEmail("duplicate-review-admin@politikapp.com");
        user.setUsername("duplicate_review_admin");
        user.setFullName("Duplicate Review Admin");
        user.setPasswordHash("unused-in-token-test");
        user.setRole("ADMIN");
        user.setAccountStatus("ACTIVE");
        user = users.saveAndFlush(user);
        return "Bearer " + jwt.generateAccessToken(user.getUserId(), user.getEmail(), user.getRole());
    }

    private String presidency(String name, String start, String end) throws Exception {
        return json.writeValueAsString(Map.of("fullName", name, "position", "PRESIDENT", "jurisdiction", "National",
                "termStart", start, "termEnd", end));
    }

    private JsonNode body(MvcResult result) throws Exception {
        return json.readTree(result.getResponse().getContentAsByteArray());
    }
}
