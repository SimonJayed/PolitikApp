package com.politikapp.backend.accomplishment;

import static com.politikapp.backend.audit.AdminActivityLogService.Action.*;
import static com.politikapp.backend.audit.AdminActivityLogService.privateValue;

import com.politikapp.backend.accomplishment.AccomplishmentDtos.*;
import com.politikapp.backend.audit.AdminActivityLogService;
import com.politikapp.backend.audit.AdminActivityLogService.Action;
import com.politikapp.backend.audit.AdminActivityLogService.RecordType;
import com.politikapp.backend.common.HttpResponseException;
import com.politikapp.backend.politician.repository.PoliticianRepository;
import com.politikapp.backend.submission.service.SourceValidationService;
import com.politikapp.backend.submission.service.CitationUrls;
import java.util.List;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class AccomplishmentService {
    private final AccomplishmentRepository accomplishments;
    private final PoliticianRepository politicians;
    private final SourceValidationService sources;
    private final AdminActivityLogService audit;

    public AccomplishmentService(AccomplishmentRepository accomplishments, PoliticianRepository politicians,
            SourceValidationService sources, AdminActivityLogService audit) {
        this.accomplishments = accomplishments;
        this.politicians = politicians;
        this.sources = sources;
        this.audit = audit;
    }

    public List<Response> list(UUID politicianId, boolean includeHidden) {
        requirePolitician(politicianId);
        return (includeHidden
                ? accomplishments.findByPoliticianIdOrderByCreatedAtDescAccomplishmentIdAsc(politicianId)
                : accomplishments.findByPoliticianIdAndVisibleTrueOrderByCreatedAtDescAccomplishmentIdAsc(politicianId))
                .stream().map(Response::from).toList();
    }

    public Response get(UUID politicianId, UUID id) {
        requirePolitician(politicianId);
        return accomplishments.findByAccomplishmentIdAndPoliticianIdAndVisibleTrue(id, politicianId)
                .map(Response::from).orElseThrow(() -> new HttpResponseException(404, "Accomplishment not found."));
    }

    @Transactional
    public Response create(UUID politicianId, UpsertRequest request, UUID adminId) {
        requirePolitician(politicianId);
        var entry = new Accomplishment();
        entry.setPoliticianId(politicianId);
        apply(entry, request);
        var saved = accomplishments.saveAndFlush(entry);
        log(adminId, ADD_RECORD, saved, null);
        return Response.from(saved);
    }

    @Transactional
    public Response update(UUID politicianId, UUID id, UpsertRequest request, UUID adminId) {
        requirePolitician(politicianId);
        var entry = managedRecord(politicianId, id);
        var before = values(entry);
        boolean wasVisible = entry.isVisible();
        apply(entry, request);
        var saved = accomplishments.saveAndFlush(entry);
        Action action = wasVisible == saved.isVisible() ? UPDATE_RECORD
                : saved.isVisible() ? RESTORE_RECORD : REMOVE_RECORD;
        log(adminId, action, saved, before);
        return Response.from(saved);
    }

    @Transactional
    public void hide(UUID politicianId, UUID id, UUID adminId) {
        requirePolitician(politicianId);
        var entry = managedRecord(politicianId, id);
        if (!entry.isVisible()) return;
        var before = values(entry);
        entry.setVisible(false);
        accomplishments.saveAndFlush(entry);
        log(adminId, REMOVE_RECORD, entry, before);
    }

    private void log(UUID adminId, Action action, Accomplishment entry, Map<String, Object> before) {
        audit.record(audit.requireAdmin(adminId), action, RecordType.ACCOMPLISHMENT, entry.getAccomplishmentId(),
                entry.getTitle(), null, before, values(entry));
    }

    private static Map<String, Object> values(Accomplishment entry) {
        var fields = new LinkedHashMap<String, Object>();
        fields.put("Politician ID", entry.getPoliticianId());
        fields.put("Title", entry.getTitle());
        fields.put("Description", entry.getDescription());
        fields.put("Date", entry.getAccomplishmentDate());
        fields.put("Year", entry.getAccomplishmentYear());
        fields.put("Category", entry.getCategory());
        fields.put("Source citation", privateValue(entry.getSourceUrl()));
        fields.put("Visible", entry.isVisible());
        return fields;
    }

    private Accomplishment managedRecord(UUID politicianId, UUID id) {
        return accomplishments.findByAccomplishmentIdAndPoliticianId(id, politicianId)
                .orElseThrow(() -> new HttpResponseException(404, "Accomplishment not found."));
    }

    private void requirePolitician(UUID id) {
        politicians.findById(id).filter(p -> !"ARCHIVED".equals(p.getStatus()))
                .orElseThrow(() -> new HttpResponseException(404, "Politician not found."));
    }

    private void apply(Accomplishment entry, UpsertRequest request) {
        sources.validateSourceUrl(request.sourceUrl());
        if (request.accomplishmentDate() != null && request.accomplishmentYear() != null) {
            throw new HttpResponseException(422, "Provide a date or a year, not both.");
        }
        if (request.accomplishmentDate() != null && (request.accomplishmentDate().getYear() < 1
                || request.accomplishmentDate().getYear() > 9999)) {
            throw new HttpResponseException(422, "Accomplishment date must have a year between 1 and 9999.");
        }
        entry.setTitle(request.title().trim());
        entry.setDescription(request.description().trim());
        entry.setAccomplishmentDate(request.accomplishmentDate());
        entry.setAccomplishmentYear(request.accomplishmentYear());
        entry.setCategory(request.category() == null || request.category().isBlank() ? null : request.category().trim());
        entry.setSourceUrl(CitationUrls.removeTracking(request.sourceUrl()));
        entry.setVisible(request.visible());
    }
}
