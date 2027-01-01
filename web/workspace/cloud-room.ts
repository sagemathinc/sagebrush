// The room an account has in Cloud, as the site tells it to a browser (GET /api/drive/v1/hosts) and to a host (its
// answer to a grant), and the words for it. What isn't known is missing, and then no number is shown for it: never a 0.
// `reading_only`: the account has no plan now. What's saved stays, to be opened, restored or deleted; nothing new is saved.

export type RoomParts = { computers?: number; files?: number; links?: number };
/** Bytes; `computer_max`: the most for one computer's folder; `ended`: when the plan ended, in seconds. */
export type Room = { max: number; used?: number; parts?: RoomParts; computer_max?: number; reading_only?: true; ended?: number };

/** Bytes as a plan counts them: 1 GB = 1,000,000,000 */
export const roomSize = (n: number): string => {
  const [d, u] = n < 1e3 ? [1, "B"] : n < 999.5e3 ? [1e3, "KB"] : n < 999.5e6 ? [1e6, "MB"] : [1e9, "GB"], x = n / d;
  return `${u === "B" ? n : x < 9.995 && u !== "KB" ? x.toFixed(2).replace(/\.?0+$/, "") : x < 99.95 ? x.toFixed(1).replace(/\.0$/, "") : Math.round(x).toLocaleString("en")} ${u}`;
};
const count = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
/** What the site said of the room; undefined when it said nothing of it, or not in a way that's understood. */
export function roomOf(v: unknown): Room | undefined {
  const r = v as Record<string, unknown> | null | undefined;
  if (!r || typeof r !== "object" || !count(r.max)) return undefined;
  const p = (r.parts && typeof r.parts === "object" ? r.parts : {}) as Record<string, unknown>;
  const parts = Object.fromEntries((["computers", "files", "links"] as const).filter((k) => count(p[k])).map((k) => [k, p[k]])) as RoomParts;
  return {
    max: r.max, ...(count(r.used) ? { used: r.used } : {}), ...(Object.keys(parts).length ? { parts } : {}),
    ...(count(r.computer_max) ? { computer_max: r.computer_max } : {}), ...(r.reading_only === true ? { reading_only: true as const } : {}), ...(count(r.ended) && r.ended > 0 ? { ended: r.ended } : {}),
  };
}

/** How much of the room is used, and by what. */
export function roomWords(r: Room): string {
  // (without a plan the room that comes with it isn't what the person's things are in)
  if (r.reading_only && r.used === undefined) return "How much you have in Cloud isn't known right now.";
  if (r.used === undefined) return `Your room in Cloud is ${roomSize(r.max)}. How much of it is used isn't known right now.`;
  const p = r.parts ?? {}, by = [p.files === undefined ? "" : `My files ${roomSize(p.files)}`, p.computers === undefined ? "" : `computers' folders ${roomSize(p.computers)}`, p.links === undefined ? "" : `shared links ${roomSize(p.links)}`].filter(Boolean);
  // (a link has a copy of its own, so its file counts beside the same one in My files)
  return `${r.reading_only ? `You have ${roomSize(r.used)} in Cloud` : `${roomSize(r.used)} of your ${roomSize(r.max)} in Cloud are used`}${by.length ? `: ${by.join(", ")}` : ""}.${p.links ? " Each shared link keeps its own copy." : ""}`;
}
/** What may be missing for a folder of so many bytes, where the copy it takes the place of has `own`; "": it fits, or it
 *  isn't known. (A copy can be smaller than its folder, so this is said, and stops nothing.) */
export function tightWords(r: Room, bytes: number, own: number | undefined): string {
  if (r.used === undefined || own === undefined) return "";
  const left = Math.max(0, r.max - r.used + own);
  return bytes > left ? `There's ${roomSize(left)} left of your room in Cloud, so it may not all fit.` : "";
}
/** Without a plan: what stays, and what doesn't go on. `kept`: there's a saved copy; `on`: its folder is still to be saved. */
export function readingWords(r: Room | undefined, name: string, kept: boolean, on: boolean): string {
  const since = r?.ended ? `Your plan ended on ${new Date(r.ended * 1000).toLocaleDateString("en", { year: "numeric", month: "long", day: "numeric" })}` : "Your account has no plan now";
  return `${since}, so nothing new is saved.${kept ? " You can still open the saved copy, restore it or delete it." : ""}${on ? ` What changes on ${name} stays there, and is saved by itself once you have a plan again.` : ""}`;
}
