package com.politikapp.backend.common;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.politikapp.backend.auth.entity.AuthUser;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;
import java.util.function.Supplier;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AdminMutationReceipts {
    private final EntityManager entities;
    private final ObjectMapper json;

    public AdminMutationReceipts(EntityManager entities, ObjectMapper json) {
        this.entities = entities;
        this.json = json;
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Object run(UUID actor, UUID requestKey, String operation, Object payload, Supplier<?> write) {
        if (requestKey == null) return write.get();
        if (actor == null) throw new HttpResponseException(401, "Sign in again to continue.");
        // The actor row exists before the first attempt, so it can serialize an initial write and a retry.
        var admin = entities.find(AuthUser.class, actor, LockModeType.PESSIMISTIC_WRITE);
        if (admin == null || !"ADMIN".equals(admin.getRole()) || !"ACTIVE".equals(admin.getAccountStatus())) {
            throw new HttpResponseException(403, "An active administrator account is required.");
        }
        try {
            String fingerprint = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(json.writeValueAsBytes(List.of(operation, payload))));
            var previous = entities.find(AdminMutationReceipt.class, requestKey);
            if (previous != null) {
                if (!actor.equals(previous.actorId()) || !previous.fingerprint().equals(fingerprint)) {
                    throw new HttpResponseException(409, "This retry belongs to different submitted values.");
                }
                return json.readTree(previous.response());
            }

            // A receipt and its business change commit together. A rejected write leaves no receipt.
            var result = write.get();
            entities.persist(new AdminMutationReceipt(requestKey, actor, fingerprint, json.writeValueAsString(result)));
            return result;
        } catch (JsonProcessingException | NoSuchAlgorithmException error) {
            throw new IllegalStateException("Could not process the administrative request receipt", error);
        }
    }
}
