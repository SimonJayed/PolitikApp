package com.politikapp.backend.politician.repository;

import com.politikapp.backend.politician.entity.TimelineEntry;
import jakarta.persistence.LockModeType;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

public interface TimelineEntryRepository extends JpaRepository<TimelineEntry, UUID> {
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select t from TimelineEntry t where t.timelineId = :id")
    Optional<TimelineEntry> findForAdminChange(UUID id);

    List<TimelineEntry> findByPoliticianIdInAndPublicationStatusAndIsHiddenFalse(java.util.Collection<UUID> politicianIds, String publicationStatus);

    @Query("SELECT t FROM TimelineEntry t WHERE t.politicianId = :politicianId AND t.publicationStatus = :publicationStatus AND t.isHidden = false ORDER BY t.createdAt DESC")
    List<TimelineEntry> findActiveEntries(UUID politicianId, String publicationStatus);

    List<TimelineEntry> findByPoliticianIdAndPublicationStatusAndIsHiddenFalseOrderByCreatedAtDesc(UUID politicianId, String publicationStatus);

    @Modifying
    @Query("UPDATE TimelineEntry t SET t.isHidden = true, t.updatedAt = CURRENT_INSTANT WHERE t.submissionId = :submissionId")
    void softDeleteBySubmissionId(UUID submissionId);

    long countByPublicationStatusAndIsHiddenFalse(String publicationStatus);
}
