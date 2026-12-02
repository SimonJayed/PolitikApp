package com.politikapp.backend.politician.controller;

import com.politikapp.backend.auth.security.AuthPrincipal;
import com.politikapp.backend.common.HttpResponseException;
import com.politikapp.backend.politician.dto.CreatePoliticianRequest;
import com.politikapp.backend.politician.dto.PoliticianResponse;
import com.politikapp.backend.politician.dto.UpdatePoliticianRequest;
import com.politikapp.backend.politician.service.PoliticianService;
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
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/politicians")
public class PoliticianController {
    private final PoliticianService politicianService;
    public PoliticianController(PoliticianService politicianService) {
        this.politicianService = politicianService;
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

    @PostMapping
    public ResponseEntity<PoliticianResponse> createPolitician(
            @jakarta.validation.Valid @RequestBody CreatePoliticianRequest request,
            Authentication authentication
    ) {
        PoliticianResponse created = politicianService.createPolitician(request, authenticatedUserId(authentication));
        return ResponseEntity.status(HttpStatus.CREATED).body(created);
    }

    @PutMapping("/{id}")
    public ResponseEntity<PoliticianResponse> updatePolitician(
            @PathVariable UUID id,
            @jakarta.validation.Valid @RequestBody UpdatePoliticianRequest updates,
            Authentication authentication
    ) {
        return ResponseEntity.ok(politicianService.updatePolitician(id, updates, authenticatedUserId(authentication)));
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
