package com.politikapp.backend.curation.controller;

import com.politikapp.backend.auth.security.AuthPrincipal;
import com.politikapp.backend.common.HttpResponseException;
import com.politikapp.backend.common.AdminMutationReceipts;
import com.politikapp.backend.curation.dto.AdminCurationDtos.*;
import com.politikapp.backend.curation.dto.AdminCurationSummaryResponse;
import com.politikapp.backend.curation.service.AdminCurationService;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/admin")
@PreAuthorize("hasRole('ADMIN')")
public class AdminCurationController {
    private final AdminCurationService adminCurationService;
    private final AdminMutationReceipts receipts;

    public AdminCurationController(AdminCurationService adminCurationService, AdminMutationReceipts receipts) {
        this.adminCurationService = adminCurationService;
        this.receipts = receipts;
    }

    /**
     * Direct Admin CRUD: Add a verified curated metric (bills, projects, budgets, COA audits).
     */
    @PostMapping("/curation/metrics")
    public ResponseEntity<?> addCuratedMetric(
            @Valid @RequestBody AdminMetricUpsertRequest request,
            @RequestHeader(name = "Idempotency-Key", required = false) UUID requestKey,
            @AuthenticationPrincipal AuthPrincipal principal
    ) {
        UUID adminId = adminId(principal);
        return ResponseEntity.ok(receipts.run(adminId, requestKey, "accountability:publish", request,
                () -> adminCurationService.addCuratedMetric(request, adminId)));
    }

    /**
     * Direct Admin CRUD: Update an existing published metric.
     */
    @PutMapping("/curation/metrics/{timelineId}")
    public ResponseEntity<?> updateCuratedMetric(
            @PathVariable UUID timelineId,
            @Valid @RequestBody AdminMetricUpsertRequest request,
            @RequestHeader(name = "Idempotency-Key", required = false) UUID requestKey,
            @AuthenticationPrincipal AuthPrincipal principal
    ) {
        UUID adminId = adminId(principal);
        return ResponseEntity.ok(receipts.run(adminId, requestKey, "accountability:update:" + timelineId, request,
                () -> adminCurationService.updateCuratedMetric(timelineId, request, adminId)));
    }

    /**
     * Direct Admin CRUD: Hide / soft-delete a published metric.
     */
    @DeleteMapping("/curation/metrics/{timelineId}")
    public ResponseEntity<Void> deleteCuratedMetric(
            @PathVariable UUID timelineId,
            @RequestParam(required = false) String reason,
            @AuthenticationPrincipal AuthPrincipal principal
    ) {
        UUID adminId = adminId(principal);
        adminCurationService.deleteCuratedMetric(timelineId, adminId, reason);
        return ResponseEntity.noContent().build();
    }

    /**
     * Fetch unified citizen request & dispute queue.
     */
    @GetMapping("/adjudication/queue")
    public ResponseEntity<List<AdjudicationQueueCardResponse>> getAdjudicationQueue(
            @RequestParam(required = false, defaultValue = "ALL") String status
    ) {
        return ResponseEntity.ok(adminCurationService.getAdjudicationQueue(status));
    }

    /**
     * Fetch aggregated adjudication metrics for admin profile view.
     */
    @GetMapping("/adjudication/summary")
    public ResponseEntity<AdminCurationSummaryResponse> getAdjudicationSummary() {
        return ResponseEntity.ok(adminCurationService.getAdjudicationSummary());
    }

    /**
     * Adjudicate a queue item (UNDER_REVIEW, RESOLVED_UPHELD, RESOLVED_DISMISSED).
     */
    @PostMapping("/adjudication/{queueId}/transition")
    public ResponseEntity<AdjudicationQueueCardResponse> transitionAdjudication(
            @PathVariable UUID queueId,
            @Valid @RequestBody AdjudicationTransitionRequest request,
            @AuthenticationPrincipal AuthPrincipal principal
    ) {
        UUID adminId = adminId(principal);
        AdjudicationQueueCardResponse response = adminCurationService.adjudicateItem(queueId, request, adminId);
        return ResponseEntity.ok(response);
    }

    private static UUID adminId(AuthPrincipal principal) {
        if (principal == null) throw new HttpResponseException(401, "Authentication required.");
        return principal.getUserId();
    }
}
