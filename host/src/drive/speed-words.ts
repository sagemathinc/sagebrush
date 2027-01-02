// The measured speed of a computer to and from the person's Sagebrush cloud, in words for agents (#28230): what the drive really
// did (Drive.speeds), never a guess. Never measured is said so. Another computer of the person's says its own (peer.speeds), and
// what it says is checked here: nothing but numbers comes through.
import { agoWords } from "../../../web/workspace/copied.ts";
import { sizeText } from "../../../web/workspace/size-text.ts";
import type { Speed as Went, SpeedKind, SpeedsNow } from "./speed.ts";

export type Speeds = SpeedsNow;
type Speed = Went & { usual: number };
type SpeedLimit = Went["limit"];

const KINDS: [SpeedKind, string][] = [["up", "saving to the cloud"], ["down", "bringing back from it"], ["put", "putting a folder away, all of it"], ["back", "bringing a folder back"]];
const LIMITS: Record<SpeedLimit, string> = { line: "held back by its internet connection", processor: "held back by its processor", disk: "held back by its disk", storage: "held back by the storage", unknown: "" };

/** What another computer said, or this one's own file: what isn't a speed is left out. */
export function checkSpeeds(x: unknown, now = Date.now()): Speeds {
  const out: Speeds = {}, n = (v: unknown, most: number): v is number => typeof v === "number" && Number.isFinite(v) && v > 0 && v <= most;
  for (const [k] of KINDS) {
    const s = x && typeof x === "object" && Object.hasOwn(x, k) ? (x as Record<string, unknown>)[k] as Partial<Speed> | null : null;
    // (a clock may be a little ahead of this one)
    if (!s || !n(s.at, now + 86_400_000) || !n(s.bytes, 1e18) || !n(s.ms, 1e12) || !n(s.usual, 1e12)) continue;
    out[k] = { at: s.at, bytes: s.bytes, ms: s.ms, usual: s.usual, limit: typeof s.limit === "string" && Object.hasOwn(LIMITS, s.limit) ? s.limit : "unknown" };
  }
  return out;
}

const rate = (perSecond: number) => `${sizeText(Math.round(perSecond))} a second`;
/** A computer's speeds, in one sentence for each way. */
export function speedLines(s: Speeds, now = Date.now()): string[] {
  const l = KINDS.filter(([k]) => s[k] || k === "up" || k === "down").map(([k, what]) => {
    const v = s[k];
    if (!v) return `${what}: not measured yet`;
    const why = LIMITS[v.limit];
    return `${what}: usually ${rate(v.usual)}; the last time ${rate(v.bytes / (v.ms / 1000))} over ${sizeText(v.bytes)}, ${agoWords(Math.min(v.at, now), now)}${why ? `, ${why}` : ""}`;
  });
  return l;
}

/** How long that is, roughly: no finer than it can be known. */
export function longText(ms: number): string {
  const m = ms / 60_000;
  if (m < 1) return "less than a minute";
  if (m < 90) return `about ${Math.round(m)} minute${Math.round(m) === 1 ? "" : "s"}`;
  const h = m / 60;
  return h < 36 ? `about ${Math.round(h)} hours` : `about ${Math.round(h / 24)} days`;
}
/** …in ms, by what was measured; null: nothing was */
export const lasts = (s: Speeds, way: "put" | "back", bytes: number): number | null => { const v = s[way] ?? s[way === "put" ? "up" : "down"]; return v ? (bytes / v.usual) * 1000 : null; };
/** How long a folder of `bytes` takes to be put away, or brought back: by such folders before, else by ordinary saving, which
 *  is less work, and so "at least"; "" where nothing was measured. */
export function forecast(s: Speeds, way: "put" | "back", bytes: number): string {
  const whole = s[way], v = whole ?? s[way === "put" ? "up" : "down"];
  if (!v || !(bytes > 0)) return "";
  return `${whole ? "" : "at least "}${longText((bytes / v.usual) * 1000)}`;
}
