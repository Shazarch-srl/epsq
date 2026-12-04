import { analyseShell, type Polygon } from "@gromatica/geometry";
import type { Finding, Rule } from "../rule.ts";

export interface ShellSubject {
  readonly objectid: string;
  /** The solid's objectid, when it has one. */
  readonly solidId?: string;
  readonly polygons: readonly (Polygon & { readonly id?: string })[];
}

/**
 * A solid's shell encloses a volume: at least 4 polygons (val3dity 301 TOO_FEW_POLYGONS),
 * watertight (302 SHELL_NOT_CLOSED), every edge shared by exactly 2 polygons
 * (303 NON_MANIFOLD_CASE), in one piece (305 MULTIPLE_CONNECTED_COMPONENTS), polygons
 * oriented alike (307 POLYGON_WRONG_ORIENTATION) and outward (405 WRONG_ORIENTATION_SHELL).
 * Self-intersection (306) is not checked yet. Codes: https://val3dity.readthedocs.io/develop/errors/
 */
export const invalidShell: Rule<ShellSubject, { readonly snapToleranceMeters: number }> = {
  id: "geometry.invalid-shell",
  version: 1,
  category: "geometry",
  severity: "error",
  title: "Solid does not enclose a volume",
  defaults: { snapToleranceMeters: 0.001 },
  check(subject, { snapToleranceMeters }) {
    const findings: Finding[] = [];
    const solid = subject.solidId === undefined ? "The solid" : `Solid ${subject.solidId}`;
    const report = (val3dityCode: number, message: string, extra = {}) =>
      findings.push({
        ruleId: this.id,
        ruleVersion: this.version,
        severity: this.severity,
        objectid: subject.objectid,
        message,
        details: {
          val3dityCode,
          ...(subject.solidId === undefined ? {} : { solidId: subject.solidId }),
          ...extra,
        },
      });
    if (subject.polygons.length < 4) {
      report(
        301,
        `${solid} has ${subject.polygons.length} faces; at least 4 are needed to enclose a volume.`,
      );
      return findings;
    }
    const shell = analyseShell(subject.polygons, snapToleranceMeters);
    if (shell.holeEdges > 0) {
      report(
        302,
        `${solid} has gaps: ${shell.holeEdges} edges belong to one face only. Add or adjust faces so it is closed.`,
        {
          edges: shell.holeEdges,
        },
      );
    }
    if (shell.nonManifoldEdges > 0) {
      report(
        303,
        `${solid} has ${shell.nonManifoldEdges} edges shared by more than two faces. Each edge must join exactly two faces.`,
        {
          edges: shell.nonManifoldEdges,
        },
      );
    }
    if (shell.components > 1) {
      report(
        305,
        `${solid} falls apart into ${shell.components} separate pieces. Model each piece as its own solid.`,
        {
          components: shell.components,
        },
      );
    }
    if (shell.flipped.length > 0) {
      const ids = shell.flipped.map((i) => subject.polygons[i]?.id ?? `#${i + 1}`);
      report(
        307,
        `In ${solid.replace(/^The/, "the")}, faces ${ids.join(", ")} point the other way from the rest. Flip them.`,
        {
          polygonIndexes: shell.flipped,
        },
      );
    } else if (shell.holeEdges === 0 && shell.nonManifoldEdges === 0 && shell.volume < 0) {
      report(405, `${solid} is inside out: all its faces point inward. Flip them.`, {
        volume: shell.volume,
      });
    }
    return findings;
  },
};
