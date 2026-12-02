package com.politikapp.backend.audit;

import com.politikapp.backend.auth.entity.AuthUser;
import com.politikapp.backend.auth.repository.AuthUserRepository;
import com.politikapp.backend.common.HttpResponseException;
import com.politikapp.backend.news.entity.NewsArticle;
import com.politikapp.backend.news.entity.NewsAuditLog;
import com.politikapp.backend.news.repository.NewsAuditLogRepository;
import com.politikapp.backend.politician.entity.TimelineEntry;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AdminActivityLogService {
    public enum RecordType {
        NEWS_ARTICLE("News article"), NEWS_SOURCE("News source"), POLITICIAN_PROFILE("Politician profile"),
        ACCOUNTABILITY_RECORD("Accountability record"), ACCOMPLISHMENT("Accomplishment"),
        LEGISLATIVE_RECORD("Legislative record");

        final String label;

        RecordType(String label) {
            this.label = label;
        }
    }

    public enum Action {
        UPDATE("Edited article"), APPROVE("Approved article"), REJECT("Rejected article"),
        PUBLISH("Published article"), UNPUBLISH("Unpublished article"), PROCESS_AI("Processed article with AI"),
        UPDATE_SOURCE("Saved news source"), ADD_RECORD("Added record"), UPDATE_RECORD("Updated record"),
        REMOVE_RECORD("Removed record"), VERIFY_RECORD("Verified record"), WITHDRAW_RECORD("Withdrew record"),
        RESTORE_RECORD("Restored record"), WITHDRAW_VERIFICATION("Withdrew verification"),
        CREATE_PROFILE("Created politician profile"), UPDATE_PROFILE("Edited politician profile"),
        ARCHIVE_PROFILE("Archived politician profile");

        final String label;

        Action(String label) {
            this.label = label;
        }
    }

    private static final Pattern CREDENTIAL_TEXT = Pattern.compile(
            "(?i)\\b(?:bearer\\s+\\S+"
                    + "|(?:password|passwd|jwt|token|api[_ -]?key|secret|credentials?)\\s*[\"']?\\s*[:=]\\s*[^\\r\\n]+"
                    + "|eyJ[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+"
                    + "|(?:sk-|gh[pousr]_|github_pat_)[A-Za-z0-9_-]{12,})|https?://[^\\s<>]+");

    private static final Map<String, String> TIMELINE_FIELDS = Map.ofEntries(
            Map.entry("legislationTitle", "Legislation title"),
            Map.entry("title", "Title"),
            Map.entry("allocationTitle", "Allocation title"),
            Map.entry("dateFiled", "Date filed"),
            Map.entry("filedDate", "Source filing date"),
            Map.entry("legislativeStatus", "Legislative status"),
            Map.entry("verifiedStatus", "Verified status"),
            Map.entry("sourceRevision", "Source revision"),
            Map.entry("billNumber", "Bill number"),
            Map.entry("flaggedAmount", "Flagged amount"),
            Map.entry("allocationAmount", "Allocation amount"),
            Map.entry("fiscalYear", "Fiscal year"),
            Map.entry("sourceOrganization", "Source organization"),
            Map.entry("completionPercentage", "Completion percentage"),
            Map.entry("congress", "Congress"),
            Map.entry("chamber", "Chamber"),
            Map.entry("position", "Position"));

    private final NewsAuditLogRepository logs;
    private final AuthUserRepository users;

    public AdminActivityLogService(NewsAuditLogRepository logs, AuthUserRepository users) {
        this.logs = logs;
        this.users = users;
    }

    public AuthUser requireAdmin(UUID id) {
        if (id == null) throw new HttpResponseException(401, "Authentication required.");
        AuthUser user = users.findById(id)
                .orElseThrow(() -> new HttpResponseException(401, "Account not found."));
        if (!"ADMIN".equals(user.getRole()) || !"ACTIVE".equals(user.getAccountStatus())) {
            throw new HttpResponseException(403, "Active administrator access required.");
        }
        return user;
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public void record(AuthUser actor, Action action, RecordType type, UUID id, String title, NewsArticle article,
                       Map<String, Object> before, Map<String, Object> after) {
        if (Objects.equals(before, after)) return;
        NewsAuditLog log = new NewsAuditLog();
        log.setAdmin(actor);
        log.setActorId(actor.getUserId());
        log.setActorName(safeText(actor.getFullName()));
        log.setAction(action.name());
        log.setRecordType(type.name());
        log.setRecordId(id);
        log.setRecordTitle(safeText(title));
        log.setArticle(article);
        log.setPreviousValues(changedValues(before, after));
        log.setUpdatedValues(changedValues(after, before));
        logs.save(log);
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public void recordTimeline(UUID adminId, Action action, TimelineEntry entry, Map<String, Object> before) {
        var after = timelineValues(entry);
        String title = Objects.toString(after.get("Legislation title"), null);
        if (title == null) title = Objects.toString(after.get("Title"), null);
        if (title == null) title = entry.getSummary();
        if (title == null || title.isBlank()) title = entry.getActionIdentifier().replace('_', ' ');
        record(requireAdmin(adminId), action, RecordType.ACCOUNTABILITY_RECORD, entry.getTimelineId(),
                title, null, before, after);
    }

    public static Map<String, Object> timelineValues(TimelineEntry entry) {
        var fields = new LinkedHashMap<String, Object>();
        fields.put("Politician ID", entry.getPoliticianId());
        fields.put("Category", entry.getCategoryTag());
        fields.put("Record action", entry.getActionIdentifier());
        fields.put("Summary", entry.getSummary());
        fields.put("Publication status", entry.getPublicationStatus());
        fields.put("Hidden", entry.getIsHidden());
        fields.put("Source citation", privateValue(entry.getSourceUrl()));
        fields.put("Verification notes", privateValue(entry.getVerificationNotes()));
        if (entry.getActionDetails() != null) {
            var other = new LinkedHashMap<String, Object>();
            entry.getActionDetails().forEach((key, value) -> {
                String label = TIMELINE_FIELDS.get(key);
                if (label != null && (value instanceof String || value instanceof Number || value instanceof Boolean)) {
                    fields.put(label, value);
                } else {
                    other.put(key, value);
                }
            });
            if (!other.isEmpty()) fields.put("Additional record fields", privateValue(other));
        }
        return fields;
    }

    public static Object privateValue(Object value) {
        return value == null ? null : new PrivateValue(value);
    }

    private record PrivateValue(Object value) {}

    static String safeText(String value) {
        return value == null ? null : CREDENTIAL_TEXT.matcher(value).replaceAll("[redacted]");
    }

    private static Map<String, Object> changedValues(Map<String, Object> values, Map<String, Object> other) {
        if (values == null) return null;
        var changed = new LinkedHashMap<String, Object>();
        values.forEach((field, value) -> {
            if (other == null || !Objects.equals(value, other.get(field)) || !other.containsKey(field)) {
                changed.put(field, safeValue(value));
            }
        });
        return changed.isEmpty() ? null : changed;
    }

    private static Object safeValue(Object value) {
        if (value instanceof PrivateValue) return "[redacted]";
        if (value instanceof String text) return safeText(text);
        if (value instanceof Number || value instanceof Boolean || value == null) return value;
        return safeText(value.toString());
    }
}
