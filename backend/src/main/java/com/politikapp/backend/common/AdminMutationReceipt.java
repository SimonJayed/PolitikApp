package com.politikapp.backend.common;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.util.UUID;

@Entity
@Table(name = "admin_mutation_receipts", schema = "public")
public class AdminMutationReceipt {
    @Id
    private UUID id;

    @Column(name = "actor_id", nullable = false)
    private UUID actorId;

    @Column(nullable = false, length = 64)
    private String fingerprint;

    @Column(nullable = false, columnDefinition = "text")
    private String response;

    protected AdminMutationReceipt() {}

    AdminMutationReceipt(UUID id, UUID actorId, String fingerprint, String response) {
        this.id = id;
        this.actorId = actorId;
        this.fingerprint = fingerprint;
        this.response = response;
    }

    UUID actorId() { return actorId; }
    String fingerprint() { return fingerprint; }
    String response() { return response; }
}
