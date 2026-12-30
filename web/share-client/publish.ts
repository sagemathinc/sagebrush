// A notebook published as its share (the old notebook page's upload, web/index.html): the first time under an attempt kept
// with the notebook and, before anything goes, on this device (sent.ts), so a try again after a lost answer, a crash or
// another device's save finds the share that request may have made, never makes a second one; after that, a new version at
// the same link.  A link is private or public (LinkKind) and stays what it was made as: the other kind is a new link, made
// as a first upload is, and the one it has goes on until the person ends it (share_before).
import { SENT_MAX, type ShareSent } from "./sent";
import { OTHER_KIND, uploadCollection, type AttemptError, type LazyFile, type LinkKind } from "./upload";

/** What a notebook keeps of its links. The kinds: "private", or none for a public one, as all were before there were two. */
export type ShareRecord = {
  share_id?: string | null; share_kind?: "private" | null;
  /** the try of a new one under way */
  share_attempt?: string | null; share_attempt_kind?: "private" | null;
  /** the links it had before this one, of which the person hasn't said yet whether they end */
  share_before?: { id: string; kind: LinkKind }[] | null;
};
/** `x` to keep: a link and a try always with their kind, said also where it's none, or a merge with what another device has keeps
 *  the kind of the one before; the links before it only where there are some, or were. */
const lean = (x: ShareRecord, was: any): ShareRecord => Object.fromEntries(Object.entries(x).filter(([k, v]) => k !== "share_before" || v !== null || was?.[k] != null));
const mark = (k: LinkKind) => (k === "private" ? k : null);
export const kindOf = (d: any): LinkKind => (d?.share_kind === "private" ? "private" : "public");
export interface PublishHost {
  /** the notebook: its record in this browser's files */
  ref: string;
  account: () => string | null;
  sent: ShareSent;
  /** whether the notebook this began with is still the one here, saved from here */
  here: () => boolean;
  /** it as it's shown, and as its store has it now (raw; throws if that can't be read) */
  shown: () => any;
  stored: () => Promise<any>;
  setMeta: (m: ShareRecord) => void;
  /** whether this browser has the key of link `id`: then it's a private one, whatever the notebook says of it */
  keyHere?: (id: string) => boolean;
  /** what makes a private link (private-publish.ts), loaded when one is asked for; rejects if it can't be */
  privately?: () => Promise<Pick<typeof import("./private-publish"), "publishPrivate">>;
  /** once what is shown is saved; rejects if it can't be */
  saved: () => Promise<unknown>;
}
export const GONE = "This notebook's link was deleted. Publish link makes a new one, at a new address.";
const NOT_SAVED = "this notebook couldn't be saved, so it isn't uploaded (a retry could otherwise share it twice)";
const RETIRED = "The link an earlier try made was deleted since. Nothing was published; press again to make a new one.";
const usedText = (made: LinkKind, asked: LinkKind) => made === asked
  ? "An earlier try of this notebook was published, with what it had then: its link is above. Nothing new was published now; publish again to make a new version of it."
  : `An earlier try of this notebook was published as a ${made} link, with what it had then: that link is above. No ${asked} link was made.`;
const KEYLESS = "An earlier try of this notebook was published as a private link, with what it had then, but its key isn't in this browser: it opens only for whoever has the whole link. Nothing new was published now.";
const ELSEWHERE = "this notebook's upload changed elsewhere meanwhile; upload again";
// (by its kind, never its class: the private part is a file of its own, with a class of its own)
const isAttemptError = (e: any): e is AttemptError => e?.kind === "used" || e?.kind === "retired" || e?.kind === "gone";
const isAttempt = (x: unknown): x is string => typeof x === "string" && /^[0-9a-f]{32}$/.test(x);

