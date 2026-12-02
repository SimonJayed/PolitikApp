package com.politikapp.backend.curation.service;

import static com.politikapp.backend.audit.AdminActivityLogService.Action.*;
import static com.politikapp.backend.audit.AdminActivityLogService.timelineValues;

import com.politikapp.backend.audit.AdminActivityLogService;
import com.politikapp.backend.common.HttpResponseException;
import com.politikapp.backend.politician.entity.Politician;
import com.politikapp.backend.submission.entity.ProfileEditSubmission;
import com.politikapp.backend.submission.service.CitationUrls;
import com.politikapp.backend.politician.entity.TimelineEntry;
import com.politikapp.backend.politician.repository.PoliticianRepository;
import com.politikapp.backend.submission.repository.ProfileEditSubmissionRepository;
import com.politikapp.backend.politician.repository.TimelineEntryRepository;
import com.politikapp.backend.curation.dto.AdminCurationDtos.*;
import com.politikapp.backend.curation.entity.ModerationQueue;
import com.politikapp.backend.curation.repository.ModerationQueueRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.*;
import java.util.stream.Collectors;
import com.politikapp.backend.curation.dto.AdminCurationSummaryResponse;

@Service
public class AdminCurationService {
    private static final Logger log = LoggerFactory.getLogger(AdminCurationService.class);

    private final PoliticianRepository politicianRepository;
    private final ProfileEditSubmissionRepository submissionRepository;
    private final TimelineEntryRepository timelineEntryRepository;
    private final ModerationQueueRepository moderationQueueRepository;
    private final AdminActivityLogService audit;

    private static final String RESOLVED_DISMISSED = "RESOLVED_DISMISSED";

    public AdminCurationService(
            PoliticianRepository politicianRepository,
            ProfileEditSubmissionRepository submissionRepository,
            TimelineEntryRepository timelineEntryRepository,
            ModerationQueueRepository moderationQueueRepository,
            AdminActivityLogService audit
    ) {
        this.politicianRepository = politicianRepository;
        this.submissionRepository = submissionRepository;
        this.timelineEntryRepository = timelineEntryRepository;
        this.moderationQueueRepository = moderationQueueRepository;
        this.audit = audit;
    }

    /**
     * Direct Admin CRUD: Add a verified curated metric (bills, projects, budgets, COA audits).
     * Requires a web citation from any domain; the administrator verifies its claims.
     */
    @Transactional
    public TimelineEntry addCuratedMetric(AdminMetricUpsertRequest request, UUID adminId) {
        log.info("Admin {} adding curated metric for politician {}", adminId, request.politicianId());
        CivicRecordValidation.validate(request);

        politicianRepository.findById(request.politicianId()).filter(profile -> !"ARCHIVED".equals(profile.getStatus()))
                .orElseThrow(() -> new HttpResponseException(404, "Politician not found: " + request.politicianId()));

        ProfileEditSubmission submission = ProfileEditSubmission.directPublished(
                request.politicianId(),
                adminId,
                CitationUrls.removeTracking(request.primarySourceUrl()),
                request.categoryTag().trim(),
                request.actionIdentifier().trim(),
                request.actionDetails() != null ? request.actionDetails() : Collections.emptyMap(),
                request.impactSummary().trim(),
                request.verificationNotes()
        );
        submission = submissionRepository.save(submission);

        TimelineEntry timeline = TimelineEntry.publishedFrom(submission);
        TimelineEntry saved = timelineEntryRepository.save(timeline);
        audit.recordTimeline(adminId, ADD_RECORD, saved, null);
        return saved;
    }

