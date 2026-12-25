// Notes uploaded from a file, in the page (host/src/memory/store.ts has a host's): many made at once, those that wait
// confirmed at once, and an upload undone as one.
import { fingerprintOf, IMPORT_MAX, lineKey, markedIn, type Note, OWN_WORD, PRIVATE_GLOBAL, type R, SCOPE_RE, wordsOf } from "../../../host/src/memory/read";
import { currentOf, dataOf, type Kept, type NoteData, type Said } from "../../../host/src/global/records";
import { hasCredential } from "../../../host/src/secrets";
import { type Copy, hashOf } from "./copy";
import { newId, NOTES_MAX, SECRET } from "./notes";

type Uploaded = { id: string; at: number; action: "import"; by: "person"; summary: string; changes: { id: string; before: null; after: Note }[]; undone?: number };
export function openUpload(copy: Copy, notes: { all: () => Map<string, Note>; noteAt: (id: unknown, version: unknown) => Note; authorOf: (l: Kept[]) => Said | undefined }, now: () => number) {
  const { all, noteAt, authorOf } = notes, no = (why: string) => ({ ok: false as const, why });
  /** Notes from a file, as a host's memory.import has them (host/src/memory/store.ts): nobody's word yet, but for those the
   *  file marks as the person's when they say, as they upload it, that its marks hold (`confirmed`: signed here, by that
   *  press); and undone (put away) as one. entry: an earlier part of the same upload had that one. */
  const importNotes = (list: unknown[], opts: { confirmed?: boolean; entry?: string } = {}) => copy.turn(async () => {
    const refused: { at: number; why: string }[] = [], there = new Map<string, Note[]>(), making = new Map<string, { at: number; own: boolean; make: Parameters<Copy["makeAll"]>[0][number] }>(), confirm = new Map<string, Note>();
    const put = (n: Note) => { const k = lineKey(n), l = there.get(k); if (l) l.push(n); else there.set(k, [n]); };
    let held = 0;
    for (const n of all().values()) if (!n.archived && !n.superseded_by) { put(n); held++; }
    const go = /^import-(\d{13})$/.exec(opts.entry ?? ""), before = go ? Number(go[1]) : 0, t = before && [...all().values()].some((n) => n.imported && n.created === before) ? before : now();
    let same = 0;
    const file: Said = { host: copy.me, name: "the browser page" };
    for (const [at, x] of list.entries()) {
      const bad = (why: string) => { refused.push({ at, why }); };
      if (at >= IMPORT_MAX) { bad(`at most ${IMPORT_MAX} notes at a time`); continue; }
      if (!x || typeof x !== "object" || Array.isArray(x)) { bad("not a note"); continue; }
      const i = x as Record<string, unknown>, w = wordsOf(i);
      if (!w.ok) { bad((w as { why: string }).why); continue; }
      if (i.scope !== undefined && !(typeof i.scope === "string" && SCOPE_RE.test(i.scope))) { bad("scope is global, host or group:<tag>"); continue; }
      if (i.private !== undefined && i.private !== false) { bad(i.private === true ? PRIVATE_GLOBAL : "private is true or false"); continue; }
      const { kind, description, body, triggers, name } = w, own = opts.confirmed === true && markedIn(i);
      if (kind === "handoff") { bad("a handoff is between two agents: it isn't imported"); continue; }
      if (hasCredential(JSON.stringify([description, body, name, triggers]))) { bad(SECRET); continue; }
      const l = there.get(lineKey({ kind, scope: "global", description })) ?? [], twin = l.find((n) => n.description === description && n.body === body);
      if (twin) { same++; const m = making.get(twin.id); if (own && !m && waitsFor(twin)) confirm.set(twin.id, twin); continue; }
      if (l.length) { bad(`there's a note with the same line and other words, ${l[0].id}`); continue; }
      if (held + making.size >= NOTES_MAX) { bad(`memory holds ${held + making.size} notes, its limit`); continue; }
      const id = newId(t), data: NoteData = { kind, description, body, created: t, imported: true, ...(triggers.length ? { triggers } : {}), ...(name ? { name } : {}), ...(!own ? {} : { author: file, ...(kind === "brief" ? { approved: hashOf(fingerprintOf({ description, body })) } : { confirmed: true }) }) };
      making.set(id, { at, own, make: { kind: "note", of: id, data, by: own ? "person" : {} } });
      put({ id, kind, scope: "global", description, body } as Note);
    }
    const made: string[] = [], list1 = [...making], got = await copy.makeAll([...list1.map(([, m]) => m.make), ...[...confirm.values()].map(vouched)]);
    let confirmed = 0;
    got.forEach((r, i) => { const m = list1[i]; if ("why" in r) { if (m) refused.push({ at: m[1].at, why: `it couldn't be kept: ${r.why}` }); } else { if (m) made.push(m[0]); if (!m || m[1].own) confirmed++; } });
    refused.sort((a, b) => a.at - b.at);
    return { made, same, confirmed, refused, ...(made.length || t === before ? { entry: `import-${t}` } : {}) };
  });

  /** Whether a note is one the person can confirm (a brief: approve), and hasn't. */
  const waitsFor = (n: Note) => !n.archived && !n.superseded_by && (n.kind === "brief" ? n.approved?.fingerprint !== hashOf(fingerprintOf(n)) : (OWN_WORD(n.kind) && n.provenance !== "confirmed") || !!n.claims);
  const vouched = (n: Note) => ({ kind: "note" as const, of: n.id, data: dataOf(n.kind === "brief" ? { ...n, approved: { fingerprint: hashOf(fingerprintOf(n)), at: now() } } : { ...n, provenance: "confirmed" }, true, authorOf(copy.of(n.id))), by: "person" as const });
  /** Whether a note was uploaded in this browser: what a record from elsewhere says of itself doesn't make it so. */
  const uploadedHere = (id: string) => { const c = currentOf(copy.of(id)); return !!c && !c.from && c.rec.data.imported === true; };
  /** Many at once are the person's word, each as they were shown it. */
  const confirmAll = (list: { id?: unknown; version?: unknown }[]) => copy.turn(async () => {
    const refused: { at: number; why: string }[] = [], ok = new Map<string, { at: number; n: Note }>();
    list.forEach((x, at) => { try { if (at >= IMPORT_MAX) throw new Error(`at most ${IMPORT_MAX} notes at a time`); if (!x || x.version === undefined) throw new Error("version: the note as you were shown it"); const n = noteAt(x.id, x.version); if (!waitsFor(n)) throw new Error("nothing changed"); ok.set(n.id, { at, n }); } catch (e) { refused.push({ at, why: (e as Error).message }); } });
    const l = [...ok], got = await copy.makeAll(l.map(([, x]) => vouched(x.n))), confirmed: string[] = [];
    got.forEach((r, i) => { if ("why" in r) refused.push({ at: l[i][1].at, why: `it couldn't be kept: ${r.why}` }); else confirmed.push(l[i][0]); });
    return { confirmed, refused };
  });

  /** The uploads there were, each as one change. */
  function uploads(): Uploaded[] {
    const out: Uploaded[] = [], files = new Map<number, Note[]>();
    for (const n of all().values()) if (n.imported) files.set(n.created, [...(files.get(n.created) ?? []), n]);
    for (const [t, l] of files) out.push({ id: `import-${t}`, at: t, action: "import", by: "person", summary: `imported ${l.length} ${l.length === 1 ? "note" : "notes"} from a file`, changes: l.map((n) => ({ id: n.id, before: null, after: n })), ...(l.every((n) => n.archived) ? { undone: Math.max(...l.map((n) => n.updated)) } : {}) });
    return out;
  }
  /** All that an upload made, put away. */
  async function undo(made: Note[], entry: string): Promise<R<{ entry: { id: string } }>> {
    // (as it came: its one version, or none the person made since)
    const l = made.filter((n) => !n.archived && (copy.of(n.id).length === 1 || !currentOf(copy.of(n.id))!.person));
    if (!l.length) return no("every note of it was changed or put away since");
    const r = await copy.makeAll(l.map((n) => { const own = currentOf(copy.of(n.id))!.person; return { kind: "note", of: n.id, data: dataOf({ ...n, archived: true }, own, own ? authorOf(copy.of(n.id)) : undefined), by: own ? "person" : {} }; }));
    const bad = r.find((x) => "why" in x) as { why: string } | undefined;
    if (bad) return no(`it couldn't be kept: ${bad.why}`);
    return { ok: true, entry: { id: entry } };
  }
  return { importNotes, confirmAll, uploadedHere, uploads, undo };
}
