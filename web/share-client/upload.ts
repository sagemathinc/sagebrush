// Uploading a collection from the page (design/sharing.md): hash each file,
// ask which ones the server is missing, upload those, then commit the
// version (for a new share, the request that makes its collection too, so a
// failed upload leaves none behind).  The API is web/share/server.ts, on the
// page's own origin.

export interface Me {
  account_id: string;
  name?: string;
  email?: string;
  usage: number;
  limits: { storage_bytes: number; max_file_bytes: number } | null;
  /** whether a private link may be made now; absent: this site has none */
  private_link?: "yes" | "no" | "unknown";
  /** only once a plan has ended, where that is known: when this account's private links stop, or stopped, opening for others (seconds) */
  private_links_end?: LinksEnd;
}
export type LinksEnd = { at: number };
/** "January 29", as the person's own clock has that moment */
export const dayOf = (s: number) => new Date(s * 1000).toLocaleDateString(undefined, { month: "long", day: "numeric" });
/** A link is one of these from its making on: private, sealed in the page that makes it, or public. */
export type LinkKind = "private" | "public";
/** `error`: the check itself failed (the network, a 5xx, no answer in time), which says nothing
 * about sharing or the sign-in; without it, enabled: false means this site has no share API */
export type ShareStatus = { enabled: false; error?: true } | { enabled: true; me: Me | null };

/** Whether this site has sharing, and who is signed in (within `ms`). */
export async function shareStatus(ms = 10_000): Promise<ShareStatus> {
  try {
    const r = await fetch("/api/share/me", { credentials: "same-origin", signal: AbortSignal.timeout(ms) });
    if (r.status === 401) return { enabled: true, me: null };
    if (r.status === 404) return { enabled: false };
    if (!r.ok) return { enabled: false, error: true };
    return { enabled: true, me: (await r.json()) as Me };
  } catch {
    return { enabled: false, error: true };
  }
}

/** A return path without what only this browser may see. A fragment is dropped whole where it holds a quick link's cells
 * (z= or c=, as index.html's fromLink finds them), a host's pairing link (pair=), a private link's key (k=) or an agent outside's (outside=, code=),
 * and always on the Agents page itself, whose fragments are such links and nothing else: they never reach the server in
 * the sign-in's return, nor its cookie. Any other (a docs anchor, Fleet's #submit) stays. */
