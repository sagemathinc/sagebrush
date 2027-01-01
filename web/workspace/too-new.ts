/** Why a browser added a short time ago can't delete for good yet, from the site's answer (code "new"): `until`, from when it can (seconds);
 *  `other`: an older one of the account's can now. Null: the answer doesn't say when, and its own words are shown. */
export function tooNewWords(x: { until?: unknown; other?: unknown }, what: string, zone?: string): string | null {
  if (typeof x.until !== "number" || !Number.isFinite(x.until)) return null;
  const from = new Date(x.until * 1000).toLocaleString("en-US", { month: "long", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: zone });
  return `This browser was added less than 7 days ago. It can ${what} from ${from} on.${x.other === true ? " An older one of your browsers can do it now." : ""}`;
}
