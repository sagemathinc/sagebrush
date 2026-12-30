// A private link made, or given a new version (/sagebrush-share-private-publish.js, loaded when one is asked for). Every file
// is sealed here before it goes (web/workspace/e2e/link-seal.ts), and so are the title, the license and who it's by. The
// server is told that it's private and gets nothing else to read; the key goes into the link and into this browser's list.
import { AUTHOR_MAX, LICENSE_MAX, linkKey, MANIFEST, newLinkKey, sealedSize, sealFile, okPath, sealManifest, TITLE_MAX, type LinkFile } from "../workspace/e2e/link-seal";
import { linkEpoch } from "../workspace/hostlink/sign-out";
import { linkKeys, linksHere } from "./link-keys";
import { withKey } from "./link-key";
import { openPrivate } from "./private";
import { linkKindOf, uploadCollection, type LazyFile } from "./upload";

/** What is said when it can't be made: never that a public one was made in its place, for none is. */
export const PRIVATE_NO = {
  plan: "Private links come with a plan or a trial. Nothing was uploaded for others to see.",
  unknown: "We can't check your plan right now. Please try again.",
  elsewhere: "This link's key isn't in this browser, so it can't get a new version here. Make a new link, or use the browser you made it in.",
  name: (path: string) => `${path} can't be shared under that name. Rename it, then try again. Nothing was uploaded.`,
  twice: (path: string) => `Two files are called ${path}. Nothing was uploaded.`,
  empty: "There are no files to share.",
  license: "The license's name is too long. Nothing was uploaded.",
  unchecked: "An earlier try made this link, and it couldn't be checked just now whether this browser has its key. Please try again.",
};
const plain = (text: string, code?: string) => Object.assign(new Error(text), { plain: true, ...(code ? { code } : {}) });
const say = (code: "plan" | "unknown" | "elsewhere" | "unchecked") => plain(PRIVATE_NO[code], code);
/** Cut to what fits: never in the middle of a character. */
const cut = (s: string, n: number) => s.trim().slice(0, n).replace(/[\ud800-\udbff]$/, "");

/** Whether the account may make a private link: as the server says now. Ask as the dialog opens. */
export async function mayBePrivate(): Promise<"yes" | "no" | "unknown"> {
  try {
    const r = await fetch("/api/share/me", { credentials: "same-origin", signal: AbortSignal.timeout(10_000) }), v = r.ok ? (await r.json()).private_link : "unknown";
    return v === "yes" || v === "no" ? v : "unknown";
  } catch { return "unknown"; }
}

/** Whether `key` opens the link `id` as it is on the server; null: not to be told now. */
async function opens(id: string, key: string): Promise<boolean | null> {
  try {
    const r = await fetch(`/api/share/c/${encodeURIComponent(id)}`, { credentials: "same-origin", cache: "no-store" });
    if (!r.ok) return null;
    const c = await r.json();
    return typeof (await openPrivate(key, c.manifest.files, (f) => new URL(`/c/${id}/${f.sha256}`, c.files_origin ?? location.href).href)) !== "string";
  } catch { return null; }
}

export type PrivateLink = { id: string; version: string; /** with its key: what the person gives to others */ url: string };
/** `id` null: a new link, by `attempt` (32 hex digits: a try again of one whose answer was lost finds the link it made, with
 *  the key it had); else a new version of that one, at the same link. */