export const withoutQuickLink = (returnTo: string) => {
  const i = returnTo.indexOf("#");
  return i >= 0 && (/[zc]=[\w-]|[#&](?:outside|code|pair|k)=/.test(returnTo.slice(i)) || /^\/agents\/?(?:index\.html)?[?#]/.test(returnTo)) ? returnTo.slice(0, i) : returnTo;
};
export const signInUrl = (returnTo: string) => `/auth/login?return=${encodeURIComponent(withoutQuickLink(returnTo))}`;

/**
 * A new share's attempt that already made a share with other contents (`used`, with that share),
 * or whose share was deleted since (`retired`); or a new version of a share its owner deleted (`gone`): never a
 * success, and not retried as it was.
 */
export class AttemptError extends Error {
  constructor(readonly kind: "used" | "retired" | "gone", readonly share?: { id: string; version: string; url: string; kind: LinkKind; /** a private one: whether its key is in this browser (private-publish.ts) */ key?: boolean }) {
    super(kind === "used" ? "an earlier upload of this notebook was shared with other files" : kind === "gone" ? "this share was deleted" : "this notebook's earlier share was deleted");
  }
}

const CUT = "its answer broke off";
async function api(method: string, path: string, body?: unknown): Promise<any> {
  const r = await fetch(path, { method, credentials: "same-origin", headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const v = await r.json().catch(() => { if (r.ok) throw new Error(CUT); return {}; }); // (a refusal keeps its status)
  if (r.status === 409 && v.error === "attempt_used") throw new AttemptError("used", { id: v.collection, version: v.version, url: new URL(v.url, location.href).href, kind: v.kind === "private" ? "private" : "public" });
  if (r.status === 410 && v.error === "attempt_retired") throw new AttemptError("retired");
  if (!r.ok) throw Object.assign(new Error(v.error ?? `HTTP ${r.status}`), { status: r.status, code: v.error });
  return v;
}
// (a share's public record: 404 once its owner deleted it; any other answer, or none, is not that)
export const recordGone = async (id: string) => (await fetch(`/api/share/c/${encodeURIComponent(id)}`, { credentials: "same-origin" }).catch(() => null))?.status === 404;
/** What the site says a link is now; null: no answer to go by. */
export async function linkKindOf(id: string): Promise<LinkKind | "gone" | null> {
  try {
    const r = await fetch(`/api/share/c/${encodeURIComponent(id)}`, { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(10_000) });
    if (r.status === 404) return "gone";
    const v = r.ok ? await r.json() : null;
    // (a server from before there were two kinds names none)
    return v?.id !== id ? null : v.kind === undefined || v.kind === "public" ? "public" : v.kind === "private" ? "private" : null;
  } catch { return null; }
}

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

/** A file to upload, read only when its turn comes (share-ux-plan r2 §1). */
export interface LazyFile {
  path: string;
  /** its size, if known beforehand (for the progress) */
  size?: number;
  /** its bytes; may throw (the file changed: the upload stops, and no version is created) */
  read: () => Promise<Uint8Array>;
}

/** Bytes read and hashed before the server is asked which of them it is missing. */
export const UPLOAD_BATCH_BYTES = 64 * 1024 * 1024;

/**
 * Upload files as a new version of a collection, or (`id` null) as a new
 * share, made by `attempt` (32 hex digits, kept with the notebook until the
 * share is made: a retry of it gets that share back, never another).  Each
 * file is read once, in order; a batch of at most `batchBytes` (or one
 * larger file) is hashed, the server says which of it
 * it is missing, those are uploaded, and the batch's bytes are dropped.  The
 * batch is sent *before* the next file is read whenever that file, by its
 * listed size, would take the batch over `batchBytes`, or its size isn't
 * known (#172 r2's review, LIMIT-SHAREB-1): so at most max(batchBytes, the
 * largest file) is held at a time, by listed sizes (a file that grew since it
 * was listed counts as read).  The version
 * is created only after every file was read and uploaded: a file that can't
 * be read stops the upload with no version (and, for a new share, no
 * collection).  `progress(done, total)` counts
 * bytes read (total: the files' known sizes).
 */
/** The byline field's hint, in both Share dialogs: what it is, and that it may be left empty. */
export const AUTHOR_HINT = "Optional: shown as \u201cby \u2026\u201d. Any names, or none.";

/** Nothing was published: the link is of the other kind. */
export const OTHER_KIND = {
  private: "This is a private link, and stays that. Nothing was sent. Open the notebook on the Agents page to give it a new version.",
  public: "Sagebrush's server says that this link is public, though it was made as a private one here. Nothing was published.",
};
export async function uploadCollection(
  o: { id: string | null; attempt?: string; /** a private link's files, sealed (private-publish.ts): no title, license or author goes with them */ kind?: "private"; title: string; license?: string; author?: string; files: LazyFile[] },
  progress: (done: number, total: number) => void = () => {},
  opts: { batchBytes?: number; beforeCommit?: () => void | Promise<void>; sending?: () => void } = {},
): Promise<{ id: string; version: string; url: string; frozen: string }> {
  // (a link stays what it was made as, and the server says no only once it has every file: so it's asked before any of them goes
  //  readable, whatever the page took the link for)
  if (o.id !== null && o.kind !== "private") {
    const is = await linkKindOf(o.id);
    if (is === "gone") throw new AttemptError("gone");
    if (is === "private") throw Object.assign(new Error(OTHER_KIND.private), { plain: true, code: "other_kind" });
    if (is !== "public") throw Object.assign(new Error("The site didn't say what kind of link this is, so nothing was sent. Check your connection and try again."), { plain: true });
  }
  const limit = opts.batchBytes ?? UPLOAD_BATCH_BYTES;
  const total = o.files.reduce((s, f) => s + (f.size ?? 0), 0);
  if (o.id === null && !/^[0-9a-f]{32}$/.test(o.attempt ?? "")) throw new Error("a new share needs its attempt");
  const manifest: { path: string; sha256: string; size: number }[] = [];
  const sent = new Set<string>();
  let done = 0;
  progress(0, total);
  let batch: { path: string; data: Uint8Array; sha256: string }[] = [];
  let held = 0;
  const flush = async () => {
    if (!batch.length) return;
    const { missing } = await api("POST", "/api/share/check", { blobs: batch.map((f) => ({ sha256: f.sha256, size: f.data.length })) });
    for (const f of batch) {
      if (!missing.includes(f.sha256) || sent.has(f.sha256)) continue;
      const r = await fetch(`/api/share/blob/${f.sha256}`, { method: "PUT", credentials: "same-origin", headers: { "content-type": "application/octet-stream" }, body: f.data as BufferSource });
      if (!r.ok) throw new Error(`${f.path}: ${(await r.json().catch(() => ({}))).error ?? `HTTP ${r.status}`}`);
      sent.add(f.sha256);
    }
    batch = [];
    held = 0;
  };
  for (const f of o.files) {
    if (held && (f.size === undefined || held + f.size > limit)) await flush();
    const data = await f.read();
    const sha256 = hex(await crypto.subtle.digest("SHA-256", data as BufferSource));
    manifest.push({ path: f.path, sha256, size: data.length });
    if (held && held + data.length > limit) await flush();
    batch.push({ path: f.path, data, sha256 });
    held += data.length;
    done += f.size ?? data.length;
    progress(Math.min(done, total || done), total || done);
  }
  await flush();
  // (the byline as typed: none when empty)
  const body = o.kind === "private" ? { kind: o.kind, files: manifest } : { title: o.title, license: o.license || undefined, author: o.author?.trim() || undefined, files: manifest };
  // (a new share: its collection is made with this version, by this one request)
  if (o.id === null) await opts.beforeCommit?.();
  opts.sending?.(); // (from here on the server may have made it, whatever comes back)
  // (a new share: its own path, which a server from before this answers with 404, creating nothing)
  // (a new version refused with 404 is `gone` only if the share's own record says so too: the same 404 answers a share
  // that is another account's (a sign-in changed), which isn't deleted, and whose link is kept)
  const v = o.id === null
    ? await api("POST", "/api/share/first-upload", { ...body, attempt: o.attempt })
    : await api("POST", `/api/share/collections/${o.id}/versions`, body).catch(async (e) => { throw e?.status === 404 && (await recordGone(o.id!)) ? new AttemptError("gone") : e; });
  // (its status arrived and its text didn't: no answer, so never taken for a share without an address)
  // (a server that doesn't say so didn't take it as private)
  if (o.kind === "private" && v?.kind !== "private") throw new Error("the server didn't make a private link");
  if (![o.id ?? v?.collection, v?.version, v?.url, v?.frozen].every((x) => typeof x === "string" && x)) throw new Error(CUT);
  return { id: o.id ?? v.collection, version: v.version, url: new URL(v.url, location.href).href, frozen: new URL(v.frozen, location.href).href };
}
