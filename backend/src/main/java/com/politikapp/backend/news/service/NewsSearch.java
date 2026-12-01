package com.politikapp.backend.news.service;

import java.text.Normalizer;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

final class NewsSearch {
    private static final Pattern MARKS = Pattern.compile("\\p{M}+");
    private static final Pattern WORD = Pattern.compile("[\\p{L}\\p{N}]+");
    private static final Set<String> ACRONYM_CONNECTORS = Set.of("of", "and", "the", "ng", "sa");
    private static final int EXACT = 3;
    private static final int PREFIX = 2;
    private static final int TYPO = 1;

    private final List<String> terms;

    NewsSearch(String query) {
        terms = words(query).stream().distinct().toList();
    }

    int score(Document article) {
        if (terms.isEmpty()) return 0;
        var titles = wordSet(article.headline(), article.originalTitle());
        var summary = wordSet(article.summary(), null);
        var sourceWords = words(article.source());
        var source = wordSet(article.source(), sourceWords.stream().filter(word -> !ACRONYM_CONNECTORS.contains(word))
                .map(word -> word.substring(0, 1)).collect(Collectors.joining()));
        Set<String> body = null;
        int score = 0;
        int typos = 0;
        for (String term : terms) {
            // Prefer an exact or prefix match before spending the query's one-typo allowance.
            int match = bestScore(term, titles, summary, source, false);
            if (match == 0) {
                if (body == null) body = wordSet(article.content(), null);
                match = fieldScore(term, body, 4, 4, false);
            }
            if (match == 0) {
                if (++typos > 1 || term.length() < 3 || (term.length() == 3 && terms.size() == 1)) return 0;
                match = bestScore(term, titles, summary, source, true);
                if (match == 0 && (terms.size() > 1 || term.length() >= 7)) match = fieldScore(term, body, 4, 4, true);
                if (match == 0) return 0;
            }
            score += match;
        }
        return score;
    }

    private int bestScore(String term, Set<String> titles, Set<String> summary, Set<String> source, boolean fuzzy) {
        int match = fieldScore(term, titles, 16, 3, fuzzy);
        if (match == 0) match = fieldScore(term, summary, 12, 3, fuzzy);
        if (match == 0) match = fieldScore(term, source, 8, 3, fuzzy);
        return match;
    }

    private int fieldScore(String term, Set<String> words, int weight, int prefixLength, boolean fuzzy) {
        if (fuzzy) {
            if (!term.chars().allMatch(Character::isLetter)) return 0;
            return words.stream().anyMatch(word -> closeWord(term, word)) ? weight + TYPO : 0;
        }
        if (words.contains(term)) return weight + EXACT;
        if (term.length() >= prefixLength && words.stream().anyMatch(word -> word.startsWith(term))) return weight + PREFIX;
        return 0;
    }

    private boolean closeWord(String term, String word) {
        // Short keywords need a corroborating term and an adjacent swap, rather than a substitution.
        if (term.length() == 3) {
            return word.length() == 3 && (word.equals("" + term.charAt(1) + term.charAt(0) + term.charAt(2))
                    || word.equals("" + term.charAt(0) + term.charAt(2) + term.charAt(1)));
        }
        if (terms.size() == 1 && term.charAt(0) != word.charAt(0)) return false;
        if (oneEdit(term, word)) return true;
        // A longer keyword can be both incomplete and misspelled. Require other exact/prefix evidence.
        if (terms.size() == 1 || term.length() < 5 || word.length() <= term.length() || term.charAt(0) != word.charAt(0)) return false;
        for (int length = term.length() - 1; length < Math.min(word.length(), term.length() + 2); length++) {
            if (oneEdit(term, word.substring(0, length))) return true;
        }
        return false;
    }

    private static boolean oneEdit(String first, String second) {
        if (Math.abs(first.length() - second.length()) > 1) return false;
        if (first.length() > second.length()) return oneEdit(second, first);
        int index = 0;
        while (index < first.length() && first.charAt(index) == second.charAt(index)) index++;
        if (index == first.length()) return second.length() > first.length();
        if (first.length() != second.length()) return first.regionMatches(index, second, index + 1, first.length() - index);
        return first.regionMatches(index + 1, second, index + 1, first.length() - index - 1)
                || (index + 1 < first.length() && first.charAt(index) == second.charAt(index + 1)
                && first.charAt(index + 1) == second.charAt(index)
                && first.regionMatches(index + 2, second, index + 2, first.length() - index - 2));
    }

    private static List<String> words(String value) {
        if (value == null || value.isEmpty()) return List.of();
        String normalized = MARKS.matcher(Normalizer.normalize(value, Normalizer.Form.NFD)).replaceAll("").toLowerCase(Locale.ROOT);
        return WORD.matcher(normalized).results().map(result -> result.group()).toList();
    }

    private static Set<String> wordSet(String first, String second) {
        return java.util.stream.Stream.concat(words(first).stream(), words(second).stream()).collect(Collectors.toSet());
    }

    record Document(UUID id, Instant publishedAt, String headline, String originalTitle, String summary, String content, String source) {}
    record Match(UUID id, Instant publishedAt, int score) {}
}
