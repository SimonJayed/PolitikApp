package com.politikapp.backend.politician;

import com.politikapp.backend.audit.AdminActivityLogService;
import com.politikapp.backend.politician.dto.PoliticianResponse;
import com.politikapp.backend.politician.entity.Politician;
import com.politikapp.backend.politician.repository.PoliticianRepository;
import com.politikapp.backend.politician.service.PoliticianMapper;
import com.politikapp.backend.politician.service.PoliticianDuplicates;
import com.politikapp.backend.politician.service.PoliticianService;
import com.politikapp.backend.submission.entity.ProfileEditSubmission;
import com.politikapp.backend.submission.repository.ProfileEditSubmissionRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class PoliticianServiceTests {

    @Mock
    private PoliticianRepository politicianRepository;

    @Mock
    private PoliticianMapper politicianMapper;

    @Mock
    private ProfileEditSubmissionRepository submissionRepository;

    private PoliticianService politicianService;

    @BeforeEach
    void setUp() {
        politicianService = new PoliticianService(
                politicianRepository,
                politicianMapper,
                submissionRepository,
                mock(AdminActivityLogService.class),
                mock(PoliticianDuplicates.class)
        );
    }

    @Test
    void getPoliticians_batchFetchesSubmissionsWithoutNPlusOne() {
        UUID id1 = UUID.randomUUID();
        UUID id2 = UUID.randomUUID();

        Politician p1 = new Politician();
        p1.setPoliticianId(id1);
        p1.setFullName("Leader One");

        Politician p2 = new Politician();
        p2.setPoliticianId(id2);
        p2.setFullName("Leader Two");

        when(politicianRepository.findAllByOrderByFullNameAsc()).thenReturn(List.of(p1, p2));

        ProfileEditSubmission sub1 = new ProfileEditSubmission();
        sub1.setPoliticianId(id1);

        when(submissionRepository.findByPoliticianIdInAndStatus(any(), eq("PUBLISHED")))
                .thenReturn(List.of(sub1));

        PoliticianResponse r1 = mock(PoliticianResponse.class);
        PoliticianResponse r2 = mock(PoliticianResponse.class);

        when(politicianMapper.toResponses(eq(List.of(p1, p2)), any())).thenReturn(List.of(r1, r2));

        List<PoliticianResponse> results = politicianService.getPoliticians();

        assertEquals(2, results.size());

        // Verify single batch query was executed for all politicians
        verify(submissionRepository, times(1)).findByPoliticianIdInAndStatus(any(), eq("PUBLISHED"));
        verify(submissionRepository, never()).findByPoliticianIdAndStatus(any(), any());
    }

    @Test
    void searchPoliticiansIntersectsPartialNameTokensCaseInsensitively() {
        UUID matchingId = UUID.randomUUID();
        UUID otherId = UUID.randomUUID();
        Politician matching = new Politician();
        matching.setPoliticianId(matchingId);
        matching.setFullName("Juan Dela Cruz");
        Politician other = new Politician();
        other.setPoliticianId(otherId);
        other.setFullName("Juan Santos");

        when(politicianRepository.findByFullNameContainingIgnoreCaseOrderByFullNameAsc("juan"))
                .thenReturn(List.of(matching, other));
        when(politicianRepository.findByFullNameContainingIgnoreCaseOrderByFullNameAsc("cruz"))
                .thenReturn(List.of(matching));
        when(submissionRepository.findByPoliticianIdInAndStatus(List.of(matchingId), "PUBLISHED"))
                .thenReturn(List.of());
        PoliticianResponse response = mock(PoliticianResponse.class);
        when(politicianMapper.toResponses(eq(List.of(matching)), any())).thenReturn(List.of(response));

        List<PoliticianResponse> results = politicianService.searchPoliticians("JUAN  cruz");

        assertEquals(List.of(response), results);
        verify(politicianRepository).findByFullNameContainingIgnoreCaseOrderByFullNameAsc("juan");
        verify(politicianRepository).findByFullNameContainingIgnoreCaseOrderByFullNameAsc("cruz");
    }
}
