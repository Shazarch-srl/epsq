import type { DictionaryEntry } from "@epsq/schema";
import type { Queryable } from "./queryable.ts";

/** A code list to register in 3DCityDB's codelist module, under the URL that names it. */
export interface CodelistInput {
  readonly url: string;
  /** The codelist type, as 3DCityDB names it (e.g. `bldg:BuildingFunctionValue`). */
  readonly type: string;
  readonly entries: readonly DictionaryEntry[];
}

/**
 * Registers a code list in citydb.codelist and citydb.codelist_entry, as the 3DCityDB codelist
 * module does (https://docs.3dcitydb.org/1.2/3dcitydb/codelist-module/). These are data rows of
 * the module, not a change to the schema. A list already registered with that URL and type is
 * left as it is: returns false then, true when it was registered now.
 */
export async function registerCodelist(db: Queryable, list: CodelistInput): Promise<boolean> {
  const { rows } = await db.query<{ registered: boolean }>(
    `with existing as (
       select id from citydb.codelist where url = $1 and codelist_type = $2
     ), list as (
       -- The lists 3DCityDB installs have explicit ids its sequence has not passed.
       insert into citydb.codelist (id, codelist_type, url, mime_type)
       select greatest(nextval('citydb.codelist_seq'), (select max(id) + 1 from citydb.codelist)),
              $2, $1, 'application/xml'
        where not exists (select from existing)
       returning id
     ), entries as (
       insert into citydb.codelist_entry (codelist_id, code, definition)
       select list.id, e.code, e.definition
         from list, unnest($3::text[], $4::text[]) as e(code, definition)
     )
     select exists (select from list) as registered`,
    [
      list.url,
      list.type,
      list.entries.map((e) => e.code),
      list.entries.map((e) => e.definition ?? null),
    ],
  );
  return rows[0]?.registered === true;
}
