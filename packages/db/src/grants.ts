/**
 * The grants EPSq's roles need on a 3DCityDB with the ledger, as the deployment guide lists them
 * for administrators (docs/architecture/deployment.md): change both together.
 */
import { sqlIdentifier as ident, type Queryable } from "./queryable.ts";

/** Grants `role` what browsing, search and history read: the model and the ledger. */
export async function grantReading(db: Queryable, role: string): Promise<void> {
  const r = ident(role);
  await db.query(`grant usage on schema citydb, epsq to ${r}`);
  await db.query(`grant select on all tables in schema citydb, epsq to ${r}`);
}

/**
 * Grants `role` what committing change sets needs besides reading: adding rows and terminating
 * old versions (ADR-0003); it never deletes or changes anything else in citydb.
 */
export async function grantEditing(db: Queryable, role: string): Promise<void> {
  const r = ident(role);
  await grantReading(db, role);
  await db.query(
    `grant insert on citydb.feature, citydb.property, citydb.geometry_data, citydb.appearance,
       citydb.appear_to_surface_data, citydb.surface_data_mapping, citydb.surface_data,
       citydb.tex_image to ${r}`,
  );
  await db.query(`grant update (termination_date) on citydb.feature to ${r}`);
  await db.query(`grant usage on all sequences in schema citydb to ${r}`);
  await db.query(`grant insert on all tables in schema epsq to ${r}`);
  await db.query(
    `grant update on epsq.change_set, epsq.finding, epsq.terrain, epsq.map_layer,
       epsq.facade_image to ${r}`,
  );
}