export async function publish(h: PublishHost, o: { files: LazyFile[]; title: string; license: string; author: string; /** what the link is to be (none: as the one it has, else public) */ kind?: LinkKind; /** a new link, in place of the one it has */ anew?: boolean }, progress: (done: number, total: number) => void): Promise<{ url: string; again: boolean; frozen?: string; version?: string; kind: LinkKind }> {
  const account = h.account();
  if (!account) throw new Error("sign in to upload");
  const had: string | null = h.shown().share_id ?? null, hadKind = had && h.keyHere?.(had) ? "private" : kindOf(h.shown()), prev = o.anew ? null : had, kind = o.kind ?? (had ? hadKind : "public");
  if (prev && kind !== hadKind) throw new Error("a link stays what it was made as");
  // (loaded before anything else: without it nothing goes, least of all as a public one)
  const sealed = kind === "private" ? await (async () => { if (!h.privately) throw new Error("this site has no private links"); return h.privately(); })() : null;
  const record = async () => {
    const d = await h.stored().catch(() => null);
    if (!d || typeof d !== "object") throw new Error("this notebook's saved state couldn't be read, so nothing was uploaded; upload again");
    return { share_id: (d.share_id ?? null) as string | null, share_attempt: (d.share_attempt ?? null) as string | null, share_attempt_kind: mark(d.share_attempt_kind) };
  };
  // (records that can't be read, or a row that can't be trusted, refuse the upload: a live one must never read as none)
  const sentAttempt = async () => {
    const g = await h.sent.get(account, h.ref).catch(() => null);
    if (g?.tag === "attempt") return g;
    if (g?.tag === "none") return null;
    throw new Error("this browser couldn't read its upload records, so nothing was shared; upload again");
  };
  // (the device's record goes only once share `id` is durably the notebook's; else a try again finds the share by it)
  const settle = async (id: string) => {
    try {
      const g = await h.sent.get(account, h.ref);
      if (g.tag !== "attempt") return;
      await h.saved();
      const d = await h.stored();
      if (d?.share_id === id && d.share_attempt !== g.attempt) await h.sent.drop(account, h.ref, g.attempt);
    } catch {}
  };
  const keep = async (attempt: string) => { h.setMeta(lean({ share_attempt: attempt, share_attempt_kind: mark(kind) }, h.shown())); try { await h.saved(); } catch { throw new Error(NOT_SAVED); } };
  // (the new one is the notebook's now: the one it had is kept in mind until the person says whether it ends)
  const now = (id: string, k: LinkKind) => {
    const was = h.shown(), before = (Array.isArray(was.share_before) ? was.share_before : []).filter((x: any) => x?.id !== id && x?.id !== had);
    h.setMeta(lean({ share_id: id, share_kind: mark(k), share_attempt: null, share_attempt_kind: null, share_before: had && had !== id ? [...before, { id: had, kind: hadKind }] : before.length ? before : null }, was));
  };
  let attempt: string | null = null, before = false; // (before: an earlier try of it is recorded, and may have made the share)
  let asPrivate = false; // (the notebook says that this try was a private one, before it says what this one is: made on another device, perhaps)
  if (prev) void settle(prev);
  else {
    // (kept with the notebook, and saved, before anything is read or sent)
    const own = h.shown().share_attempt, ownKind = h.shown().share_attempt_kind;
    const first = await sentAttempt();
    if (first?.asked && first.kind !== kind) throw Object.assign(new Error(`An earlier try may have made a ${first.kind} link: the site's answer didn't arrive. Nothing was sent now. Close this and open Share again to finish that one first.`), { plain: true });
    await keep(first?.attempt ?? (isAttempt(own) ? own : [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("")));
    if (!h.here()) throw new Error("the notebook changed; upload again");
    // (what its store has is what this uses: a save made elsewhere, merged by this one or after it, may have put another
    //  attempt there, or a share)
    const kept = await record();
    if (kept.share_id !== had) throw new Error("this notebook was shared from elsewhere meanwhile. Upload again to make a new version of that share.");
    if (!isAttempt(kept.share_attempt)) throw new Error(ELSEWHERE);
    // (one this device sent already comes first: its share may exist)
    const sent = await sentAttempt();
    attempt = sent?.attempt ?? kept.share_attempt;
    before = !!sent?.asked;
    asPrivate = ownKind === "private" && attempt === own;
    if (kept.share_attempt !== attempt || kept.share_attempt_kind !== mark(kind)) {
      await keep(attempt);
      const again = await record();
      if (again.share_id !== had || again.share_attempt !== attempt || again.share_attempt_kind !== mark(kind)) throw new Error(ELSEWHERE);
    } else if (h.shown().share_attempt !== attempt) h.setMeta(lean({ share_attempt: attempt, share_attempt_kind: mark(kind) }, h.shown()));
  }
  let committing = false, sending = false;
  const recordTry = async (asked: boolean) => {
    const recorded = await h.sent.put(account, h.ref, attempt!, asked, kind).catch(() => "failed");
    if (recorded === "full") throw new Error(`this browser has ${SENT_MAX} first uploads whose outcome it hasn't confirmed yet, so nothing was shared. Upload one of those notebooks again (that confirms it), then this one.`);
    if (recorded === "other") throw new Error("another upload of this notebook from this browser hasn't finished, so nothing was shared. Upload again: that continues it.");
    if (recorded !== "recorded") throw new Error("this browser couldn't record the upload, so nothing was shared; upload again");
  };
  // (its place is taken before the first byte goes: no room, nothing sent)
  if (!prev) await recordTry(false);
  /** Just before the request that makes the share: the notebook still has this attempt, and no share; and it's recorded. */
  const beforeCommit = async () => {
    const there = await record();
    if (!h.here() || there.share_id !== had || there.share_attempt !== attempt || there.share_attempt_kind !== mark(kind)) throw new Error("this notebook's share changed elsewhere while uploading; nothing was shared. Upload again.");
    await recordTry(true);
    committing = true;
  };
  let r: { id: string; url: string; frozen?: string; version?: string };
  try {
    const what = { id: prev, title: o.title, license: o.license, author: o.author, files: o.files }, on = { beforeCommit, sending: () => { sending = true; } };
    if (sealed) {
      const p = await sealed.publishPrivate({ ...what, account, ...(attempt ? { attempt } : {}) }, progress, on), u = new URL(p.url);
      r = { ...p, frozen: `${u.origin}${u.pathname}@${p.version.slice(0, 16)}${u.hash}` };
    } else r = await uploadCollection({ ...what, attempt: attempt ?? undefined }, progress, on);
  } catch (e) {
    // (not known what became of it (no answer, a 5xx): the attempt sent is the one kept, so a try again gets its share)
    if (committing && !isAttemptError(e) && h.here() && (h.shown().share_id ?? null) === had && h.shown().share_attempt !== attempt) {
      h.setMeta(lean({ share_attempt: attempt, share_attempt_kind: mark(kind) }, h.shown()));
      await h.saved().catch(() => {});
    }
    if (!isAttemptError(e)) {
      const status = (e as { status?: number })?.status ?? 0, code = (e as { code?: string })?.code;
      // (about the plan: said only once the server has looked for what this try made before, and found nothing)
      const plan = !!sealed && (code === "plan" || code === "unknown"), no = plan || (status >= 400 && status < 500 && status !== 408);
      if (plan) before = false;
      // (that a link is private is taken from the site; that one made as private here is public never is, or the next version
      //  would go readable on its word)
      if (code === "other_kind" && prev) {
        if (kind === "private") throw Object.assign(new Error(OTHER_KIND.public), { plain: true, settled: true, doubted: true });
        if (h.here() && h.shown().share_id === prev) { h.setMeta({ share_kind: "private" }); await h.saved().catch(() => {}); }
        throw Object.assign(new Error("This link is a private one, and stays that. Nothing was sent."), { plain: true, settled: true });
      }
      // (the server's plain no: it made nothing, so what was recorded for this try goes)
      if (no && committing && !before) await h.sent.drop(account, h.ref, attempt!);
      // (it never came to the request)
      else if (!prev && !sending) await h.sent.drop(account, h.ref, attempt!, true);
      // (`unsure`: this try, or one before it, may have reached it all the same)
      throw (sending && !no) || before ? Object.assign(e instanceof Error ? e : new Error(String(e)), { unsure: true }) : e;
    }
    // (its share deleted by its owner: the dead link is let go only if this notebook has exactly that one, here and in its
    //  store; nothing more is sent)
    if (e.kind === "gone") {
      const kept = await record().catch(() => null);
      if (prev && h.here() && h.shown().share_id === prev && kept?.share_id === prev) {
        h.setMeta(lean({ share_id: null, share_kind: null }, h.shown()));
        await h.saved().catch(() => {});
      }
      throw Object.assign(new Error(GONE), { plain: true, settled: true });
    }
    if (e.kind === "used") {
      // (that share is the notebook's from now on; the record stays until it durably is)
      // (sent as a private one, by this browser or as the notebook says, and public by the site's word alone: it stays private here)
      const { id, kind: is, key } = e.share!, doubted = is === "public" && ((!!sealed && before) || asPrivate), made: LinkKind = doubted ? "private" : is;
      if (h.here()) { now(id, made); void settle(id); }
      const keyless = made === "private" && !doubted && !(key ?? h.keyHere?.(id) ?? false);
      throw Object.assign(new Error(doubted ? OTHER_KIND.public : keyless ? KEYLESS : usedText(made, kind)), { plain: true, settled: true, doubted });
    }
    // (this attempt's record, and only it, goes: its share is gone, so no try again could find one)
    await h.sent.drop(account, h.ref, attempt!);
    if (h.here()) h.setMeta(lean({ share_attempt: null, share_attempt_kind: null }, h.shown()));
    throw Object.assign(new Error(had ? RETIRED : GONE), { plain: true, settled: true });
  }
  if (h.here()) {
    now(r.id, kind);
    void settle(r.id);
  }
  return { url: r.url, again: !!prev, frozen: r.frozen, version: r.version, kind };
}
