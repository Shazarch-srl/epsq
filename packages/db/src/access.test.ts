import { describe, expect, it } from "vitest";
import { type AccessProbe, decideAccess } from "./access.ts";

const writable: AccessProbe = {
  role: "editor",
  readOnly: false,
  crs: { srid: 25833, geographic: false },
  ledgerExists: true,
  ledgerReadable: true,
  missing: [],
};

describe("decideAccess", () => {
  it("lets a role with every privilege edit", () => {
    expect(decideAccess(writable)).toEqual({ role: "editor", ledger: true, edit: true });
  });

  it("is read-only in a read-only session, even with every privilege", () => {
    expect(decideAccess({ ...writable, readOnly: true })).toMatchObject({
      ledger: true,
      edit: false,
      reason: "the database accepts only read-only transactions",
    });
  });

  it("is read-only in a geographic CRS, where shapes cannot be measured in metres", () => {
    expect(decideAccess({ ...writable, crs: { srid: 6697, geographic: true } })).toMatchObject({
      ledger: true,
      edit: false,
      reason:
        "the database CRS, EPSG:6697, is geographic: EPSq measures shapes in metres, so it needs a projected CRS",
    });
  });

  it("is read-only without the ledger, which then cannot be read either", () => {
    const access = decideAccess({ ...writable, ledgerExists: false, ledgerReadable: false });
    expect(access).toMatchObject({ ledger: false, edit: false });
    expect(access.reason).toMatch(/no EPSq ledger/);
  });

  it("names the first object the role may not write and counts the others once each", () => {
    const one = decideAccess({
      ...writable,
      role: "reader",
      missing: ["citydb.feature INSERT", "citydb.feature UPDATE"],
    });
    expect(one).toMatchObject({ ledger: true, edit: false });
    expect(one.reason).toBe("the database role reader may not write citydb.feature");
    const many = decideAccess({
      ...writable,
      missing: ["a INSERT", "b INSERT", "c INSERT", "d INSERT"],
    });
    expect(many.reason).toBe("the database role editor may not write a and 3 other objects");
  });

  it("reads the ledger only when the role may", () => {
    expect(
      decideAccess({ ...writable, ledgerReadable: false, missing: ["epsq.agent INSERT"] }),
    ).toMatchObject({ ledger: false, edit: false });
  });
});
