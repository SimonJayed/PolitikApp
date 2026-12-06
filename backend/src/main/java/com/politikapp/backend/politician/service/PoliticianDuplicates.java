package com.politikapp.backend.politician.service;

import static com.politikapp.backend.politician.service.PoliticianNameSimilarity.normalize;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.politikapp.backend.politician.dto.PoliticianDuplicateCandidate;
import com.politikapp.backend.politician.repository.PoliticianRepository;
import com.politikapp.backend.politician.service.PoliticianNameSimilarity.Name;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.locks.ReentrantLock;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

@Service
public class PoliticianDuplicates {
    private final PoliticianRepository repository;
    private final JdbcTemplate jdbc;
    private final ObjectMapper json;
    private final ReentrantLock embeddedDatabaseLock = new ReentrantLock();

    public PoliticianDuplicates(PoliticianRepository repository, JdbcTemplate jdbc, ObjectMapper json) {
        this.repository = repository;
        this.jdbc = jdbc;
        this.json = json;
    }

    public record Details(String fullName, String position, String jurisdiction, LocalDate termStart, LocalDate termEnd) {}

    public record Warning(String code, String message, List<PoliticianDuplicateCandidate> matches, String confirmation) {}

    private record Ranked(PoliticianDuplicateCandidate candidate, int nameScore, int contextScore) {}

    public static final class ReviewRequired extends RuntimeException {
        private final Warning warning;

        private ReviewRequired(List<PoliticianDuplicateCandidate> matches, String confirmation) {
            warning = new Warning("POLITICIAN_DUPLICATE_REVIEW_REQUIRED",
                    "Potential duplicate politician detected. Please review the existing profiles before saving.",
                    matches, confirmation);
        }

        public Warning warning() { return warning; }
    }

    public List<PoliticianDuplicateCandidate> find(Details draft, UUID exclude) {
        var name = PoliticianNameSimilarity.parse(draft.fullName());
        if (name.words().isEmpty()) return List.of();
        String position = normalize(draft.position());
        String jurisdiction = normalize(draft.jurisdiction());
        var sourceNames = jdbc.execute((ConnectionCallback<Map<UUID, List<Name>>>) PoliticianSourceNames::read);
        var ranked = new ArrayList<Ranked>();
        for (var row : repository.findDuplicateCandidates()) {
            if (row.politicianId().equals(exclude)) continue;
            var stored = PoliticianNameSimilarity.parse(row.fullName());
            int score = PoliticianNameSimilarity.score(name, stored);
            if (score < 2 && PoliticianNameSimilarity.matchesSourceName(name, stored, sourceNames.getOrDefault(row.politicianId(), List.of()))) {
                score = 2;
            }
            if (score > 0) ranked.add(new Ranked(row, score, contextScore(draft, position, jurisdiction, row)));
        }
        return ranked.stream()
                .sorted(Comparator.comparingInt(Ranked::nameScore).reversed()
                        .thenComparing(Comparator.comparingInt(Ranked::contextScore).reversed())
                        .thenComparing(row -> row.candidate().politicianId()))
                .map(Ranked::candidate)
                .toList();
    }

    private static int contextScore(Details draft, String position, String jurisdiction, PoliticianDuplicateCandidate row) {
        int score = 0;
        if (!position.isEmpty() && position.equals(normalize(row.position()))) score++;
        if (!jurisdiction.isEmpty() && jurisdiction.equals(normalize(row.jurisdiction()))) score++;
        if (draft.termStart() != null && draft.termEnd() != null && row.termStart() != null && row.termEnd() != null
                && !draft.termEnd().isBefore(row.termStart()) && !row.termEnd().isBefore(draft.termStart())) score++;
        return score;
    }

    public void requireReview(Details draft, UUID exclude, UUID adminId, Object payload, String confirmation) {
        var matches = find(draft, exclude);
        if (matches.isEmpty()) return;
        String current = fingerprint(adminId, exclude, draft, payload, matches);
        if (!current.equals(confirmation)) throw new ReviewRequired(matches, current);
    }

    private String fingerprint(UUID adminId, UUID exclude, Details draft, Object payload, List<PoliticianDuplicateCandidate> matches) {
        try {
            byte[] bytes = json.writeValueAsBytes(Arrays.asList(adminId, exclude, draft, payload, matches));
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (JsonProcessingException | NoSuchAlgorithmException error) {
            throw new IllegalStateException("Could not serialize duplicate review", error);
        }
    }

    public void lockWrites() {
        // PostgreSQL ordinary reads still work. Importers and concurrent profile saves wait until commit.
        boolean postgres = Boolean.TRUE.equals(jdbc.execute((ConnectionCallback<Boolean>) connection -> {
            if (!"PostgreSQL".equals(connection.getMetaData().getDatabaseProductName())) return false;
            try (var statement = connection.createStatement()) {
                statement.execute("lock table public.politicians in share row exclusive mode");
            }
            return true;
        }));
        if (postgres) return;

        // The embedded development database is served by a single application process.
        embeddedDatabaseLock.lock();
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCompletion(int status) {
                embeddedDatabaseLock.unlock();
            }
        });
    }
}
