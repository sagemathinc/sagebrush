// The hosts' saved copies whose key isn't sealed again since a browser was removed (e2e/volume-keys.ts, sealAgain's
// `copies`), in words: each by itself, as My files are whole without them. A copy that was never opened here says nothing of
// whose it is, so its host has a name only if it's paired with this browser.
import { HOSTS_KEY } from "./sign-out";

/** The names of the hosts paired with this browser, by id. Read here, not by hosts.ts: that brings the whole client for hosts
 *  into a page that only shows these words. */
function names(): Map<string, string> {
  let all: unknown = null;
  try { all = JSON.parse(localStorage.getItem(HOSTS_KEY) ?? "[]"); } catch {}
  return new Map((Array.isArray(all) ? all : []).flatMap((r) => (typeof r?.id === "string" && typeof r.name === "string" && r.name.length <= 80 ? [[r.id, r.name] as [string, string]] : [])));
}

/** "" for none. `ask`: the site's list of the account's copies. */
export async function copyWaitWords(copies: readonly { vid: string; why: string }[] | undefined, ask = (): Promise<unknown> => fetch("/api/drive/v1/hosts", { credentials: "same-origin", signal: AbortSignal.timeout(5000) }).then((r) => r.json())): Promise<string> {
  if (!copies?.length) return "";
  const s = (await ask().catch(() => null)) as { hosts?: unknown } | null, of = Array.isArray(s?.hosts) ? (s.hosts as { host?: string; volume?: string }[]) : [];
  const met = names(), named = new Set<string>();
  let others = 0;
  for (const c of copies) { const n = met.get(of.find((h) => h.volume === c.vid)?.host ?? ""); if (n) named.add(n); else others++; }
  const all = [...named, ...(others ? [others === 1 ? "a host that isn't paired with this browser" : `${others} hosts that aren't paired with this browser`] : [])];
  const list = all.length < 2 ? all.join("") : all.slice(0, -1).join(", ") + " and " + all.at(-1), one = copies.length === 1;
  return `Your saved ${one ? "copy" : "copies"} of ${list} can't be opened in a new browser yet. That's put right by itself once Sagebrush is open in a browser that's paired with the host, or has opened the copy${copies.some((c) => c.why === "sign_in") ? ", and you've signed in there again" : ""}.`;
}
