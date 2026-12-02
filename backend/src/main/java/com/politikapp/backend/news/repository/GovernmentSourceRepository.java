package com.politikapp.backend.news.repository;

import com.politikapp.backend.news.entity.GovernmentSource;
import jakarta.persistence.LockModeType;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;

public interface GovernmentSourceRepository extends JpaRepository<GovernmentSource, UUID> {
    List<GovernmentSource> findByActiveTrue();

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select s from GovernmentSource s where s.id = :id")
    Optional<GovernmentSource> findForAdminChange(UUID id);
}