    /**
     * Direct Admin CRUD: Update an existing published metric.
     */
    @Transactional
    public TimelineEntry updateCuratedMetric(UUID timelineId, AdminMetricUpsertRequest request, UUID adminId) {
        log.info("Admin {} updating curated metric {}", adminId, timelineId);
        CivicRecordValidation.validate(request);

        TimelineEntry timeline = timelineEntryRepository.findForAdminChange(timelineId)
                .orElseThrow(() -> new HttpResponseException(404, "Timeline entry not found: " + timelineId));

        if (timeline.getIsHidden()) throw new HttpResponseException(409, "Hidden records cannot be edited as published records.");

        if (!timeline.getPoliticianId().equals(request.politicianId())) {
            throw new HttpResponseException(400, "A record cannot be moved to another politician.");
        }
        if (timeline.getActionDetails() != null && (timeline.getActionDetails().containsKey("openCongressId")
                || timeline.getActionDetails().containsKey("sourceKey"))) {
            throw new HttpResponseException(409, "Edit imported Congress records through the Congress verification workflow.");
        }
        var before = timelineValues(timeline);
        timeline.setCategoryTag(request.categoryTag().trim());
        timeline.setActionIdentifier(request.actionIdentifier().trim());
        timeline.setActionDetails(request.actionDetails() != null ? request.actionDetails() : Collections.emptyMap());
        timeline.setSummary(request.impactSummary().trim());
        timeline.setSourceUrl(CitationUrls.removeTracking(request.primarySourceUrl()));
        timeline.setVerificationNotes(request.verificationNotes());

        if (timeline.getSubmissionId() != null) {
            submissionRepository.findById(timeline.getSubmissionId()).ifPresent(sub -> {
                sub.setCategoryTag(request.categoryTag().trim());
                sub.setActionIdentifier(request.actionIdentifier().trim());
                sub.setActionDetails(request.actionDetails() != null ? request.actionDetails() : Collections.emptyMap());
                sub.setImpactSummary(request.impactSummary().trim());
                sub.setSourceUrl(timeline.getSourceUrl());
                sub.setVerificationNotes(request.verificationNotes());
                submissionRepository.save(sub);
            });
        }

        TimelineEntry saved = timelineEntryRepository.save(timeline);
        audit.recordTimeline(adminId, UPDATE_RECORD, saved, before);
        return saved;
    }

    /**
     * Direct Admin CRUD: Soft-delete / hide a published metric.
     */
    @Transactional
    public void deleteCuratedMetric(UUID timelineId, UUID adminId, String reason) {
        log.info("Admin {} hiding curated metric {}", adminId, timelineId);
        TimelineEntry timeline = timelineEntryRepository.findForAdminChange(timelineId)
                .orElseThrow(() -> new HttpResponseException(404, "Timeline entry not found: " + timelineId));

        if (timeline.getIsHidden() && RESOLVED_DISMISSED.equals(timeline.getPublicationStatus())) return;
        var before = timelineValues(timeline);
        timeline.setIsHidden(true);
        timeline.setPublicationStatus(RESOLVED_DISMISSED);
        timelineEntryRepository.save(timeline);

        if (timeline.getSubmissionId() != null) {
            submissionRepository.findById(timeline.getSubmissionId()).ifPresent(sub -> {
                sub.setStatus(RESOLVED_DISMISSED);
                sub.setAdminResolutionNotes(reason != null ? reason : "Removed by Admin Curator.");
                sub.setResolvedAt(Instant.now());
                submissionRepository.save(sub);
            });
        }
        audit.recordTimeline(adminId, REMOVE_RECORD, timeline, before);
    }

