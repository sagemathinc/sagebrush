/** Whether an address is this computer itself. */
export const isLocal = (host: string) => /^(.+\.)?localhost\.?$|^127(\.\d+){3}$|^0\.0\.0\.0$|^\[::1?\]$|^\[::ffff:(7f|0:0\])/.test(host);
/** A site's address as kept: https, or this computer itself. */
export function siteOrigin(s: unknown): string | null {
  if (typeof s !== "string" || s.length > 300 || !URL.canParse(s)) return null;
  const u = new URL(s);
  return (u.protocol === "https:" || (u.protocol === "http:" && isLocal(u.hostname))) && !u.username && !u.password ? u.origin : null;
}
