import com.politikapp.backend.politician.service.PoliticianNameSimilarity;
import com.politikapp.backend.politician.service.PoliticianNameSimilarity.Name;
import com.politikapp.backend.politician.service.PoliticianSourceNames;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Properties;
import java.util.UUID;

/** Read-only report using PolitikApp's duplicate name rules and the configured PostgreSQL database. */
public class PoliticianDuplicateReport {
    private record Profile(UUID id, String name, Name parsed, String position, String jurisdiction,
                           String term, String status) {}

    public static void main(String[] args) throws Exception {
        if (args.length != 1) throw new IllegalArgumentException("Supply an output Markdown filename.");
        var config = new Properties();
        try (var reader = Files.newBufferedReader(Path.of("backend/.env"))) {
            config.load(reader);
        }
        try (var connection = DriverManager.getConnection(config.getProperty("DATABASE_URL"),
                config.getProperty("DATABASE_USERNAME"), config.getProperty("DATABASE_PASSWORD"))) {
            connection.setReadOnly(true);
            connection.setTransactionIsolation(Connection.TRANSACTION_REPEATABLE_READ);
            connection.setAutoCommit(false);
            try (var statement = connection.createStatement()) {
                statement.execute("set local statement_timeout = '30s'");
            }
            String report = report(connection);
            connection.rollback();
            Files.writeString(Path.of(args[0]), report, StandardCharsets.UTF_8);
        } catch (SQLException error) {
            // Keep connection details and environment credentials out of the report and command output.
            System.err.println("Read-only duplicate audit failed. SQLSTATE " + error.getSQLState()
                    + (error.getCause() == null ? "" : " (" + error.getCause().getClass().getSimpleName() + ")"));
            System.exit(1);
        }
    }

    private static String report(Connection connection) throws SQLException {
        var profiles = new ArrayList<Profile>();
        String snapshot;
        try (var statement = connection.createStatement();
             var rows = statement.executeQuery("select to_char(current_timestamp at time zone 'Asia/Manila', 'YYYY-MM-DD HH24:MI:SS')")) {
            rows.next();
            snapshot = rows.getString(1);
        }
        try (var statement = connection.createStatement();
             var rows = statement.executeQuery("""
                     select politician_id, full_name, position, jurisdiction,
                            concat_ws(' to ', term_start, term_end) as term, status
                     from public.politicians order by full_name, politician_id
                     """)) {
            while (rows.next()) {
                var name = rows.getString("full_name");
                profiles.add(new Profile(rows.getObject("politician_id", UUID.class), name, PoliticianNameSimilarity.parse(name),
                        rows.getString("position"), rows.getString("jurisdiction"), rows.getString("term"), rows.getString("status")));
            }
        }
        var pairs = new StringBuilder();
        var sourceNames = PoliticianSourceNames.read(connection);
        Map<UUID, Profile> flagged = new LinkedHashMap<>();
        int count = 0;
        for (int i = 0; i < profiles.size(); i++) {
            var first = profiles.get(i);
            for (int j = i + 1; j < profiles.size(); j++) {
                var second = profiles.get(j);
                int score = PoliticianNameSimilarity.score(first.parsed(), second.parsed());
                if (score < 2 && (PoliticianNameSimilarity.matchesSourceName(first.parsed(), second.parsed(),
                        sourceNames.getOrDefault(second.id(), List.of()))
                        || PoliticianNameSimilarity.matchesSourceName(second.parsed(), first.parsed(),
                        sourceNames.getOrDefault(first.id(), List.of())))) score = 4;
                if (score == 0) continue;
                flagged.put(first.id(), first);
                flagged.put(second.id(), second);
                pairs.append("| ").append(cell(first.name())).append(" (").append(first.id()).append(") | ")
                        .append(cell(second.name())).append(" (").append(second.id()).append(") | ")
                        .append(switch (score) {
                            case 3 -> "Normalized name";
                            case 2 -> "Name formatting";
                            case 4 -> "Linked Congress name or alias";
                            default -> "Minor spelling variation";
                        }).append(" |\n");
                count++;
            }
        }
        var output = new StringBuilder("# Potential politician duplicates\n\n");
        output.append("Read-only database snapshot at ").append(snapshot).append(" Philippine time. Checked ")
                .append(profiles.size()).append(" profiles, including archived profiles. Found ").append(count)
                .append(" possible pairs across ").append(flagged.size()).append(" profiles. Review each pair before treating it as the same person.\n");
        if (flagged.isEmpty()) return output.toString();
        output.append("\n| Profile | Potential match | Name match |\n| --- | --- | --- |\n").append(pairs);
        Map<UUID, List<String>> relationships = relationships(connection, flagged);
        output.append("\n## Associated records\n\n");
        output.append("Counts include only tables present in the database. A table is listed for a profile when it has linked rows.\n\n");
        output.append("| Politician | Profile ID | Position and jurisdiction | Term | Status | Linked records |\n")
                .append("| --- | --- | --- | --- | --- | --- |\n");
        for (var profile : flagged.values()) {
            output.append("| ").append(cell(profile.name())).append(" | ").append(profile.id()).append(" | ")
                    .append(cell(profile.position())).append(" / ").append(cell(profile.jurisdiction())).append(" | ")
                    .append(cell(profile.term())).append(" | ").append(cell(profile.status())).append(" | ")
                    .append(String.join(", ", relationships.getOrDefault(profile.id(), List.of("None found")))).append(" |\n");
        }
        return output.toString();
    }