    /**
     * Fetch unified adjudication queue entries with batch-loaded submissions and politicians (no N+1).
     */
    @Transactional(readOnly = true)
    public List<AdjudicationQueueCardResponse> getAdjudicationQueue(String statusFilter) {
        List<ModerationQueue> queueItems;
        if (statusFilter != null && !statusFilter.isBlank() && !statusFilter.equalsIgnoreCase("ALL")) {
            queueItems = moderationQueueRepository.findByQueueStatusInOrderByCreatedAtDesc(List.of(statusFilter.trim().toUpperCase()));
        } else {
            queueItems = moderationQueueRepository.findAllByOrderByCreatedAtDesc();
        }

        if (queueItems.isEmpty()) {
            return Collections.emptyList();
        }

        List<UUID> submissionIds = queueItems.stream()
                .map(ModerationQueue::getSubmissionId)
                .filter(Objects::nonNull)
                .distinct()
                .toList();

        List<UUID> politicianIds = queueItems.stream()
                .map(ModerationQueue::getPoliticianId)
                .filter(Objects::nonNull)
                .distinct()
                .toList();

        Map<UUID, ProfileEditSubmission> submissionMap = submissionIds.isEmpty() ? Collections.emptyMap() :
                submissionRepository.findAllById(submissionIds).stream()
                        .collect(Collectors.toMap(ProfileEditSubmission::getSubmissionId, s -> s, (a, b) -> a));

        Map<UUID, Politician> politicianMap = politicianIds.isEmpty() ? Collections.emptyMap() :
                politicianRepository.findAllById(politicianIds).stream()
                        .collect(Collectors.toMap(Politician::getPoliticianId, p -> p, (a, b) -> a));

        List<AdjudicationQueueCardResponse> responses = new ArrayList<>(queueItems.size());
        for (ModerationQueue q : queueItems) {
            ProfileEditSubmission sub = q.getSubmissionId() != null ? submissionMap.get(q.getSubmissionId()) : null;
            Politician pol = q.getPoliticianId() != null ? politicianMap.get(q.getPoliticianId()) : null;

            String polName = pol != null && pol.getFullName() != null ? pol.getFullName() : "Unknown Politician";

            String itemType = (q.getChallengeTargetId() != null || "CHALLENGE_OPEN".equalsIgnoreCase(q.getQueueStatus()))
                    ? "PUBLIC_CHALLENGE" : "CONTENT_REQUEST";

            responses.add(new AdjudicationQueueCardResponse(
                    q.getQueueId(),
                    q.getSubmissionId(),
                    q.getPoliticianId(),
                    polName,
                    q.getQueueStatus(),
                    itemType,
                    sub != null ? sub.getCategoryTag() : "General",
                    sub != null ? sub.getActionIdentifier() : "UNKNOWN",
                    sub != null ? sub.getActionDetails() : Collections.emptyMap(),
                    sub != null ? sub.getImpactSummary() : "",
                    resolveSourceUrl(sub),
                    q.getChallengeTargetId(),
                    q.getChallengeReason(),
                    q.getEvidenceUrl(),
                    q.getAdminResolutionNotes(),
                    q.getResolvedAt(),
                    q.getCreatedAt()
            ));
        }
        return responses;
    }

    /**
     * Compute lightweight summary metrics for admin curation matrix using direct SQL counts.
     */
    @Transactional(readOnly = true)
    public AdminCurationSummaryResponse getAdjudicationSummary() {
        long pendingCount = moderationQueueRepository.countByQueueStatusIn(
                List.of("SUBMITTED_REQUEST", "CHALLENGE_OPEN", "UNDER_REVIEW")
        );
        long upheldCount = moderationQueueRepository.countByQueueStatus("RESOLVED_UPHELD");
        long dismissedCount = moderationQueueRepository.countByQueueStatus("RESOLVED_DISMISSED");
        long totalPublished = timelineEntryRepository.countByPublicationStatusAndIsHiddenFalse("PUBLISHED");

        return new AdminCurationSummaryResponse(
                pendingCount,
                upheldCount,
                dismissedCount,
                totalPublished
        );
    }

