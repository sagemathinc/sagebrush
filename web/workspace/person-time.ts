// The person's local time, said to the agent they write to with each turn they start, and the standing rule beside it: the
// same words from a host and in the page. The changing part goes with the turn, never into the system prompt, where it
// would be wrong an hour later and break the prompt's cache.
//
// Only the zone's name comes from the person's browser: it must be one that Intl knows, and what is said is the name Intl
// gives back; the time is the clock of who says it. No zone, or one Intl doesn't know: nothing is said, never a guess. It
// tells roughly where the person is, so it's for that agent only: never in a message passed on, an export or a log.

/** In an agent's lasting instructions. */
export const TIME_RULE = "Give times in the person's time zone, and say today or tomorrow by it.";

/** What a browser says that hides where its person is: their time isn't known then. */
const HIDES = /^(?:UTC|UCT|GMT(?:[+-]?0)?|Greenwich|Universal|Zulu|Etc\/.*)$/i;
/** What a message's `tz` says: an IANA zone's name as Intl gives it back; "": that where the person is isn't known (any
 *  more); or null: nothing (none was sent, or there's no such zone). */
export function zoneSaid(v: unknown): string | null {
  // (a name, not an offset such as +02:00, which Intl takes too)
  if (typeof v !== "string" || v.length > 64 || !/^[A-Za-z][\w+\-/]*$/.test(v)) return null;
  try {
    const z = new Intl.DateTimeFormat("en-US", { timeZone: v }).resolvedOptions().timeZone;
    return HIDES.test(z) ? "" : z;
  } catch { return null; }
}
/** A zone that says where the person is, or null. */
export const zoneOf = (v: unknown): string | null => zoneSaid(v) || null;

/** Whether a message to Claude Code is a command of its own ("/compact"), which takes all of the message as its words: nothing
 *  is added to it. A path isn't one ("/agenda.md lists…", "/tmp is full"). */
export const isCommand = (s: string): boolean => /^\s*\/(?!(?:bin|boot|dev|etc|home|lib|lib64|media|mnt|opt|proc|root|run|sbin|srv|sys|tmp|usr|var)(?:\s|$))[A-Za-z][\w:-]*(?:\s|$)/.test(s);
/** A message to an agent with that note, unless it's a command of the agent's own (`command`: the agent has such) or the note
 *  would make it longer than it may be (`room`, in characters): then the message as it is. */
export function withTime(text: string, zone: unknown, o: { command?: boolean; room?: number; now?: Date } = {}): string {
  const note = o.command && isCommand(text) ? "" : timeNote(zone, o.now);
  return text.length + note.length > (o.room ?? Infinity) ? text : text + note;
}
/** "The person's local time: Monday, December 28, 2026, 12:41 PM (America/Los_Angeles)", or "" with no zone known. */
export function personTime(zone: unknown, now: Date = new Date()): string {
  const name = zoneOf(zone);
  if (!name) return "";
  const p: Record<string, string> = {};
  for (const x of new Intl.DateTimeFormat("en-US", { timeZone: name, weekday: "long", year: "numeric", month: "long", day: "numeric", hour: "numeric", minute: "2-digit", hourCycle: "h12" }).formatToParts(now)) p[x.type] = x.value;
  return `The person's local time: ${p.weekday}, ${p.month} ${p.day}, ${p.year}, ${p.hour}:${p.minute} ${p.dayPeriod} (${name})`;
}

/** It as the note at the end of what a turn is given ("" with no zone known). */
export const timeNote = (zone: unknown, now?: Date): string => { const s = personTime(zone, now); return s && `\n\n[Sagebrush: ${s}.]`; };
/** A text without such notes, exactly as timeNote writes them: for a file of a chat that goes to someone else. */
export const withoutTime = (s: string): string => s.replace(/(?:\n\n)?\[Sagebrush: The person's local time: [A-Z][a-z]+day, [A-Z][a-z]+ \d{1,2}, \d{4}, \d{1,2}:\d\d [AP]M \([A-Za-z][\w+\-/]*\)\.\]/g, "");
/** What this browser says of its zone, as it is now (a laptop travels), for a host: UTC too, which takes back one said before. */
export function tzHere(): string | undefined { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return undefined; } }
/** This browser's own zone, or null. */
export const zoneHere = (): string | null => zoneOf(tzHere());
