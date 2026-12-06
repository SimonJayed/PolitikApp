package com.politikapp.backend.politician.service;

import java.sql.Connection;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Names and documented aliases from the current revisions of linked Congress people. */
public final class PoliticianSourceNames {
    private PoliticianSourceNames() {}

    public static Map<UUID, List<PoliticianNameSimilarity.Name>> read(Connection connection) throws SQLException {
        if (!"PostgreSQL".equals(connection.getMetaData().getDatabaseProductName())) return Map.of();
        try (var statement = connection.createStatement();
             var rows = statement.executeQuery("""
                     select to_regclass('public.open_congress_entities') is not null
                        and to_regclass('public.open_congress_revisions') is not null
                     """)) {
            if (!rows.next() || !rows.getBoolean(1)) return Map.of();
        }

        var names = new HashMap<UUID, List<PoliticianNameSimilarity.Name>>();
        try (var statement = connection.createStatement();
             var rows = statement.executeQuery("""
                     select e.politician_id, concat_ws(' ', n.given, r.payload->>'last_name', r.payload->>'name_suffix')
                     from public.open_congress_entities e
                     join public.open_congress_revisions r on (r.entity_id, r.revision) = (e.id, e.current_revision)
                     cross join lateral (
                         select r.payload->>'first_name' as given
                         union
                         select jsonb_array_elements_text(case when jsonb_typeof(r.payload->'aliases') = 'array'
                             then r.payload->'aliases' else '[]'::jsonb end)
                     ) n
                     where e.kind = 'PERSON' and e.politician_id is not null
                           and length(btrim(n.given)) > 1 and length(btrim(r.payload->>'last_name')) > 1
                     """)) {
            while (rows.next()) {
                names.computeIfAbsent(rows.getObject(1, UUID.class), key -> new ArrayList<>())
                        .add(PoliticianNameSimilarity.parse(rows.getString(2)));
            }
        }
        return names;
    }
}
