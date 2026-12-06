package com.politikapp.backend.politician.service;

import static com.politikapp.backend.audit.AdminActivityLogService.Action.*;
import static com.politikapp.backend.audit.AdminActivityLogService.RecordType.POLITICIAN_PROFILE;
import static com.politikapp.backend.audit.AdminActivityLogService.privateValue;

import com.politikapp.backend.audit.AdminActivityLogService;
import com.politikapp.backend.common.HttpResponseException;
import com.politikapp.backend.politician.dto.CreatePoliticianRequest;
import com.politikapp.backend.politician.dto.PoliticianDuplicateCandidate;
import com.politikapp.backend.politician.dto.PoliticianResponse;
import com.politikapp.backend.politician.dto.UpdatePoliticianRequest;
import com.politikapp.backend.politician.entity.Politician;
import com.politikapp.backend.politician.repository.PoliticianRepository;
import com.politikapp.backend.submission.entity.ProfileEditSubmission;
import com.politikapp.backend.submission.repository.ProfileEditSubmissionRepository;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
@SuppressWarnings("null")
public class PoliticianService {
    private final PoliticianRepository politicianRepository;
    private final PoliticianMapper politicianMapper;
    private final ProfileEditSubmissionRepository submissionRepository;
    private final AdminActivityLogService audit;
    private final PoliticianDuplicates duplicates;

    public PoliticianService(
            PoliticianRepository politicianRepository,
            PoliticianMapper politicianMapper,
            ProfileEditSubmissionRepository submissionRepository,
            AdminActivityLogService audit,
            PoliticianDuplicates duplicates
    ) {
        this.politicianRepository = politicianRepository;
        this.politicianMapper = politicianMapper;
        this.submissionRepository = submissionRepository;
        this.audit = audit;
        this.duplicates = duplicates;
    }

    @Transactional(readOnly = true)
    public List<PoliticianResponse> getPoliticians() {
        return mapPoliticiansWithSubmissions(politicianRepository.findAllByOrderByFullNameAsc());
    }

    @Transactional(readOnly = true)
    public PoliticianResponse getPolitician(UUID politicianId) {
        return politicianRepository.findById(politicianId)
                .filter(p -> !"ARCHIVED".equals(p.getStatus()))
                .map(politicianMapper::toResponse)
                .orElseThrow(() -> new HttpResponseException(404, "Not Found: Politician record does not exist."));
    }

