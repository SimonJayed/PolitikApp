package com.politikapp.backend.politician.service;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

public final class PoliticianNameSimilarity {
    private static final Set<String> TITLES = Set.of("hon", "honorable", "sen", "senator", "rep",
            "congressman", "congresswoman", "gov", "governor", "mayor", "atty", "dr");
    private static final Set<String> SUFFIXES = Set.of("jr", "sr", "ii", "iii", "iv", "v");
    private static final Pattern MARKS = Pattern.compile("\\p{M}+");
    private static final Pattern EMBEDDED_NICKNAME = Pattern.compile("(?<=\\s)(?:\"[^\"]+\"|“[^”]+”)(?=\\s)");
    private static final Pattern APOSTROPHES = Pattern.compile("['’‘ʼ]");
    private static final Pattern SEPARATORS = Pattern.compile("[^\\p{L}\\p{N}]+");

    private PoliticianNameSimilarity() {}

    public static String normalize(String value) {
        if (value == null) return "";
        String plain = MARKS.matcher(Normalizer.normalize(value, Normalizer.Form.NFKD)).replaceAll("");
        plain = APOSTROPHES.matcher(plain.toLowerCase(Locale.ROOT)).replaceAll("");
        return SEPARATORS.matcher(plain).replaceAll(" ").strip();
    }

    public record Name(List<String> words, String suffix) {}

    public static Name parse(String value) {
        String input = value == null ? "" : EMBEDDED_NICKNAME.matcher(value).replaceAll(" ");
        String[] parts = input.split(",", 3);
        // A comma before a generational suffix does not indicate surname-first order.
        if (parts.length >= 2 && !normalize(parts[1]).isEmpty() && !SUFFIXES.contains(normalize(parts[1]))) {
            input = parts[1] + " " + parts[0] + (parts.length == 3 ? " " + parts[2] : "");
        }
        var words = new ArrayList<>(List.of(normalize(input).split(" ")));
        while (words.size() > 1 && TITLES.contains(words.get(0))) words.remove(0);
        String suffix = words.size() > 1 && SUFFIXES.contains(words.get(words.size() - 1))
                ? words.remove(words.size() - 1) : "";
        return new Name(words.get(0).isEmpty() ? List.of() : List.copyOf(words), suffix);
    }

    // The office context ranks candidates separately and can never make unrelated names match.
    public static int score(Name left, Name right) {
        var a = left.words();
        var b = right.words();
        if (a.isEmpty() || b.isEmpty()) return 0;
        if (!compatibleSuffix(left, right)) return 0;
        if (a.equals(b)) return left.suffix().equals(right.suffix()) ? 3 : 2;
        if (a.size() < 2 || b.size() < 2) return 0;
        if (String.join("", a).equals(String.join("", b))) return 2;

        if (a.get(0).equals(b.get(0)) && a.get(a.size() - 1).equals(b.get(b.size() - 1))
                && compatibleMiddle(a, b)) return 2;

        if (a.size() != b.size()) return 0;
        int differences = 0;
        for (int i = 0; i < a.size(); i++) {
            String first = a.get(i);
            String second = b.get(i);
            if (first.equals(second)) continue;
            if (++differences > 1 || Math.min(first.length(), second.length()) < 4
                    || !oneEditApart(first, second)) return 0;
        }
        return 1;
    }

    public static boolean matchesSourceName(Name draft, Name stored, List<Name> sourceNames) {
        return compatibleSuffix(draft, stored) && sourceNames.stream()
                .anyMatch(source -> compatibleSuffix(draft, source) && draft.words().equals(source.words()));
    }

    private static boolean compatibleSuffix(Name a, Name b) {
        return a.suffix().isEmpty() || b.suffix().isEmpty() || a.suffix().equals(b.suffix());
    }

    private static boolean compatibleMiddle(List<String> a, List<String> b) {
        var first = a.subList(1, a.size() - 1);
        var second = b.subList(1, b.size() - 1);
        if (first.isEmpty() || second.isEmpty()) return true;
        if (first.size() != second.size()) return false;
        for (int i = 0; i < first.size(); i++) {
            String x = first.get(i);
            String y = second.get(i);
            if (!x.equals(y) && (Math.min(x.length(), y.length()) != 1 || x.charAt(0) != y.charAt(0))) return false;
        }
        return true;
    }

    private static boolean oneEditApart(String a, String b) {
        if (a.length() > b.length()) return oneEditApart(b, a);
        if (b.length() - a.length() > 1) return false;
        int start = 0;
        while (start < a.length() && a.charAt(start) == b.charAt(start)) start++;
        if (a.length() != b.length()) return a.substring(start).equals(b.substring(start + 1));
        if (a.substring(start + 1).equals(b.substring(start + 1))) return true;
        return start + 1 < a.length() && a.charAt(start) == b.charAt(start + 1)
                && a.charAt(start + 1) == b.charAt(start)
                && a.substring(start + 2).equals(b.substring(start + 2));
    }
}
