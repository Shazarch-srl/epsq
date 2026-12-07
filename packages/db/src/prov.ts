/** Committed change sets as `@epsq/core` maps them to W3C PROV (docs/architecture/data-reliability.md). */
import type { ProvAgent, ProvChangeSet } from "@epsq/core";
import type { Queryable } from "./queryable.ts";

interface AgentRow {
  id: string;
  kind: ProvAgent["kind"];
  name: string;
  model_provider: string | null;
  model_id: string | null;
}

const agent = (a: AgentRow): ProvAgent => ({
  id: a.id,
  kind: a.kind,
  name: a.name,
  ...(a.model_provider === null || a.model_id === null
    ? {}
    : { model: { provider: a.model_provider, id: a.model_id } }),
});

/** An agent row of table alias `t` as JSON. */
const agentJson = (t: string) => `json_build_object('id', ${t}.id, 'kind', ${t}.kind,
  'name', ${t}.name, 'model_provider', ${t}.model_provider, 'model_id', ${t}.model_id)`;

/** One committed change set, or every committed change set that changed a feature. */
export async function provChangeSets(
  db: Queryable,
  query: { readonly changeSetId: string } | { readonly objectid: string },
): Promise<ProvChangeSet[]> {
  const { rows } = await db.query<{
    id: string;
    intent: string;
    created_at: Date;
    committed_at: Date;
    author: AgentRow;
    committer: AgentRow;
    contributors: { agent: AgentRow; on_behalf_of: AgentRow | null }[];
    sources: {
      id: string;
      kind: string;
      title: string;
      uri: string | null;
      checksum: string | null;
      captured_at: string | null;
    }[];
    changes: {
      objectid: string;
      previous: number | null;
      next: number | null;
      derived_from: string[] | null;
    }[];
  }>(
    `select c.id::text, c.intent, c.created_at, c.committed_at,
            (select ${agentJson("a")} from groma.agent a where a.id = c.author_id) as author,
            (select ${agentJson("a")} from groma.agent a where a.id = c.committed_by) as committer,
            (select coalesce(json_agg(json_build_object('agent', ${agentJson("a")}, 'on_behalf_of',
                      (select ${agentJson("p")} from groma.agent p
                        where p.kind = 'person' and p.name = o.requested_by))), '[]')
               from (select distinct agent_id, params->>'requestedBy' as requested_by
                       from groma.operation where change_set_id = c.id) o
               join groma.agent a on a.id = o.agent_id) as contributors,
            (select coalesce(json_agg(json_build_object('id', s.id, 'kind', s.kind, 'title', s.title,
                      'uri', s.uri, 'checksum', s.checksum, 'captured_at', s.captured_at) order by s.title), '[]')
               from groma.change_set_source cs join groma.source s on s.id = cs.source_id
              where cs.change_set_id = c.id) as sources,
            (select coalesce(json_agg(json_build_object('objectid', fc.objectid,
                      'previous', fc.previous_feature_id, 'next', fc.new_feature_id,
                      'derived_from', (select json_agg(l.derived_from order by l.derived_from)
                         from groma.feature_lineage l
                        where l.change_set_id = c.id and l.objectid = fc.objectid))
                      order by fc.objectid), '[]')
               from groma.feature_change fc where fc.change_set_id = c.id) as changes
       from groma.change_set c
      where c.status = 'committed'
        and ${"changeSetId" in query ? "c.id = $1::uuid" : "c.id in (select change_set_id from groma.feature_change where objectid = $1)"}
      order by c.committed_at`,
    ["changeSetId" in query ? query.changeSetId : query.objectid],
  );
  return rows.map((r) => ({
    id: r.id,
    intent: r.intent,
    createdAt: r.created_at.toISOString(),
    committedAt: r.committed_at.toISOString(),
    author: agent(r.author),
    committer: agent(r.committer),
    contributors: r.contributors.map((c) => ({
      agent: agent(c.agent),
      ...(c.on_behalf_of === null ? {} : { onBehalfOf: agent(c.on_behalf_of) }),
    })),
    sources: r.sources.map((s) => ({
      id: s.id,
      kind: s.kind,
      title: s.title,
      ...(s.uri === null ? {} : { uri: s.uri }),
      ...(s.checksum === null ? {} : { checksum: s.checksum }),
      ...(s.captured_at === null ? {} : { capturedAt: s.captured_at }),
    })),
    changes: r.changes.map((c) => ({
      objectid: c.objectid,
      ...(c.previous === null ? {} : { previous: Number(c.previous) }),
      ...(c.next === null ? {} : { next: Number(c.next) }),
      ...(c.derived_from === null ? {} : { derivedFrom: c.derived_from }),
    })),
  }));
}
