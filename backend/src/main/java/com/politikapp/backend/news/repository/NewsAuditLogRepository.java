package com.politikapp.backend.news.repository;

import com.politikapp.backend.news.entity.NewsAuditLog;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;

public interface NewsAuditLogRepository extends JpaRepository<NewsAuditLog, UUID>, JpaSpecificationExecutor<NewsAuditLog> {
    interface ActivityCount {
        String getRecordType();
        String getAction();
        long getTotal();
    }

    @Query("""
            select log.recordType as recordType, log.action as action, count(log) as total
            from NewsAuditLog log group by log.recordType, log.action
            """)
    List<ActivityCount> countByRecordTypeAndAction();
}
