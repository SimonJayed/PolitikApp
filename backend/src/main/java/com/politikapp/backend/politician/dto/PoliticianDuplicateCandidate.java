package com.politikapp.backend.politician.dto;

import java.time.LocalDate;
import java.util.UUID;

public record PoliticianDuplicateCandidate(UUID politicianId, String fullName, String position, String jurisdiction,
                                           LocalDate termStart, LocalDate termEnd, String profileImageUrl, String status) {}