    private static Map<UUID, List<String>> relationships(Connection connection, Map<UUID, Profile> flagged)
            throws SQLException {
        // Include soft references such as curation audit events alongside foreign keys.
        var columns = new LinkedHashMap<String, String>();
        var metadata = connection.getMetaData();
        try (var keys = metadata.getExportedKeys(null, "public", "politicians")) {
            while (keys.next()) {
                columns.put(quote(keys.getString("FKTABLE_SCHEM")) + "." + quote(keys.getString("FKTABLE_NAME")),
                        keys.getString("FKCOLUMN_NAME"));
            }
        }
        try (var matches = metadata.getColumns(null, "public", "%", "politician_id")) {
            while (matches.next()) {
                String table = matches.getString("TABLE_NAME");
                if (!table.equals("politicians") && matches.getString("TYPE_NAME").equalsIgnoreCase("uuid")) {
                    columns.putIfAbsent(quote("public") + "." + quote(table), "politician_id");
                }
            }
        }
        var result = new LinkedHashMap<UUID, List<String>>();
        for (var entry : columns.entrySet()) {
            String column = quote(entry.getValue());
            String identifier = switch (entry.getKey().replace("\"", "")) {
                case "public.open_congress_entities" -> "id";
                case "public.profile_edit_submissions" -> "submission_id";
                case "public.timeline_entries" -> "timeline_id";
                default -> null;
            };
            String records = identifier == null ? "null" : "string_agg(" + quote(identifier)
                    + "::text, ', ' order by " + quote(identifier) + ")";
            count(connection, flagged, result, entry.getKey(),
                    "select " + column + ", count(*), " + records + " from " + entry.getKey()
                            + " where " + column + " = any (?) group by " + column);
        }
        if (columns.keySet().stream().anyMatch(table -> table.endsWith(".\"open_congress_entities\""))) {
            count(connection, flagged, result, "Open Congress memberships",
                    """
                    select p.politician_id, count(*), null from public.open_congress_entities p
                    join public.open_congress_relationships r on r.entity_id = p.id and r.revision = p.current_revision
                    where p.politician_id = any (?) and r.relationship = 'MEMBER_OF' group by p.politician_id
                    """);
            count(connection, flagged, result, "Open Congress bill authorships",
                    """
                    select p.politician_id, count(*), null from public.open_congress_entities p
                    join public.open_congress_relationships r on r.target_id = p.id
                    join public.open_congress_entities b on b.id = r.entity_id and b.current_revision = r.revision
                    where p.politician_id = any (?) and r.relationship = 'AUTHORED_BY' group by p.politician_id
                    """);
        }
        return result;
    }

    private static void count(Connection connection, Map<UUID, Profile> flagged, Map<UUID, List<String>> result,
                              String label, String sql) throws SQLException {
        var ids = connection.createArrayOf("uuid", flagged.keySet().toArray());
        try (var statement = connection.prepareStatement(sql)) {
            statement.setArray(1, ids);
            try (var rows = statement.executeQuery()) {
                while (rows.next()) {
                    var id = rows.getObject(1, UUID.class);
                    String records = rows.getString(3);
                    result.computeIfAbsent(id, key -> new ArrayList<>()).add(label.replace("\"", "")
                            + " (" + rows.getLong(2) + ")" + (records == null ? "" : " — " + records));
                }
            }
        } finally {
            ids.free();
        }
    }

    private static String quote(String value) { return "\"" + value.replace("\"", "\"\"") + "\""; }

    private static String cell(String value) {
        return value == null || value.isBlank() ? "—" : value.replace("|", "\\|").replaceAll("\\R", " ");
    }
}
