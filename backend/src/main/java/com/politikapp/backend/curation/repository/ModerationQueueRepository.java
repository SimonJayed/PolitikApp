package com.politikapp.backend.curation.repository;

import com.politikapp.backend.curation.entity.ModerationQueue;
import jakarta.persistence.LockModeType;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.stereotype.Repository;

@Repository
public interface ModerationQueueRepository extends JpaRepository<ModerationQueue, UUID> {
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select q from ModerationQueue q where q.queueId = :id")
    Optional<ModerationQueue> findForAdminChange(UUID id);

    Optional<ModerationQueue> findBySubmissionId(UUID submissionId);

    List<ModerationQueue> findByQueueStatusInOrderByCreatedAtDesc(List<String> statuses);

    List<ModerationQueue> findAllByOrderByCreatedAtDesc();

    List<ModerationQueue> findByPoliticianIdOrderByCreatedAtDesc(UUID politicianId);

    List<ModerationQueue> findByChallengeTargetId(UUID challengeTargetId);

    long countByQueueStatusIn(List<String> statuses);

    long countByQueueStatus(String status);
}
