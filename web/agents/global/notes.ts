// Memory in the page (host/docs/global.md): the notes for every agent on every host, as the page's copy of the records has
// them (copy.ts), with a host's own rules for who may write what (host/src/memory/store.ts, read.ts). For the person: the
// memory window's verbs, answered here as a host answers them. For the agents in this page: tools.ts.
//   - The person's word is signed here, by what they press in the page; an agent's never is.
//   - Undo needs no log of its own: the versions of a note are all here, and one is put back as a new version.
import { fingerprintOf, IMPORT_MAX, lineKey, markedIn, type Note, NOTE_MAX, oneLine, openReader, OWN_WORD, PRIVATE_GLOBAL, type R, SCOPE_RE, triggersOf, wordsOf } from "../../../host/src/memory/read";
import { agentOf, currentOf, dataOf, isSigned, type Kept, type NoteData, notesOf, type Said } from "../../../host/src/global/records";
import { hasCredential } from "../../../host/src/secrets";
import { type Copy, hashOf } from "./copy";

/** (current ones: how many versions there are in all is the copy's limit) */
export const NOTES_MAX = 6000, AGENT_HOUR = 120;
export type By = "person" | { conversation: string };
type Entry = { id: string; at: number; action: string; summary: string; changes: { id: string; before: Note | null; after: Note | null }[]; by: "person"; undoes?: string; undone?: number };
const SECRET = "it contains what looks like a credential (a key or token); notes never hold secrets";
const newId = (t: number) => `${t.toString(36)}-${Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => b.toString(16).padStart(2, "0")).join("")}`;

