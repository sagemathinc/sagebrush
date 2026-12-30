// The plain command prints a link to production. On any other site, name the page's origin
// so the agent prints a link back to the page where the person copied the command.
export const AGENT_DEFAULT_ORIGINS: readonly string[] = ["https://sagebrush.space"];

/** `base` (the release's npx line) for a page at `origin`: as it is on a default origin; with `--origin <origin>`
 * on any other http(s) origin, as the URL parser gives it back (an IPv6 literal's included), as one shell word
 * (shellWord); anything else (a file page's "null") as it is. */
export function ownClaudeCommand(base: string, origin: string): string {
  if (AGENT_DEFAULT_ORIGINS.includes(origin)) return base;
  let u: URL;
  try { u = new URL(origin); } catch { return base; }
  if ((u.protocol !== "http:" && u.protocol !== "https:") || u.origin !== origin) return base;
  return `${base} --origin ${shellWord(origin)}`;
}

/** `s` as one POSIX shell word: as it is when it holds only characters no shell reads specially; else single-quoted,
 * each single quote in it closed, escaped and reopened ('\''). A canonical origin can hold ' $ ; & ( ) * ` ! and more. */
export function shellWord(s: string): string {
  return /^[A-Za-z0-9.:/_+=,@%-]+$/.test(s) ? s : `'${s.replace(/'/g, "'\\''")}'`;
}
