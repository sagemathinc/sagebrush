// The line that installs the agent host on a computer (host/install.sh, run as `curl -fsSL B/install.sh | sh -s B
// [options]`), for the page's "Add a host". B, the folder the host's releases are published in, is the build's:
//   SAGEBRUSH_HOST_RELEASE, comma-separated. Each is a folder, or HOST=folder for the pages of that site only, because one
//   build serves DEV and is then promoted to production byte for byte (csp-policy.mts, the relays' hosts). A folder is an
//   https: address, or a path of the site's own ("/agent-host", where a self-hosted site serves its copy:
//   web/cloud/portable/install-site.sh). A site's own entry comes before one for every site.
// Not set, or none of them this page's: no line, and the page says hosts can't be added from it.
// Everything in the line is a word of a shell's: the person pastes it as it is.

const HOST = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/;
// (as install.sh takes them: https:, or http: on this computer; and a folder's own name, nothing a shell or a URL reads
//  otherwise)
const FOLDER = /^(?:https:\/\/[a-z0-9]([a-z0-9.-]*[a-z0-9])?(?::\d{1,5})?|http:\/\/(?:127\.0\.0\.1|localhost)(?::\d{1,5})?)?((?:\/[A-Za-z0-9._~-]+)*)$/;

/** The build's setting as the page gets it (web/build.ts), each entry checked. */
export function hostReleasesFrom(v: string | undefined): string[] {
  return (v ?? "").split(",").map((x) => x.trim()).filter(Boolean).map((raw) => {
    const at = raw.indexOf("="), host = at < 0 ? "" : raw.slice(0, at), folder = raw.slice(at + 1).replace(/\/$/, ""), m = FOLDER.exec(folder);
    if ((at >= 0 && !HOST.test(host)) || !folder || !m || m[2].split("/").some((p) => p === "." || p === "..")) throw new Error(`SAGEBRUSH_HOST_RELEASE: ${raw} isn't an https: folder (or a path of the site's own), or HOST= and one`);
    return host ? `${host}=${folder}` : folder;
  });
}

type Loc = { origin: string; hostname: string };
/** The release folder for a page of this site, whole; null when there's none. */
export function releaseFolder(list: readonly string[], loc: Loc): string | null {
  const own = `${loc.hostname.toLowerCase()}=`, f = list.find((x) => x.startsWith(own))?.slice(own.length) ?? list.find((x) => !x.includes("="));
  if (!f) return null;
  const whole = f.startsWith("/") ? loc.origin + f : f;
  return FOLDER.test(whole) && !whole.startsWith("/") ? whole : null;
}

/** A word for a shell, quoted when it needs it (as host/src/release/advice.ts prints them). */
export const shellWord = (s: string) => (/^[A-Za-z0-9_\/.:,=@%+-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);

/** Whether a host's pairing link may open this page (host/src/link/pair-link.ts pairingUrl): https:, or http: on this
 *  computer. */
export function maySite(origin: string): boolean {
  try { const u = new URL(origin); return u.protocol === "https:" || (u.protocol === "http:" && (/^(127\.0\.0\.1|\[::1\]|localhost)$/.test(u.hostname) || u.hostname.endsWith(".localhost"))); } catch { return false; }
}
/** The line; with `site` (this page's origin), the options that make the host one of this page's: the site its pairing
 *  link opens, the origin it lets in over loopback, and the relay both reach. Without: as a host there has them already. `dir`: the folder of the
 *  one meant, on a computer that may have several. `askToken`: the line first asks for a relay token, typed or pasted
 *  unseen, so it's in neither the line nor the shell's history, and gives it to that install alone. Asked
 *  by a bash of its own, as other shells' `read` can't hide what's typed (dash) or read the line otherwise (fish), so it
 *  runs from any of them. With none typed, nothing runs. */
export function installLine(folder: string, o: { site?: string; relay?: string; dir?: string; askToken?: boolean } = {}): string {
  const opts = [...(o.dir ? ["--dir", o.dir] : []), ...(o.site ? [...(o.relay ? ["--relay", o.relay] : []), "--site", o.site, "--origin", o.site] : [])];
  const line = `curl -fsSL ${shellWord(`${folder}/install.sh`)} | sh -s ${[folder, ...opts].map(shellWord).join(" ")}`;
  return o.askToken ? `bash -c ${shellWord(`printf "Relay token: "; read -rs SB_RELAY_TOKEN && echo && [ -n "$SB_RELAY_TOKEN" ] && export SB_RELAY_TOKEN && ${line}`)}` : line;
}
