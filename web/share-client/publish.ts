// A notebook published as its share (the old notebook page's upload, web/index.html): the first time under an attempt kept
// with the notebook and, before anything goes, on this device (sent.ts), so a try again after a lost answer, a crash or
// another device's save finds the share that request may have made, never makes a second one; after that, a new version at
// the same link.
import { SENT_MAX, type ShareSent } from "./sent";
import { AttemptError, uploadCollection, type LazyFile } from "./upload";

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
  setMeta: (m: { share_id?: string | null; share_attempt?: string | null }) => void;
  /** once what is shown is saved; rejects if it can't be */
  saved: () => Promise<unknown>;
}
export const GONE = "This notebook's link was deleted. Publish link makes a new one, at a new address.";
const NOT_SAVED = "this notebook couldn't be saved, so it isn't uploaded (a retry could otherwise share it twice)";
const ELSEWHERE = "this notebook's upload changed elsewhere meanwhile; upload again";
const isAttempt = (x: unknown): x is string => typeof x === "string" && /^[0-9a-f]{32}$/.test(x);

export async function publish(h: PublishHost, o: { files: LazyFile[]; title: string; license: string; author: string }, progress: (done: number, total: number) => void): Promise<{ url: string; again: boolean; frozen?: string; version?: string }> {
  const account = h.account();
  if (!account) throw new Error("sign in to upload");
  const record = async () => {
    const d = await h.stored().catch(() => null);
    if (!d || typeof d !== "object") throw new Error("this notebook's saved state couldn't be read, so nothing was uploaded; upload again");
    return { share_id: (d.share_id ?? null) as string | null, share_attempt: (d.share_attempt ?? null) as string | null };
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
      if ((await h.stored())?.share_id === id) await h.sent.drop(account, h.ref, g.attempt);
    } catch {}
  };
  const keep = async (attempt: string) => { h.setMeta({ share_attempt: attempt }); try { await h.saved(); } catch { throw new Error(NOT_SAVED); } };
  const prev: string | null = h.shown().share_id ?? null;
  let attempt: string | null = null, before = false; // (before: an earlier try of it is recorded, and may have made the share)
  if (prev) void settle(prev);
  else {
    // (kept with the notebook, and saved, before anything is read or sent)
    const own = h.shown().share_attempt;
    await keep((await sentAttempt())?.attempt ?? (isAttempt(own) ? own : [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("")));
    if (!h.here()) throw new Error("the notebook changed; upload again");
    // (what its store has is what this uses: a save made elsewhere, merged by this one or after it, may have put another
    //  attempt there, or a share)
    const kept = await record();
    if (kept.share_id) throw new Error("this notebook was shared from elsewhere meanwhile. Upload again to make a new version of that share.");
    if (!isAttempt(kept.share_attempt)) throw new Error(ELSEWHERE);
    // (one this device sent already comes first: its share may exist)
    const sent = await sentAttempt();
    attempt = sent?.attempt ?? kept.share_attempt;
    before = !!sent?.asked;
    if (kept.share_attempt !== attempt) {
      await keep(attempt);
      const again = await record();
      if (again.share_id || again.share_attempt !== attempt) throw new Error(ELSEWHERE);
    } else if (h.shown().share_attempt !== attempt) h.setMeta({ share_attempt: attempt });
  }
  let committing = false, sending = false;
  const recordTry = async (asked: boolean) => {
    const recorded = await h.sent.put(account, h.ref, attempt!, asked).catch(() => "failed");
    if (recorded === "full") throw new Error(`this browser has ${SENT_MAX} first uploads whose outcome it hasn't confirmed yet, so nothing was shared. Upload one of those notebooks again (that confirms it), then this one.`);
    if (recorded === "other") throw new Error("another upload of this notebook from this browser hasn't finished, so nothing was shared. Upload again: that continues it.");
    if (recorded !== "recorded") throw new Error("this browser couldn't record the upload, so nothing was shared; upload again");
  };
  // (its place is taken before the first byte goes: no room, nothing sent)
  if (!prev) await recordTry(false);
  /** Just before the request that makes the share: the notebook still has this attempt, and no share; and it's recorded. */
  const beforeCommit = async () => {
    const now = await record();
    if (!h.here() || now.share_id || now.share_attempt !== attempt) throw new Error("this notebook's share changed elsewhere while uploading; nothing was shared. Upload again.");
    await recordTry(true);
    committing = true;
  };
  let r: { id: string; url: string; frozen?: string; version?: string };
  try {
    r = await uploadCollection({ id: prev, attempt, title: o.title, license: o.license, author: o.author, files: o.files }, progress, { beforeCommit, sending: () => { sending = true; } });
  } catch (e) {
    // (not known what became of it (no answer, a 5xx): the attempt sent is the one kept, so a try again gets its share)
    if (committing && !(e instanceof AttemptError) && h.here() && !h.shown().share_id && h.shown().share_attempt !== attempt) {
      h.setMeta({ share_attempt: attempt });
      await h.saved().catch(() => {});
    }
    if (!(e instanceof AttemptError)) {
      const status = (e as { status?: number })?.status ?? 0, no = status >= 400 && status < 500 && status !== 408;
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
        h.setMeta({ share_id: null });
        await h.saved().catch(() => {});
      }
      throw Object.assign(new Error(GONE), { plain: true, settled: true });
    }
    if (e.kind === "used") {
      // (that share is the notebook's from now on; the record stays until it durably is)
      if (h.here()) { h.setMeta({ share_id: e.share!.id, share_attempt: null }); void settle(e.share!.id); }
      throw Object.assign(new Error("An earlier try of this notebook was published, with what it had then: its link is above. Nothing new was published now; publish again to make a new version of it."), { plain: true, settled: true });
    }
    // (this attempt's record, and only it, goes: its share is gone, so no try again could find one)
    await h.sent.drop(account, h.ref, attempt!);
    if (h.here()) h.setMeta({ share_attempt: null });
    throw Object.assign(new Error(GONE), { plain: true, settled: true });
  }
  if (h.here()) {
    h.setMeta({ share_id: r.id, share_attempt: null });
    void settle(r.id);
  }
  return { url: r.url, again: !!prev, frozen: r.frozen, version: r.version };
}
