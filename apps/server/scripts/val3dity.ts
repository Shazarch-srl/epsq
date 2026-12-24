/**
 * Compares EPSq's geometry rules with val3dity (cases/val3dity/README.md).
 * `node apps/server/scripts/val3dity.ts export <folder>` writes polygons.json and solids.json from
 * the database the PG* variables name, which it only reads.
 * `node apps/server/scripts/val3dity.ts compare <file> <report>` prints how the two agree, and
 * writes what each says where they differ beside the report.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { readGeometryTree } from "@epsq/db";
import type { GeometryTree } from "@epsq/geometry";
import pg from "pg";
import { compare, type Tu3dFile, tally, toTu3d, type Val3dityReport } from "../src/val3dity.ts";

const [command, first, second] = process.argv.slice(2);
if (command === "export" && first !== undefined) await write(first);
else if (command === "compare" && first !== undefined && second !== undefined) {
  await print(first, second);
} else {
  console.error("Usage: val3dity.ts export <folder> | compare <file> <report>");
  process.exitCode = 1;
}

async function write(folder: string) {
  const db = new pg.Client();
  await db.connect();
  await db.query("begin read only");
  // The features no other contains: each brings those it holds.
  const { rows } = await db.query<{ objectid: string }>(
    `select f.objectid from citydb.feature f
      where f.termination_date is null and not exists (
        select from citydb.property p join citydb.feature c on c.id = p.feature_id
         where p.val_feature_id = f.id and p.val_relation_type = 1 and c.termination_date is null)
      order by f.objectid`,
  );
  const trees: GeometryTree[] = [];
  for (const { objectid } of rows) {
    const tree = await readGeometryTree(db, objectid);
    if (tree !== undefined) trees.push(tree);
  }
  await db.end();
  await mkdir(folder, { recursive: true });
  for (const [name, file] of Object.entries(toTu3d(trees))) {
    await writeFile(join(folder, `${name}.json`), JSON.stringify(file));
    console.log(`${name}.json: ${file.features.length} ${name} of ${trees.length} features`);
  }
}

async function print(file: string, report: string) {
  const answers = JSON.parse(await readFile(report, "utf8")) as Val3dityReport;
  const compared = compare(JSON.parse(await readFile(file, "utf8")) as Tu3dFile, answers);
  console.log(`val3dity ${answers.val3dity_version}, ${JSON.stringify(answers.parameters)}`);
  console.table(tally(compared));
  const same = (c: (typeof compared)[number]) =>
    c.epsq.size === c.val3dity.size && [...c.epsq.keys()].every((code) => c.val3dity.has(code));
  const differing = compared.filter((c) => !same(c));
  console.log(`${compared.length} compared, ${differing.length} judged differently`);
  await writeFile(
    `${report}.differences.json`,
    JSON.stringify(
      differing.map((c) => ({ ...c, epsq: [...c.epsq], val3dity: [...c.val3dity] })),
      null,
      1,
    ),
  );
}
