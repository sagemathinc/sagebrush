// sb-store's write rules for a token, by mode and by the key's path relative to the token's prefix
// (`vols/<volume>/`). Pure: the handler asks, then does exactly what was allowed.
//
// What sb-cloud writes under vols/<volume>/ (sagebrush-agent cloud/, Dec 23 2026):
//   repo/**            the rustic repository: content-addressed and written once (If-None-Match: *; a 412 is "already
//                      there"). Deleted only by prune: repo/data/, repo/index/, repo/snapshots/.
//   HEAD               the volume's current snapshot: created (If-None-Match: *) or moved by compare-and-swap (If-Match).
//   TRASH              rm/restore's list: as HEAD.
//   LAST_EDIT          which version the last rm, restore, merge or repair-head moved HEAD to: as HEAD.
//   init.lock          init's marker: created (If-None-Match: *), taken over with If-Match.
//   bases/<client>.json  each folder's base record: a plain overwrite on every push and pull.
//   forgotten.json     forget's list: CAS as HEAD. The hub's (prune token) only: a VM must not forget history.
//   prune.lock         prune's lease: create, renew by If-Match, DELETE on release. Prune token only.
// Anything else under the prefix: create-only. A PUT with no condition is treated as create-only (If-None-Match: *),
// so an older client that sends no header still can't replace anything.

import type { Mode } from "./auth.ts";

export const CAS_KEYS_RW = ["HEAD", "TRASH", "LAST_EDIT", "init.lock"];
export const CAS_KEYS_PRUNE = [...CAS_KEYS_RW, "forgotten.json", "prune.lock"];
const PRUNE_ONLY = ["forgotten.json", "prune.lock"];
const BASES = /^bases\/[^/]+\.json$/;
const PRUNE_DELETABLE = [/^repo\/(data|index|snapshots)\/./, /^prune\.lock$/];

export type WriteDecision = { ok: true; as: "create" | "cas" | "overwrite" } | { ok: false; why: string };

// A legacy prefix (CoCalc's lock/vols/<id>/, the earlier "locked" layout's repository): read by
// restore and measurement, never written. Prune deletes there only as under vols/ (repo/{data,index,snapshots}/, prune.lock).
// "cleanup" (the hub's, SBAdmin-minted, for a volume being deleted): deletes ANY key under its prefixes, both of them, and
// writes nothing.
export const isLegacyPrefix = (prefix: string) => prefix.startsWith("lock/");

export function decideWrite(mode: Mode, rel: string, cond: { ifMatch?: string; ifNoneMatch?: boolean }, legacy = false): WriteDecision {
  if (legacy) return { ok: false, why: "a legacy prefix (lock/vols/) is read-only" };
  if (mode === "cleanup") return { ok: false, why: "a cleanup token only deletes" };
  if (mode === "ro") return { ok: false, why: "a read-only token can't write" };
  if (!rel || rel.endsWith("/")) return { ok: false, why: "not an object key" };
  if (cond.ifMatch && cond.ifNoneMatch) return { ok: false, why: "If-Match and If-None-Match together" };
  if (mode !== "prune" && PRUNE_ONLY.includes(rel)) return { ok: false, why: `${rel} is written only by prune` };
  const casKeys = mode === "prune" ? CAS_KEYS_PRUNE : CAS_KEYS_RW;
  if (cond.ifMatch) {
    if (casKeys.includes(rel) || BASES.test(rel)) return { ok: true, as: "cas" };
    return { ok: false, why: `${rel} is write-once: only ${casKeys.join(", ")} and bases/*.json may be replaced` };
  }
  if (!cond.ifNoneMatch && BASES.test(rel)) return { ok: true, as: "overwrite" };
  return { ok: true, as: "create" };
}

export type DeleteDecision = { ok: true } | { ok: false; why: string };

export function decideDelete(mode: Mode, rel: string, legacy = false): DeleteDecision {
  if (mode === "cleanup") return rel ? { ok: true } : { ok: false, why: "not an object key" };
  if (mode !== "prune") return { ok: false, why: "only a prune or cleanup token may delete" };
  if (PRUNE_DELETABLE.some((r) => r.test(rel))) return { ok: true };
  return { ok: false, why: `prune deletes only repo/data/, repo/index/, repo/snapshots/ and prune.lock, not ${rel}` };
}

/** A key the store accepts at all: no empty, "." or ".." segment, no control characters, at most 1024 bytes. */
export function validKey(key: string): boolean {
  if (!key || new TextEncoder().encode(key).length > 1024 || /[\x00-\x1f\x7f]/.test(key)) return false;
  const segs = key.split("/");
  // (a trailing "/" is an empty last segment: no directory markers)
  return segs.every((s) => s !== "" && s !== "." && s !== "..");
}