    /**
     * Admin adjudication transition (UNDER_REVIEW, RESOLVED_UPHELD, RESOLVED_DISMISSED).
     */
    @Transactional
    public AdjudicationQueueCardResponse adjudicateItem(UUID queueId, AdjudicationTransitionRequest request, UUID adminId) {
        String targetStatus = request.targetStatus().trim().toUpperCase();
        if (!Set.of("UNDER_REVIEW", "RESOLVED_UPHELD", "RESOLVED_DISMISSED").contains(targetStatus)) {
            throw new HttpResponseException(422, "Invalid target status: " + targetStatus + ". Allowed: UNDER_REVIEW, RESOLVED_UPHELD, RESOLVED_DISMISSED.");
        }

        ModerationQueue queue = moderationQueueRepository.findForAdminChange(queueId)
                .orElseThrow(() -> new HttpResponseException(404, "Adjudication queue item not found: " + queueId));
        if (targetStatus.equals(queue.getQueueStatus()) && "RESOLVED_UPHELD".equals(targetStatus)) {
            throw new HttpResponseException(409, "This item has already been upheld.");
        }

        ProfileEditSubmission submission = submissionRepository.findById(queue.getSubmissionId())
                .orElseThrow(() -> new HttpResponseException(404, "Submission record not found: " + queue.getSubmissionId()));

        queue.setQueueStatus(targetStatus);
        queue.setAdminResolutionNotes(request.adminResolutionNotes().trim());
        submission.setAdminResolutionNotes(request.adminResolutionNotes().trim());
        submission.setStatus(targetStatus);

        Instant now = Instant.now();

        if ("UNDER_REVIEW".equals(targetStatus)) {
            // Keep in review state
        } else if ("RESOLVED_UPHELD".equals(targetStatus)) {
            queue.setResolvedAt(now);
            submission.setResolvedAt(now);

            if (queue.getChallengeTargetId() != null) {
                // Citizen challenge upheld: the target record has proven inaccurate -> hide/archive target timeline entry
                timelineEntryRepository.findForAdminChange(queue.getChallengeTargetId()).ifPresent(targetEntry -> {
                    if (targetEntry.getIsHidden() && RESOLVED_DISMISSED.equals(targetEntry.getPublicationStatus())) return;
                    var before = timelineValues(targetEntry);
                    targetEntry.setIsHidden(true);
                    targetEntry.setPublicationStatus("RESOLVED_DISMISSED");
                    targetEntry.setVerificationNotes("Hidden pursuant to upheld Public Challenge " + queue.getQueueId() + ": " + request.adminResolutionNotes());
                    timelineEntryRepository.save(targetEntry);
                    audit.recordTimeline(adminId, REMOVE_RECORD, targetEntry, before);
                });
            } else {
                // Citizen content request upheld: publish it into the live timeline ledger
                submission.setStatus("PUBLISHED");
                TimelineEntry timeline = TimelineEntry.publishedFrom(submission);
                audit.recordTimeline(adminId, ADD_RECORD, timelineEntryRepository.save(timeline), null);
            }
        } else if ("RESOLVED_DISMISSED".equals(targetStatus)) {
            queue.setResolvedAt(now);
            submission.setResolvedAt(now);
            // Request or challenge was dismissed; no modification to target records
        }

        moderationQueueRepository.save(queue);
        submissionRepository.save(submission);

        Politician politician = politicianRepository.findById(queue.getPoliticianId()).orElse(null);

        String itemType = (queue.getChallengeTargetId() != null || "CHALLENGE_OPEN".equalsIgnoreCase(submission.getStatus()))
                ? "PUBLIC_CHALLENGE" : "CONTENT_REQUEST";

        return new AdjudicationQueueCardResponse(
                queue.getQueueId(),
                queue.getSubmissionId(),
                queue.getPoliticianId(),
                politician != null ? politician.getFullName() : "Unknown Politician",
                queue.getQueueStatus(),
                itemType,
                submission.getCategoryTag(),
                submission.getActionIdentifier(),
                submission.getActionDetails(),
                submission.getImpactSummary(),
                resolveSourceUrl(submission),
                queue.getChallengeTargetId(),
                queue.getChallengeReason(),
                queue.getEvidenceUrl(),
                queue.getAdminResolutionNotes(),
                queue.getResolvedAt(),
                queue.getCreatedAt()
        );
    }

    private String resolveSourceUrl(ProfileEditSubmission submission) {
        if (submission == null) {
            return "";
        }
        return submission.getSourceUrl() != null ? submission.getSourceUrl() : "";
    }

}
