// Memory in the page (host/docs/global.md): the notes for every agent on every host, as the page's copy of the records has
// them (copy.ts), with a host's own rules for who may write what (host/src/memory/store.ts, read.ts). For the person: the
// memory window's verbs, answered here as a host answers them. For the agents in this page: tools.ts.
//   - The person's word is signed here, by what they press in the page; an agent's never is.
//   - Undo needs no log of its own: the versions of a note are all here, and one is put back as a new version.
import { cutLine, DESC_MAX, fingerprintOf, inTurn, type Note, NOTE_MAX, oneLine, openReader, OWN_WORD, type R, sameTriggers, triggersOf, wordsOf } from "../../../host/src/memory/read";
import { agentOf, currentOf, dataOf, inOrder, isSigned, type Kept, type NoteData, notesOf } from "../../../host/src/global/records";
import { hasCredential } from "../../../host/src/secrets";
import { type Copy, hashOf } from "./copy";
import { openUpload } from "./upload";

/** Current notes, as many as a host has for every host: an agent's or a file's past it is refused (the person's own, past
 *  1,000 more). How many versions there are in all is the copy's limit. */
export const NOTES_MAX = 5000, AGENT_HOUR = 120;
export type By = "person" | { conversation: string };
export const SECRET = "it contains what looks like a credential (a key or token); notes never hold secrets";
/** An id for a note made at `t`, none that is `taken`: two of one time are told apart by four random bytes. */
export const newId = (t: number, taken: (id: string) => boolean): string => {
  for (;;) { const id = `${t.toString(36)}-${Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => b.toString(16).padStart(2, "0")).join("")}`; if (!taken(id)) return id; }
};

