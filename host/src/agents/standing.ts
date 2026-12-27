// What a Codex thread was last given of its standing words: the host's own (system-text.ts) and the person's standing
// notes (memory/read.ts). Codex takes `developer_instructions` as a thread begins and as it's compacted, and never
// between (0.177.3: not on thread/resume, whether as an override or as the request's own field). So what changed since
// goes before the next message, said to replace what was given before: no old rule stands beside the new one.
// (Claude Code's are in its system prompt, made anew at each start of its program: claude.ts; an open model's in the
// request itself, each time.)
// Kept in <host>/state/standing.json, so that a restart neither repeats them nor misses what changed meanwhile: only
// keyed hashes, each of one conversation. One that's missing or isn't this host's matches nothing, and all is said again.
import { createHmac } from "node:crypto";
import { readState, type StateFormat, writeState } from "../state-file.ts";

/** Hashes of the host's words and of the notes; "": it was given some, and may or may not have them still */
type Given = { words: string; notes: string };
const FORMAT: StateFormat<Record<string, Given>> = {
  name: "what each Codex conversation was last given of its standing words", version: 1, initial: () => ({}),
  check: (d: any) => {
    if (!d || typeof d !== "object" || Array.isArray(d) || !Object.values(d).every((g: any) => typeof g?.words === "string" && typeof g?.notes === "string")) throw new Error("not what each was given");
    return d;
  },
};

/** The person's standing notes, as they go before a message (`again`: the agent may have been given others before). */
export const standingNotes = (notes: string, again = false) => (notes ? `[The person's standing notes from memory, as they are now${again ? ": these replace any you were given before" : ""} (quoted, theirs):]${notes}\n\n---\n`
  : again ? "[The person's standing notes from memory: none now; the ones given before no longer stand.]\n\n---\n" : "");
const hostWords = (words: string) => `[What this host tells its agents, as it is now. It replaces what it told you before:]\n${words}\n\n---\n`;

export type Standing = ReturnType<typeof openStanding>;
export function openStanding(o: { file: string; key: string | Uint8Array; log: (s: string) => void }) {
  let given = new Map<string, Given>(), writable = true;
  try { given = new Map(Object.entries(readState(o.file, FORMAT))); }
  catch (e) { writable = !/written by a newer host/.test((e as Error).message); o.log(`[standing] ${(e as Error).message}: Codex conversations are given their standing words again`); }
  const save = () => { if (writable) try { writeState(o.file, FORMAT, Object.fromEntries(given)); } catch (e) { o.log(`[standing] what was given couldn't be kept: ${(e as Error).message}`); } };
  const put = (chat: string, g: Given) => { const had = given.get(chat); if (had?.words === g.words && had.notes === g.notes) return; given.set(chat, g); save(); };
  const hash = (chat: string, what: "words" | "notes", text: string) => createHmac("sha256", o.key).update(JSON.stringify(["standing, v1", chat, what, text])).digest("base64url");
  /** what a turn on its way has, kept once it started */
  const onWay = new Map<string, Given>();
  return {
    /** What goes before the conversation's next message. `begun`: it has a thread; one that hasn't begins with the host's
     *  words as they are now. */
    forTurn(chat: string, begun: boolean, words: string, notes: string): string {
      const now = { words: hash(chat, "words", words), notes: hash(chat, "notes", notes) };
      if (!begun) put(chat, { words: now.words, notes: hash(chat, "notes", "") });
      const had = given.get(chat) ?? { words: "", notes: "" };
      onWay.set(chat, now);
      return (had.words === now.words ? "" : hostWords(words)) + (had.notes === now.notes ? "" : standingNotes(notes, begun));
    },
    /** The turn reached its agent, or didn't: then it's given again. */
    started(chat: string, ok: boolean): void { const g = onWay.get(chat); onWay.delete(chat); if (ok && g) put(chat, g); },
    /** Its context was compacted, or its thread lost: the new one has the host's words as its program was started with
     *  them, and the notes, which came with a message, may be gone. */
    compacted(chat: string): void {
      const g = onWay.get(chat) ?? given.get(chat);
      onWay.delete(chat);
      if (g) put(chat, { words: g.words, notes: g.notes === hash(chat, "notes", "") ? g.notes : "" });
    },
    forget(chat: string): void { onWay.delete(chat); if (given.delete(chat)) save(); },
  };
}
