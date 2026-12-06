package com.politikapp.backend.common;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "admin_mutation_receipts", schema = "public")
public class AdminMutationReceipt {
    @Id
    @Column(length = 73)
    private String id;

    @Column(nullable = false, length = 64)
    private String fingerprint;

    @Column(nullable = false, columnDefinition = "text")
    private String response;

    protected AdminMutationReceipt() {}

    AdminMutationReceipt(String id, String fingerprint, String response) {
        this.id = id;
        this.fingerprint = fingerprint;
        this.response = response;
    }

    String fingerprint() { return fingerprint; }
    String response() { return response; }
}