export function openNotes(copy: Copy, now: () => number = Date.now) {
  let seen = -1, notes = new Map<string, Note>();
  const all = () => { if (seen !== copy.rev) { notes = notesOf(copy.all()); seen = copy.rev; } return notes; };
  const reader = openReader({ all: () => [...all().values()], now, fingerprint: (n) => hashOf(fingerprintOf(n)), place: copy.place });
  const no = (why: string) => ({ ok: false as const, why });
  /** The person's next version of a note, signed. */
  const sign = (n: Note) => copy.make("note", n.id, dataOf(n, true, now(), agentOf(copy.of(n.id))), "person");
  const tried = async (run: () => Promise<Kept>): Promise<R<{ note: Note }>> => { try { const k = await run(); return { ok: true, note: all().get(k.rec.of)! }; } catch (e) { return no(`it couldn't be kept: ${(e as Error).message}`); } };

  const write = (input: Record<string, unknown>, by: By): Promise<R<{ note: Note; warn?: string }>> => copy.turn(async () => {
    const w = wordsOf(input), person = by === "person";
    if (w.ok === false) return w;
    const { kind, description, body, triggers } = w;
    if (input.scope !== undefined && input.scope !== "global") return no("from the browser page a note is for every agent on every computer (scope global): the page is no computer of its own");
    if (kind === "handoff") return no("a handoff is between two agents on one computer: use board_post, or a note");
    for (const k of ["checks", "pr", "private", "to"]) if (input[k] !== undefined) return no(`${k} is for a note on a computer: the page can't look things up there`);
    if (hasCredential(JSON.stringify([description, body, w.name, triggers]))) return no(SECRET);
    const m = all(), cur = [...m.values()].filter((n) => !n.archived && !reader.replaced(n));
    const replaces = typeof input.replaces === "string" && input.replaces ? input.replaces : kind === "brief" ? inTurn(cur.filter((n) => n.kind === "brief" && n.name === w.name), copy.place).at(-1)?.id : undefined, old = replaces ? m.get(replaces) : undefined;
    if (replaces && !old) return no(`no note ${replaces.slice(0, 40)} to replace`);
    if (old && old.kind !== kind) return no(`a new version keeps its note's kind (${old.kind})`);
    const dup = cur.find((n) => n.kind === kind && n.id !== replaces && n.description.toLowerCase() === description.toLowerCase());
    if (dup) return no(`that's already kept as ${dup.id}; to change it, write it again with replaces: "${dup.id}"`);
    if (cur.length >= NOTES_MAX + (person ? 1000 : 0)) return no(`memory holds ${cur.length} notes, its limit`);
    const t = now();
    if (!person) {
      // (all of this page's agents together: one that is told to flood can't by opening chats)
      if (copy.lastHour((r) => r.kind === "note" && r.data.archived !== true).length >= AGENT_HOUR) return no(`the agents in this browser wrote ${AGENT_HOUR} notes in the last hour: stop writing notes and tell the person`);
    }
    const data: NoteData = { kind, description, body, ...(triggers.length ? { triggers } : {}), ...(w.name ? { name: w.name } : {}), ...(replaces ? { replaces } : {}), ...(person ? { confirmed: true, ...(input.pinned === true ? { pinned: true } : {}) } : {}) };
    const r = await tried(() => copy.make("note", newId(t, (id) => m.has(id)), data, person ? "person" : by));
    if (r.ok === false) return r;
    return old && !person && all().get(old.id)?.superseded_by !== r.note.id ? { ...r, warn: `it replaces ${old.id} only once the person confirms it` } : r;
  });

  /** (what the person read is what they change) */
  const noteAt = (id: unknown, version: unknown): Note => {
    const n = all().get(String(id));
    if (!n) throw new Error(`no note ${String(id).slice(0, 40)}`);
    if (version !== undefined && version !== n.version) throw new Error(`the note changed since it was shown (version ${n.version}, not ${String(version).slice(0, 20)}): look again`);
    return n;
  };
  /** …which the person's change says; and, where it says which note is over by it (`ends`), that it's still so. */
  const asShown = (p: Record<string, unknown>): Note => {
    const n = noteAt(p.id, p.version);
    if (p.ends !== undefined) {
      const old = n.replaces ? all().get(n.replaces) : undefined, is = old && !old.superseded_by ? old : undefined, said = p.ends as { id?: unknown; version?: unknown } | null;
      if (said?.id !== is?.id || said?.version !== is?.version) throw new Error("the note it takes the place of changed since it was shown: look again");
    }
    return n;
  };
  const guarded = <T>(run: () => Promise<R<T>>): Promise<R<T>> => copy.turn(async () => { try { return await run(); } catch (e) { return no((e as Error).message); } });

  const edit = (p: Record<string, unknown>) => guarded<{ note: Note; warn?: string }>(async () => {
    const n = noteAt(p.id, p.version), next: Note = { ...n };
    if (p.description !== undefined) { if (typeof p.description !== "string" || !oneLine(p.description)) return no("a one-line description is required"); next.description = cutLine(p.description, DESC_MAX); }
    if (p.body !== undefined) { if (typeof p.body !== "string") return no("body is text"); next.body = p.body.trim(); }
    if (p.triggers !== undefined) { if (n.kind !== "lesson") return no("triggers are for lessons"); next.triggers = triggersOf(p.triggers); }
    if (next.body.length + next.description.length > NOTE_MAX) return no(`a note is at most ${NOTE_MAX.toLocaleString("en")} characters`);
    if (hasCredential(JSON.stringify([next.description, next.body, next.triggers]))) return no(SECRET);
    if (next.description === n.description && next.body === n.body && JSON.stringify(next.triggers ?? []) === JSON.stringify(n.triggers ?? [])) return no("nothing changed");
    next.edits = [{ at: now(), fields: ["text"] }];
    const r = await tried(() => sign(next));
    return r.ok && n.approved ? { ...r, warn: "its text changed, so its approval no longer matches: agents don't get it until you approve it again" } : r;
  });
  const change = (p: Record<string, unknown>) => guarded<{ note: Note }>(async () => {
    const n = asShown(p), next: Note = { ...n }, old = n.replaces ? all().get(n.replaces) : undefined, waits = !!old && !old.superseded_by;
    if (p.confirm === true && !OWN_WORD(n.kind) && !waits && !n.claims) return no("only a decision or profile note, or a new version waiting to replace another, is confirmed");
    if (p.approve !== undefined && n.kind !== "brief") return no("only a brief is approved");
    if (p.pinned !== undefined) next.pinned = p.pinned === true;
    if (p.archived !== undefined) next.archived = p.archived === true;
    // (hidden, shown or pinned, one that says it's theirs and can't be told here still waits: only these take its words)
    if (p.confirm === true || p.approve === true) delete next.claims;
    if (p.confirm === true) next.provenance = "confirmed";
    if (p.approve !== undefined) { if (p.approve === true) next.approved = { fingerprint: hashOf(fingerprintOf(n)), at: now() }; else delete next.approved; }
    if (JSON.stringify(dataOf(next, true, 0)) === JSON.stringify(dataOf(n, true, 0))) return no("nothing changed");
    return tried(() => sign(next));
  });
  /** An agent puts away a note its own conversation wrote. */
  const archive = (id: string, who: { conversation: string }) => guarded<{ note: Note }>(async () => {
    const n = noteAt(id, undefined), l = copy.of(n.id), by = currentOf(l)!.rec.by;
    if (isSigned(by)) return no("a note the person wrote, changed, confirmed or pinned is theirs to change");
    if (by.host !== copy.me || by.conversation !== who.conversation) return no(`an agent archives only notes its own conversation wrote; ${n.id} is another conversation's`);
    return tried(() => copy.make("note", n.id, dataOf({ ...n, archived: true }, false, now()), who));
  });

  type Entry = { id: string; at: number; action: string; summary: string; changes: { id: string; before: Note | null; after: Note | null }[]; by: "person"; undone?: number };
  /** What the person changed in notes' words, from the versions there are, and the files they uploaded: oldest first. */
  function changes(): Entry[] {
    const out: Entry[] = [];
    for (const id of all().keys()) {
      const l = inOrder(copy.of(id).filter((k) => k.rec.kind === "note")), view = (k: Kept) => { const n = notesOf([{ ...k, person: k.person }]).get(id)!; return { ...n, version: l.indexOf(k) + 1 }; };
      let before = l.find((k) => !k.person);
      for (const k of l) {
        if (!k.person) continue;
        if (before) { const a = before.rec.data as unknown as NoteData, b = k.rec.data as unknown as NoteData; if (a.description !== b.description || a.body !== b.body) out.push({ id: k.id, at: k.since, action: "edit", by: "person", summary: `edited ${b.kind} ${id}`, changes: [{ id, before: view(before), after: view(k) }] }); }
        before = k;
      }
    }
    out.push(...upload.uploads());
    return out.sort((a, b) => a.at - b.at);
  }
  const undo = (id: unknown) => guarded<{ entry: { id: string } }>(async () => {
    const e = changes().find((x) => x.id === id);
    if (!e) return no("there's no such change");
    if (e.action === "import") return upload.undo(e.changes.map((c) => c.after!), e.id);
    const n = all().get(e.changes[0].id)!, { before, after } = e.changes[0];
    if (currentOf(copy.of(n.id))!.id !== e.id && (n.description !== after!.description || n.body !== after!.body)) return no("the note changed since; undoing would overwrite that");
    // (its words are the agent's again, if they were)
    const r = await tried(() => sign({ ...n, description: before!.description, body: before!.body, edits: sameTriggers(before!.triggers, n.triggers) ? before!.edits : n.edits }));
    return r.ok === false ? r : { ok: true, entry: { id: currentOf(copy.of(n.id))!.id } };
  });
  const upload = openUpload(copy, { all, asShown }, now);
  return {
    ...reader, all, get: (id: string) => all().get(id), place: copy.place, write, edit, change,
    archive,
    changes, undo,
    importNotes: upload.importNotes, confirmAll: upload.confirmAll, uploadedHere: upload.uploadedHere,
  };
}
export type Notes = ReturnType<typeof openNotes>;