    @Transactional(readOnly = true)
    public List<PoliticianResponse> searchPoliticians(String name) {
        if (name == null || name.isBlank()) {
            return getPoliticians();
        }

        List<Politician> matches = null;
        for (String token : name.trim().split("\\s+")) {
            List<Politician> tokenMatches =
                    politicianRepository.findByFullNameContainingIgnoreCaseOrderByFullNameAsc(token.toLowerCase());
            if (matches == null) {
                matches = tokenMatches;
            } else {
                var matchingIds = tokenMatches.stream()
                        .map(Politician::getPoliticianId)
                        .collect(Collectors.toSet());
                matches = matches.stream()
                        .filter(p -> matchingIds.contains(p.getPoliticianId()))
                        .toList();
            }
        }

        return mapPoliticiansWithSubmissions(matches == null ? Collections.emptyList() : matches);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public void archivePolitician(UUID id, UUID adminId) {
        var admin = audit.requireAdmin(adminId);
        duplicates.lockWrites();
        Politician politician = politicianRepository.findForAdminChange(id)
                .orElseThrow(() -> new HttpResponseException(404, "Politician not found."));
        if ("ARCHIVED".equals(politician.getStatus())) return;
        var before = profileValues(politician);
        politician.setStatus("ARCHIVED");
        politicianRepository.save(politician);
        audit.record(admin, ARCHIVE_PROFILE, POLITICIAN_PROFILE, id, politician.getFullName(), null,
                before, profileValues(politician));
    }

    private List<PoliticianResponse> mapPoliticiansWithSubmissions(List<Politician> politicians) {
        if (politicians.isEmpty()) {
            return Collections.emptyList();
        }

        List<UUID> politicianIds = politicians.stream()
                .map(Politician::getPoliticianId)
                .filter(Objects::nonNull)
                .toList();

        Map<UUID, List<ProfileEditSubmission>> submissionsByPolitician = submissionRepository
                .findByPoliticianIdInAndStatus(politicianIds, "PUBLISHED")
                .stream()
                .collect(Collectors.groupingBy(ProfileEditSubmission::getPoliticianId));

        return politicianMapper.toResponses(politicians.stream()
                .filter(p -> !"ARCHIVED".equals(p.getStatus())).toList(), submissionsByPolitician);
    }

    @Transactional(readOnly = true)
    public List<PoliticianDuplicateCandidate> findPotentialDuplicates(
            PoliticianDuplicates.Details details, UUID exclude, UUID adminId) {
        audit.requireAdmin(adminId);
        return duplicates.find(details, exclude);
    }

    @Transactional(readOnly = true)
    public PoliticianResponse reviewDuplicate(UUID politicianId, UUID adminId) {
        audit.requireAdmin(adminId);
        return politicianRepository.findById(politicianId)
                .map(politicianMapper::toResponse)
                .orElseThrow(() -> new HttpResponseException(404, "Politician not found."));
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public PoliticianResponse updatePolitician(UUID politicianId, UpdatePoliticianRequest updates, UUID adminId,
                                               String confirmation) {
        var admin = audit.requireAdmin(adminId);
        duplicates.lockWrites();
        Politician politician = politicianRepository.findForAdminChange(politicianId)
                .orElseThrow(() -> new HttpResponseException(404, "Not Found: Politician record does not exist."));

        if (!"CONGRESS_DATASET".equals(politician.getProfileOrigin())
                && (updates.position()==null || updates.position().isBlank()
                    || updates.jurisdiction()==null || updates.jurisdiction().isBlank())) {
            throw new HttpResponseException(400, "Position and jurisdiction are required for curated profiles.");
        }
        validateName(updates.fullName());
        String position = trimmedOrNull(updates.position());
        String jurisdiction = trimmedOrNull(updates.jurisdiction());
        if (!Objects.equals(politician.getFullName(), updates.fullName())
                || !Objects.equals(politician.getPosition(), position)
                || !Objects.equals(politician.getJurisdiction(), jurisdiction)) {
            duplicates.requireReview(new PoliticianDuplicates.Details(updates.fullName(), position,
                    jurisdiction, politician.getTermStart(), politician.getTermEnd()),
                    politicianId, adminId, updates, confirmation);
        }
        var before = profileValues(politician);
        politician.setFullName(updates.fullName());
        politician.setPosition(position);
        politician.setJurisdiction(jurisdiction);
        politician.setPartyAffiliation(updates.partyAffiliation());
        politician.setProfileImageUrl(updates.profileImageUrl());
        politician.setBiography(updates.biography());

        Politician saved = politicianRepository.save(politician);
        audit.record(admin, UPDATE_PROFILE, POLITICIAN_PROFILE, politicianId, saved.getFullName(), null,
                before, profileValues(saved));
        return politicianMapper.toResponse(saved);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public PoliticianResponse createPolitician(CreatePoliticianRequest request, UUID adminId, String confirmation) {
        var admin = audit.requireAdmin(adminId);
        if (request.status() != null && !List.of("ACTIVE", "INACTIVE", "ARCHIVED").contains(request.status())) {
            throw new HttpResponseException(400, "Invalid politician status.");
        }
        validateName(request.fullName());
        if (request.position() == null || request.position().isBlank()) {
            throw new HttpResponseException(400, "Bad Request: Position is required.");
        }
        if (request.jurisdiction() == null || request.jurisdiction().isBlank()) {
            throw new HttpResponseException(400, "Bad Request: Jurisdiction is required.");
        }
        if (request.termStart() == null) {
            throw new HttpResponseException(400, "Bad Request: Term start date is required.");
        }
        if (request.termEnd() == null) {
            throw new HttpResponseException(400, "Bad Request: Term end date is required.");
        }
        if (request.termEnd().isBefore(request.termStart())) {
            throw new HttpResponseException(400, "Bad Request: Term end cannot be before term start.");
        }

        duplicates.lockWrites();
        duplicates.requireReview(new PoliticianDuplicates.Details(request.fullName(), request.position(),
                request.jurisdiction(), request.termStart(), request.termEnd()), null, adminId, request, confirmation);

        Politician politician = new Politician();
        politician.setFullName(request.fullName().trim());
        politician.setPosition(request.position().trim());
        politician.setJurisdiction(request.jurisdiction().trim());
        politician.setPartyAffiliation(request.partyAffiliation() != null ? request.partyAffiliation().trim() : null);
        politician.setProfileImageUrl(request.profileImageUrl() != null ? request.profileImageUrl().trim() : null);
        politician.setBiography(request.biography() != null ? request.biography().trim() : null);
        politician.setStatus(request.status() != null && !request.status().isBlank() ? request.status().trim() : "ACTIVE");
        politician.setTermStart(request.termStart());
        politician.setTermEnd(request.termEnd());

        Politician saved = politicianRepository.save(politician);
        audit.record(admin, CREATE_PROFILE, POLITICIAN_PROFILE, saved.getPoliticianId(), saved.getFullName(), null,
                null, profileValues(saved));
        return politicianMapper.toResponse(saved);
    }

    private static String trimmedOrNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    private static void validateName(String fullName) {
        if (PoliticianNameSimilarity.parse(fullName).words().isEmpty()) {
            throw new HttpResponseException(400, "fullName: Enter a name with letters or numbers.");
        }
    }

    private static Map<String, Object> profileValues(Politician politician) {
        var values = new LinkedHashMap<String, Object>();
        values.put("Name", politician.getFullName());
        values.put("Position", politician.getPosition());
        values.put("Jurisdiction", politician.getJurisdiction());
        values.put("Party affiliation", politician.getPartyAffiliation());
        values.put("Biography", politician.getBiography());
        values.put("Profile image URL", privateValue(politician.getProfileImageUrl()));
        values.put("Status", politician.getStatus());
        values.put("Term start", politician.getTermStart());
        values.put("Term end", politician.getTermEnd());
        return values;
    }
}
