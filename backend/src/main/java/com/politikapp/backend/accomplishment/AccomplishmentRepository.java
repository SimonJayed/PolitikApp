package com.politikapp.backend.accomplishment;

import jakarta.persistence.LockModeType;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;

public interface AccomplishmentRepository extends JpaRepository<Accomplishment, UUID> {
    List<Accomplishment> findByPoliticianIdOrderByCreatedAtDescAccomplishmentIdAsc(UUID politicianId);
    List<Accomplishment> findByPoliticianIdAndVisibleTrueOrderByCreatedAtDescAccomplishmentIdAsc(UUID politicianId);
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    Optional<Accomplishment> findByAccomplishmentIdAndPoliticianId(UUID accomplishmentId, UUID politicianId);
    Optional<Accomplishment> findByAccomplishmentIdAndPoliticianIdAndVisibleTrue(UUID accomplishmentId, UUID politicianId);
}
