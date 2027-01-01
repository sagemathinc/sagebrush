// What an agent did in the turns that it went back from (Chats.goBack), as the host's log has it, in a few words for that agent:
// it no longer knows of it. Paths, names, times and numbers alone: never a text, a command line or anything it read, as that
// may be what its provider's filter refused, and would set it off again.
import type { LogEvent } from "./log.ts";

const FILES = 20, LETTERS = 10, SHOWN = 160;
const utc = (t: number) => `${new Date(t).toISOString().slice(0, 16).replace("T", " ")} UTC`;
const plural = (n: number, what: string) => `${n.toLocaleString("en-US")} ${what}${n === 1 ? "" : "s"}`;
/** (a path or a name, on one line and without what would end the host's own line) */
const shown = (s: string) => { const x = s.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\[\]"]/g, "?"); return `"${x.length > SHOWN ? `…${x.slice(1 - SHOWN)}` : x}"`; };
const some = (l: string[], max: number) => `${l.slice(-max).join(", ")}${l.length > max ? ` and ${l.length - max} more before that` : ""}`;
/** One string field of a call's input, also of one that was cut off (its first 16 KB are kept). */
const field = (input: string, k: string): string | undefined => {
  try { const v = (JSON.parse(input) as Record<string, unknown>)[k]; return typeof v === "string" ? v : undefined; } catch {}
  const m = new RegExp(`^\\s*\\{\\s*"${k}"\\s*:\\s*("(?:[^"\\\\]|\\\\.)*")`).exec(input);
  try { return m ? JSON.parse(m[1]) as string : undefined; } catch { return undefined; }
};
const WROTE = new Set(["Wrote", "Edited", "Copied", "Moved", "Trashed"]);

/** `events`: the log's from the end of the turn it went back to. "": it had done nothing that lasts. */
export function doneSince(events: readonly LogEvent[]): string {
  const l = facts(events);
  return l ? `By Sagebrush's record you had since then ${l}. Look at what is there before you do any of it again.` : "";
}
/** The same as a beginning of what the person may say to an agent whose context they empty: they see it first, and change it
 *  as they like. `events`: the log's since it was last empty. */
export function noteOf(events: readonly LogEvent[]): string {
  const l = facts(events);
  return l ? `Your context was emptied, so you don't know what you did here before. By this computer's record you ${l}. Look at what is there, and at your notes, before you do any of it again.` : "";
}
function facts(events: readonly LogEvent[]): string {
  const files = new Set<string>(), letters: string[] = [], failed = new Set<string>();
  for (const e of events) { const v = e.params.event as Record<string, unknown> | undefined; if (e.method === "turn.event" && v?.type === "tool_call_finished" && v.status !== "ok") failed.add(`${e.params.turn_id}/${v.call}`); }
  let commands = 0, jobs = 0, other = 0;
  for (const e of events) {
    const v = e.params.event as Record<string, unknown> | undefined;
    if (e.method !== "turn.event" || v?.type !== "tool_call_started") continue;
    const what = String(v.name ?? v.tool ?? ""), on = String(v.summary ?? ""), input = String(v.input ?? "");
    if (what === "Ran command") commands++;
    // (what a failed one left behind isn't known: a command counts, a file or a letter doesn't)
    else if (failed.has(`${e.params.turn_id}/${v.call}`)) continue;
    else if (WROTE.has(what) && on) { files.delete(on); files.add(on); }
    else if (what === "send message") { const to = field(input, "to"); letters.push(`${to && /^@?[\w@.-]{1,100}$/.test(to) ? `to @${to.replace(/^@/, "")} ` : ""}at ${utc(e.t)}`); }
    else if (what === "job") jobs++;
    else if (/^(board (post|reply|claim|done)|memory (write|archive)|ask person|watch|unwatch|sensor propose|clone agent)$/.test(what)) other++;
  }
  return [
    files.size ? `wrote or moved ${plural(files.size, "file")}: ${some([...files].map(shown), FILES)}` : "",
    letters.length ? `sent ${plural(letters.length, "message")}: ${some(letters, LETTERS)}` : "",
    commands ? `ran ${plural(commands, "command")}` : "",
    jobs ? `started ${plural(jobs, "job")}, which may still run` : "",
    other ? `used the board, memory, watches or questions ${plural(other, "time")}` : "",
  ].filter(Boolean).join("; ");
}
