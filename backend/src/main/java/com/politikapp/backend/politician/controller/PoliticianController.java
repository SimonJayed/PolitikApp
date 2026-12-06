package com.politikapp.backend.politician.controller;

import com.politikapp.backend.auth.security.AuthPrincipal;
import com.politikapp.backend.common.AdminMutationReceipts;
import com.politikapp.backend.common.HttpResponseException;
import com.politikapp.backend.politician.dto.CreatePoliticianRequest;
import com.politikapp.backend.politician.dto.PoliticianDuplicateCandidate;
import com.politikapp.backend.politician.dto.PoliticianResponse;
import com.politikapp.backend.politician.dto.UpdatePoliticianRequest;
import com.politikapp.backend.politician.service.PoliticianService;
import com.politikapp.backend.politician.service.PoliticianDuplicates;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/politicians")
public class PoliticianController {
    private final PoliticianService politicianService;
    private final AdminMutationReceipts receipts;
    public PoliticianController(PoliticianService politicianService, AdminMutationReceipts receipts) {
        this.politicianService = politicianService;
        this.receipts = receipts;
    }

    @GetMapping
    public ResponseEntity<List<PoliticianResponse>> getPoliticians() {
        return ResponseEntity.ok(politicianService.getPoliticians());
    }

    @GetMapping("/{id}")
    public ResponseEntity<PoliticianResponse> getPolitician(@PathVariable UUID id) {
        return ResponseEntity.ok(politicianService.getPolitician(id));
    }

    @GetMapping("/search")
    public ResponseEntity<List<PoliticianResponse>> searchPoliticians(@RequestParam String name) {
        return ResponseEntity.ok(politicianService.searchPoliticians(name));
    }

    public record DuplicateSearch(@NotBlank @Size(max = 150) String fullName,
                                  @Size(max = 100) String position, @Size(max = 100) String jurisdiction,
                                  LocalDate termStart, LocalDate termEnd, UUID excludeId) {}

    @PostMapping("/duplicate-check")
    public List<PoliticianDuplicateCandidate> checkDuplicates(
            @jakarta.validation.Valid @RequestBody DuplicateSearch request, Authentication authentication) {
        return politicianService.findPotentialDuplicates(new PoliticianDuplicates.Details(request.fullName(),
                request.position(), request.jurisdiction(), request.termStart(), request.termEnd()), request.excludeId(),
                authenticatedUserId(authentication));
    }

    @GetMapping("/{id}/duplicate-review")
    public PoliticianResponse reviewDuplicate(@PathVariable UUID id, Authentication authentication) {
        return politicianService.reviewDuplicate(id, authenticatedUserId(authentication));
    }

    @PostMapping
    public ResponseEntity<?> createPolitician(
            @jakarta.validation.Valid @RequestBody CreatePoliticianRequest request,
            @RequestHeader(name = "Duplicate-Confirmation", required = false) String confirmation,
            @RequestHeader(name = "Idempotency-Key", required = false) UUID requestKey,
            Authentication authentication
    ) {
        UUID adminId = authenticatedUserId(authentication);
        Object created = receipts.run(adminId, requestKey, "politician:create", request,
                () -> politicianService.createPolitician(request, adminId, confirmation));
        return ResponseEntity.status(HttpStatus.CREATED).body(created);
    }

    @PutMapping("/{id}")
    public ResponseEntity<?> updatePolitician(
            @PathVariable UUID id,
            @jakarta.validation.Valid @RequestBody UpdatePoliticianRequest updates,
            @RequestHeader(name = "Duplicate-Confirmation", required = false) String confirmation,
            @RequestHeader(name = "Idempotency-Key", required = false) UUID requestKey,
            Authentication authentication
    ) {
        UUID adminId = authenticatedUserId(authentication);
        return ResponseEntity.ok(receipts.run(adminId, requestKey, "politician:update:" + id, updates,
                () -> politicianService.updatePolitician(id, updates, adminId, confirmation)));
    }

    @org.springframework.web.bind.annotation.DeleteMapping("/{id}")
    public ResponseEntity<Void> archivePolitician(@PathVariable UUID id, Authentication authentication) {
        politicianService.archivePolitician(id, authenticatedUserId(authentication));
        return ResponseEntity.noContent().build();
    }

    private UUID authenticatedUserId(Authentication authentication) {
        if (authentication == null || !(authentication.getPrincipal() instanceof AuthPrincipal principal)) {
            throw new HttpResponseException(401, "Authentication required.");
        }

        return principal.getUserId();
    }
}
