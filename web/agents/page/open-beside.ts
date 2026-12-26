// What's open beside a chat on a host, sent with the person's message so that "this file" means something to its agent
// (chat.send's context; host/src/xchat/context-note.ts gives it to the agent as a note after the message).
import type { OpenBeside } from "../../workspace/hostlink/host-chats";
import { kindOf } from "../om/context-note";

/** The most a host takes. */
export const OPEN_MAX = 20;
/** A name a host takes: one line, nothing in it that isn't seen, no brackets. It refuses the whole message for another,
 *  so a file with such a name is left out. (The host's own rule: test-open-beside.mjs holds the two together.) */
const NAME = /^[^\n\t[\]\u2028\u2029\u0000-\u0008\u000b-\u001f\u007f-\u009f\p{Cf}\u{E0000}-\u{E007F}\uFE00-\uFE0F\u{E0100}-\u{E01EF}\u180B-\u180F\u034F\u115F\u1160\u3164\uFFA0\u2800]{1,512}$/u;

/** The files open beside a chat, for its host: the one shown first, each once. `here`: it's that host's, by the path its
 *  agent reads it by. One of another place is said only while it's the one shown, by its address: the agent can't read it,
 *  and can say so. Nothing to say: undefined. */
export function openBeside(files: readonly { address: string; here: boolean; shown?: boolean }[]): OpenBeside | undefined {
  const seen = new Set<string>(), open: OpenBeside["open"] = [];
  for (const f of [...files].sort((a, b) => Number(!!b.shown) - Number(!!a.shown))) {
    if ((!f.here && !f.shown) || !NAME.test(f.address) || seen.has(f.address) || open.length === OPEN_MAX) continue;
    seen.add(f.address);
    open.push({ address: f.address, kind: kindOf(f.address), ...(f.shown ? { shown: true as const } : {}) });
  }
  return open.length ? { open } : undefined;
}
