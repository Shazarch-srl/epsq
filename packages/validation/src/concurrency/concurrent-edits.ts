/**
 * Concurrent work on the same features (docs/architecture/validation.md, "Concurrent
 * drafts"; ADR-0010). A commit replays its operations on the features' current versions, so
 * the later of two overlapping commits wins property by property. These rules tell the people
 * involved before they commit, while they can still talk to each other.
 */
import type { Rule } from "../rule.ts";

/** Another change set that is open (draft or validated) and what it touches. */
export interface OpenDraft {
  readonly id: string;
  readonly intent: string;
  readonly author: string;
  /** Objectids it edits or creates. */
  readonly objectids: ReadonlySet<string>;
}

export interface OverlapSubject {
  /** Objectids this change set edits or creates. */
  readonly objectids: ReadonlySet<string>;
  readonly others: readonly OpenDraft[];
}

/** Another open change set edits a feature this one edits. */
export const overlappingDraft: Rule<OverlapSubject, Record<string, never>> = {
  id: "concurrency.overlapping-draft",
  version: 1,
  category: "concurrency",
  severity: "warning",
  title: "Another open change set edits the same feature",
  defaults: {},
  check({ objectids, others }) {
    return [...objectids].flatMap((objectid) =>
      others
        .filter((o) => o.objectids.has(objectid))
        .map((o) => ({
          ruleId: this.id,
          ruleVersion: this.version,
          severity: this.severity,
          objectid,
          message: `${o.author} is also changing ${objectid} in “${o.intent}”, not committed yet. Whoever commits second sets the values both change: agree with ${o.author} who goes first.`,
          details: { changeSetId: o.id },
        })),
    );
  },
};

export interface StaleSubject {
  /** When this change set was opened (ISO 8601). */
  readonly openedAt: string;
  /** Per edited feature, when its current version was committed (ISO 8601). */
  readonly currentSince: ReadonlyMap<string, string>;
}

/** A feature this change set edits got a new version after the change set was opened. */
export const changedSinceOpened: Rule<StaleSubject, Record<string, never>> = {
  id: "concurrency.changed-since-opened",
  version: 1,
  category: "concurrency",
  severity: "warning",
  title: "Feature changed since this change set was opened",
  defaults: {},
  check({ openedAt, currentSince }) {
    const opened = Date.parse(openedAt);
    return [...currentSince]
      .filter(([, since]) => Date.parse(since) > opened)
      .map(([objectid, since]) => ({
        ruleId: this.id,
        ruleVersion: this.version,
        severity: this.severity,
        objectid,
        message: `${objectid} was changed by another commit after this change set was opened. Check its history: your values replace theirs where both set a property.`,
        details: { currentSince: since },
      }));
  },
};