export async function publishPrivate(o: { account: string; id: string | null; attempt?: string; title: string; license?: string; author?: string; files: LazyFile[] },
  progress: (done: number, total: number) => void = () => {}, opts: Parameters<typeof uploadCollection>[2] = {}): Promise<PrivateLink> {
  const since = linkEpoch(), title = cut(o.title, TITLE_MAX) || "Untitled", author = cut(o.author ?? "", AUTHOR_MAX), paths = new Set<string>();
  // (what the sealed list doesn't take, before anything goes)
  if (!o.files.length) throw plain(PRIVATE_NO.empty);
  if ((o.license?.length ?? 0) > LICENSE_MAX) throw plain(PRIVATE_NO.license);
  for (const { path } of o.files) { if (!okPath(path)) throw plain(PRIVATE_NO.name(path)); if (paths.has(path)) throw plain(PRIVATE_NO.twice(path)); paths.add(path); }
  const row = o.id === null ? await linkKeys.byAttempt(o.account, o.attempt!) : await linkKeys.byId(o.account, o.id);
  if (o.id !== null && !row) throw say("elsewhere");
  const fresh = row ? null : await newLinkKey(), text = row?.key ?? fresh!.text, key = fresh?.key ?? (await linkKey(text));
  if (!key) throw say("elsewhere");
  const attempt = row?.attempt ?? o.attempt!, keep = (id?: string) => linkKeys.put({ account: o.account, attempt, key: text, title, at: row?.at ?? Date.now(), ...(id ? { id } : {}) }, since);
  // (before anything goes: a link whose key is nowhere would open for nobody)
  if (!row) await keep();
  const made: LinkFile[] = [];
  const files: LazyFile[] = o.files.map((f, i) => ({
    path: `${i}`, ...(f.size !== undefined ? { size: sealedSize(f.size) } : {}),
    read: async () => { const { sealed, file } = await sealFile(key, f.path, await f.read()); made[i] = file; return sealed; },
  }));
  // (read last, once every file is)
  files.push({ path: MANIFEST, read: () => sealManifest(key, { title, ...(o.license ? { license: o.license } : {}), ...(author ? { author } : {}), created: new Date().toISOString(), files: made }) });
  let r: Awaited<ReturnType<typeof uploadCollection>>;
  try {
    r = await uploadCollection({ id: o.id, attempt: o.attempt, kind: "private", title: "", files }, progress, opts);
  } catch (e) {
    const { code, kind, share } = e as { code?: string; kind?: string; share?: { id: string; kind?: string } };
    // (an earlier try made it, its answer lost. That may have been in another browser, or here before a sign-out took the key,
    //  for the attempt goes with the notebook: so a key is this link's only if it was here before and opens it. One made just
    //  now never is, and goes. One that was here and doesn't open it stays without the link's id: it may be the server's list
    //  that is damaged)
    if (kind === "used" && share?.kind === "private") {
      const is = !row ? false : row.id === share.id || (await opens(share.id, text));
      if (is === null) throw say("unchecked");
      if (is) await keep(share.id); else if (!row) await linkKeys.drop(o.account, attempt);
      throw Object.assign(e as Error, { share: { ...share, key: is } });
    }
    // (made as a public one, the server says: the key made just now opens nothing. One that was here before stays, without the
    //  link's id: nobody can bring it back, and that is the server's word alone)
    if (kind === "used" && !row) await linkKeys.drop(o.account, attempt).catch(() => {});
    if (code === "plan_required") { if (!row) await linkKeys.drop(o.account, attempt).catch(() => {}); throw say("plan"); }
    if (code === "plan_unknown") throw say("unknown");
    throw e;
  }
  await keep(r.id);
  return { id: r.id, version: r.version, url: withKey(new URL(`/s/${r.id}`, location.href).href, text) };
}
/** The links made in this browser that still open here, newest first, each with its key: for "Your shares". */
export async function privateLinksHere(account: string): Promise<{ id: string; title: string; at: number; url: string }[]> {
  return (await linkKeys.all(account)).filter((r) => r.id).sort((a, b) => b.at - a.at).map((r) => ({ id: r.id!, title: r.title, at: r.at, url: withKey(new URL(`/s/${r.id}`, location.href).href, r.key) }));
}
/** The link `id` ends, for everybody: what a public one needs once a private one was made in its place (a link never changes
 *  its kind). Ask the person, and only once the new link is made. "there": it couldn't be ended; "another": it's there, and
 *  another account's, which the server answers as it does for none at all; "gone": it isn't there, on the server's word alone,
 *  which an older copy of the server's data gives too: so its key isn't thrown away for that. */
export async function endLink(id: string): Promise<"ended" | "gone" | "there" | "another"> {
  try {
    const r = await fetch(`/api/share/collections/${encodeURIComponent(id)}`, { method: "DELETE", credentials: "same-origin" });
    if (r.ok) return "ended";
    if (r.status !== 404) return "there";
    const is = await linkKindOf(id);
    return is === "gone" ? "gone" : is ? "another" : "there";
  } catch { return "there"; }
}
export { linkKeys, linksHere };
