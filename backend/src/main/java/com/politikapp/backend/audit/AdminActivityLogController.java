package com.politikapp.backend.audit;

import com.politikapp.backend.audit.AdminActivityLogService.Action;
import com.politikapp.backend.audit.AdminActivityLogService.RecordType;
import com.politikapp.backend.common.HttpResponseException;
import com.politikapp.backend.news.entity.NewsAuditLog;
import com.politikapp.backend.news.repository.NewsAuditLogRepository;
import jakarta.persistence.criteria.Predicate;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.ModelAttribute;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/admin/activity-logs")
@PreAuthorize("hasRole('ADMIN')")
public class AdminActivityLogController {
    private final NewsAuditLogRepository logs;

    public AdminActivityLogController(NewsAuditLogRepository logs) {
        this.logs = logs;
    }

    public enum Category { ALL, NEWS, POLITICIAN_PROFILE, OTHER }

    private static final Set<String> NEWS_ACTIONS = Set.of("UPDATE", "APPROVE", "REJECT", "PUBLISH", "UNPUBLISH");
    private static final Set<String> PROFILE_RECORDS = Set.of("POLITICIAN_PROFILE", "ACCOUNTABILITY_RECORD",
            "ACCOMPLISHMENT", "LEGISLATIVE_RECORD");
    private static final List<ActionOption> ACTION_OPTIONS = Arrays.stream(Action.values())
            .map(action -> new ActionOption(action.name(), action.label)).toList();

    private static Category categoryOf(String type, String action) {
        if (PROFILE_RECORDS.contains(type)) return Category.POLITICIAN_PROFILE;
        if (RecordType.NEWS_ARTICLE.name().equals(type) && NEWS_ACTIONS.contains(action)) return Category.NEWS;
        return Category.OTHER;
    }

    public record Filters(@Size(max = 200) String search, Category category, Action action, Instant from, Instant to,
                          @Min(0) @Max(1_000_000) Integer page, @Min(1) @Max(100) Integer size) {
        Specification<NewsAuditLog> specification() {
            return (log, query, builder) -> {
                var conditions = new ArrayList<Predicate>();
                var news = builder.and(builder.equal(log.get("recordType"), RecordType.NEWS_ARTICLE.name()),
                        log.get("action").in(NEWS_ACTIONS));
                var profiles = log.get("recordType").in(PROFILE_RECORDS);
                if (category == Category.NEWS) conditions.add(news);
                if (category == Category.POLITICIAN_PROFILE) conditions.add(profiles);
                if (category == Category.OTHER) conditions.add(builder.not(builder.or(news, profiles)));
                if (action != null) conditions.add(builder.equal(log.get("action"), action.name()));
                if (from != null) conditions.add(builder.greaterThanOrEqualTo(log.get("timestamp"), from));
                if (to != null) conditions.add(builder.lessThan(log.get("timestamp"), to));
                if (search != null && !search.isBlank()) {
                    String term = search.strip().toLowerCase(Locale.ROOT);
                    String pattern = "%" + term.replace("!", "!!").replace("%", "!%").replace("_", "!_") + "%";
                    var actionDescription = builder.<String, String>selectCase(log.get("action"));
                    for (Action value : Action.values()) actionDescription.when(value.name(), value.label);
                    var recordDescription = builder.<String, String>selectCase(log.get("recordType"));
                    for (RecordType value : RecordType.values()) recordDescription.when(value.name(), value.label);
                    var description = builder.concat(actionDescription.otherwise("Administrative activity"),
                            builder.concat(" ", builder.coalesce(log.<String>get("recordTitle"), "")));
                    Predicate text = builder.or(
                            builder.like(builder.lower(log.get("actorName")), pattern, '!'),
                            builder.like(builder.lower(description), pattern, '!'),
                            builder.like(builder.lower(recordDescription.otherwise("Record")), pattern, '!'));
                    try {
                        UUID id = UUID.fromString(term);
                        text = builder.or(text, builder.equal(log.get("id"), id),
                                builder.equal(log.get("actorId"), id), builder.equal(log.get("recordId"), id));
                    } catch (IllegalArgumentException ignored) {
                        // Names and titles are also searchable without an identifier.
                    }
                    conditions.add(text);
                }
                return builder.and(conditions.toArray(Predicate[]::new));
            };
        }
    }

    public interface LogRow {
        UUID getId();
        UUID getActorId();
        String getActorName();
        String getAction();
        String getRecordType();
        UUID getRecordId();
        String getRecordTitle();
        Instant getTimestamp();
    }

    public record Summary(UUID id, UUID actorId, String actorName, String action, String actionLabel,
                          Category category, String recordType, String recordTypeLabel,
                          UUID recordId, String recordTitle, Instant timestamp) {
        static Summary from(LogRow row) {
            return from(row.getId(), row.getActorId(), row.getActorName(), row.getAction(), row.getRecordType(),
                    row.getRecordId(), row.getRecordTitle(), row.getTimestamp());
        }

        static Summary from(UUID id, UUID actorId, String actorName, String action, String type,
                            UUID recordId, String title, Instant timestamp) {
            String label = ACTION_OPTIONS.stream().filter(option -> option.value().equals(action))
                    .map(ActionOption::label).findFirst().orElse("Administrative activity");
            String recordLabel = Arrays.stream(RecordType.values()).filter(value -> value.name().equals(type))
                    .map(value -> value.label).findFirst().orElse("Record");
            return new Summary(id, actorId, AdminActivityLogService.safeText(actorName), action, label,
                    categoryOf(type, action), type, recordLabel, recordId, AdminActivityLogService.safeText(title), timestamp);
        }
    }

    public record ActionOption(String value, String label) {}
    public record Totals(long all, long news, long politicianProfile) {}
    public record LogPage(List<Summary> content, int page, int totalPages, long totalElements,
                          Totals totals, List<ActionOption> actions) {}
    public record Details(Summary activity, Map<String, Object> previousValues, Map<String, Object> updatedValues) {}

    @GetMapping
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public LogPage list(@Valid @ModelAttribute Filters filters) {
        if (filters.from() != null && filters.to() != null && !filters.from().isBefore(filters.to())) {
            throw new HttpResponseException(400, "The start of the date range must precede its end.");
        }
        var pagination = PageRequest.of(filters.page() == null ? 0 : filters.page(),
                filters.size() == null ? 20 : filters.size(), Sort.by(Sort.Direction.DESC, "timestamp", "id"));
        var page = logs.findBy(filters.specification(), query -> query.as(LogRow.class).page(pagination));
        return new LogPage(page.getContent().stream().map(Summary::from).toList(),
                page.getNumber(), page.getTotalPages(), page.getTotalElements(), totals(), ACTION_OPTIONS);
    }

    private Totals totals() {
        long all = 0;
        long news = 0;
        long profiles = 0;
        for (var count : logs.countByRecordTypeAndAction()) {
            long total = count.getTotal();
            all += total;
            switch (categoryOf(count.getRecordType(), count.getAction())) {
                case NEWS -> news += total;
                case POLITICIAN_PROFILE -> profiles += total;
                default -> { }
            }
        }
        return new Totals(all, news, profiles);
    }

    @GetMapping("/{id}")
    public Details details(@PathVariable UUID id) {
        var log = logs.findById(id).orElseThrow(() -> new HttpResponseException(404, "Activity log not found."));
        var summary = Summary.from(log.getId(), log.getActorId(), log.getActorName(), log.getAction(),
                log.getRecordType(), log.getRecordId(), log.getRecordTitle(), log.getTimestamp());
        return new Details(summary, log.getPreviousValues(), log.getUpdatedValues());
    }
}