export function openNotes(copy: Copy, now: () => number = Date.now) {
  let seen = -1, notes = new Map<string, Note>();
  const all = () => { if (seen !== copy.rev) { notes = notesOf(copy.all()); seen = copy.rev; } return notes; };
  const reader = openReader({ all: () => [...all().values()], now, fingerprint: (n) => hashOf(fingerprintOf(n)) });
  const wrote = new Map<string, number[]>();
  const no = (why: string) => ({ ok: false as const, why });
  /** The agent a note is by; nobody when it's the person's, or said to be. */
  const authorOf = (l: Kept[]): Said | undefined => { const a = agentOf(l); return a?.says ? undefined : a; };
  /** The person's next version of a note, signed. */
  const sign = (n: Note) => copy.make("note", n.id, dataOf(n, true, authorOf(copy.of(n.id))), "person");
  const tried = async (run: () => Promise<Kept>): Promise<R<{ note: Note }>> => { try { const k = await run(); return { ok: true, note: all().get(k.rec.of)! }; } catch (e) { return no(`it couldn't be kept: ${(e as Error).message}`); } };

  const write = (input: Record<string, unknown>, by: By): Promise<R<{ note: Note; warn?: string }>> => copy.turn(async () => {
    const w = wordsOf(input), person = by === "person";
    if (!w.ok) return w;
    const { kind, description, body, triggers } = w;
    if (input.scope !== undefined && input.scope !== "global") return no("from the browser page a note is for every agent on every host (scope global): the page has no host of its own");
    if (kind === "handoff") return no("a handoff is between two agents on one host: use board_post, or a note");
    for (const k of ["checks", "pr", "private", "to"]) if (input[k] !== undefined) return no(`${k} is for a note on a host: the page can't look things up there`);
    if (hasCredential(JSON.stringify([description, body, w.name, triggers]))) return no(SECRET);
    const m = all(), cur = [...m.values()].filter((n) => !n.archived && !reader.replaced(n));
    const replaces = typeof input.replaces === "string" && input.replaces ? input.replaces : kind === "brief" ? cur.find((n) => n.kind === "brief" && n.name === w.name)?.id : undefined, old = replaces ? m.get(replaces) : undefined;
    if (replaces && !old) return no(`no note ${replaces.slice(0, 40)} to replace`);
    if (old && old.kind !== kind) return no(`a new version keeps its note's kind (${old.kind})`);
    const dup = cur.find((n) => n.kind === kind && n.id !== replaces && n.description.toLowerCase() === description.toLowerCase());
    if (dup) return no(`that's already kept as ${dup.id}; to change it, write it again with replaces: "${dup.id}"`);
    if (cur.length >= NOTES_MAX) return no(`memory holds ${cur.length} notes, its limit`);
    const t = now();
    if (!person) {
      // (all of this page's agents together: one that is told to flood can't by opening chats)
      const l = [...wrote.values()].flat().filter((x) => t - x < 3_600_000);
      if (l.length >= AGENT_HOUR) return no(`the agents in this browser wrote ${AGENT_HOUR} notes in the last hour: stop writing notes and tell the person`);
      wrote.set(by.conversation, [...(wrote.get(by.conversation) ?? []).filter((x) => t - x < 3_600_000), t]);
    }
    const data: NoteData = { kind, description, body, created: t, ...(triggers.length ? { triggers } : {}), ...(w.name ? { name: w.name } : {}), ...(replaces ? { replaces } : {}), ...(person ? { confirmed: true, ...(input.pinned === true ? { pinned: true } : {}) } : {}) };
    const r = await tried(() => copy.make("note", newId(t), data, person ? "person" : by));
    if (!r.ok) return r;
    return old && !person && all().get(old.id)?.superseded_by !== r.note.id ? { ...r, warn: `it replaces ${old.id} only once the person confirms it` } : r;
  });

  /** (what the person read is what they change) */
  const noteAt = (id: unknown, version: unknown): Note => {
    const n = all().get(String(id));
    if (!n) throw new Error(`no note ${String(id).slice(0, 40)}`);
    if (version !== undefined && version !== n.version) throw new Error(`the note changed since it was shown (version ${n.version}, not ${String(version).slice(0, 20)}): look again`);
    return n;
  };
  const guarded = <T>(run: () => Promise<R<T>>): Promise<R<T>> => copy.turn(async () => { try { return await run(); } catch (e) { return no((e as Error).message); } });

  const edit = (p: Record<string, unknown>) => guarded<{ note: Note; warn?: string }>(async () => {
    const n = noteAt(p.id, p.version), next: Note = { ...n };
    if (p.description !== undefined) { if (typeof p.description !== "string" || !oneLine(p.description)) return no("a one-line description is required"); next.description = oneLine(p.description).slice(0, 200); }
    if (p.body !== undefined) { if (typeof p.body !== "string") return no("body is text"); next.body = p.body.trim(); }
    if (p.triggers !== undefined) { if (n.kind !== "lesson") return no("triggers are for lessons"); next.triggers = triggersOf(p.triggers); }
    if (next.body.length + next.description.length > NOTE_MAX) return no(`a note is at most ${NOTE_MAX.toLocaleString("en")} characters`);
    if (hasCredential(JSON.stringify([next.description, next.body, next.triggers]))) return no(SECRET);
    if (next.description === n.description && next.body === n.body && JSON.stringify(next.triggers ?? []) === JSON.stringify(n.triggers ?? [])) return no("nothing changed");
    const r = await tried(() => sign(next));
    return r.ok && n.approved ? { ...r, warn: "its text changed, so its approval no longer matches: agents don't get it until you approve it again" } : r;
  });
  const change = (p: Record<string, unknown>) => guarded<{ note: Note }>(async () => {
    const n = noteAt(p.id, p.version), next: Note = { ...n }, old = n.replaces ? all().get(n.replaces) : undefined, waits = !!old && !old.superseded_by;
    if (p.confirm === true && !OWN_WORD(n.kind) && !waits && !n.claims) return no("only a decision or profile note, or a new version waiting to replace another, is confirmed");
    if (p.approve !== undefined && n.kind !== "brief") return no("only a brief is approved");
    if (p.pinned !== undefined) next.pinned = p.pinned === true;
    if (p.archived !== undefined) next.archived = p.archived === true;
    if (p.confirm === true) next.provenance = "confirmed";
    if (p.approve !== undefined) { if (p.approve === true) next.approved = { fingerprint: hashOf(fingerprintOf(n)), at: now() }; else delete next.approved; }
    if (JSON.stringify(dataOf(next, true)) === JSON.stringify(dataOf(n, true)) && !(p.confirm === true && n.claims)) return no("nothing changed");
    return tried(() => sign(next));
  });
  /** An agent puts away a note its own conversation wrote. */
  const archive = (id: string, who: { conversation: string }) => guarded<{ note: Note }>(async () => {
    const n = noteAt(id, undefined), l = copy.of(n.id), by = currentOf(l)!.rec.by;
    if (isSigned(by) || by.says) return no("a note the person wrote, confirmed or pinned is theirs to change");
    if (by.host !== copy.me || by.conversation !== who.conversation) return no(`an agent archives only notes its own conversation wrote; ${n.id} is another conversation's`);
    return tried(() => copy.make("note", n.id, dataOf({ ...n, archived: true }, false), who));
  });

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

  /** What the person changed in notes' words, from the versions there are: oldest first. */
  function changes(): Entry[] {
    const out: Entry[] = [];
    for (const id of all().keys()) {
      const l = copy.of(id).filter((k) => k.rec.kind === "note").sort((a, b) => a.rec.at - b.rec.at || a.rec.n - b.rec.n), view = (k: Kept) => { const n = notesOf([{ ...k, person: k.person }]).get(id)!; return { ...n, version: l.indexOf(k) + 1 }; };
      let before = l.find((k) => !k.person);
      for (const k of l) {
        if (!k.person) continue;
        if (before) { const a = before.rec.data as unknown as NoteData, b = k.rec.data as unknown as NoteData; if (a.description !== b.description || a.body !== b.body) out.push({ id: k.id, at: k.rec.at, action: "edit", by: "person", summary: `edited ${b.kind} ${id}`, changes: [{ id, before: view(before), after: view(k) }] }); }
        before = k;
      }
    }
    const files = new Map<number, Note[]>();
    for (const n of all().values()) if (n.imported) files.set(n.created, [...(files.get(n.created) ?? []), n]);
    for (const [t, l] of files) out.push({ id: `import-${t}`, at: t, action: "import", by: "person", summary: `imported ${l.length} ${l.length === 1 ? "note" : "notes"} from a file`, changes: l.map((n) => ({ id: n.id, before: null, after: n })), ...(l.every((n) => n.archived) ? { undone: Math.max(...l.map((n) => n.updated)) } : {}) });
    return out.sort((a, b) => a.at - b.at);
  }
  const undo = (id: unknown) => guarded<{ entry: { id: string } }>(async () => {
    const e = changes().find((x) => x.id === id);
    if (!e) return no("there's no such change");
    if (e.action === "import") {
      // (as it came: its one version, or none the person made since)
      const l = e.changes.map((c) => c.after!).filter((n) => !n.archived && (copy.of(n.id).length === 1 || !currentOf(copy.of(n.id))!.person));
      if (!l.length) return no("every note of it was changed or put away since");
      const r = await copy.makeAll(l.map((n) => { const own = currentOf(copy.of(n.id))!.person; return { kind: "note", of: n.id, data: dataOf({ ...n, archived: true }, own, own ? authorOf(copy.of(n.id)) : undefined), by: own ? "person" : {} }; }));
      const bad = r.find((x) => "why" in x) as { why: string } | undefined;
      if (bad) return no(`it couldn't be kept: ${bad.why}`);
      return { ok: true, entry: { id: e.id } };
    }
    const n = all().get(e.changes[0].id)!, { before, after } = e.changes[0];
    if (currentOf(copy.of(n.id))!.id !== e.id && (n.description !== after!.description || n.body !== after!.body)) return no("the note changed since; undoing would overwrite that");
    const r = await tried(() => sign({ ...n, description: before!.description, body: before!.body }));
    return r.ok ? { ok: true, entry: { id: currentOf(copy.of(n.id))!.id } } : r;
  });
  return { ...reader, all, get: (id: string) => all().get(id), write, edit, change, archive, importNotes, confirmAll, uploadedHere, changes, undo };
}
export type Notes = ReturnType<typeof openNotes>;
