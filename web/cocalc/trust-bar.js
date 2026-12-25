// S5's trust bar: the per-project CoCalc entry's always-shown bar (plan v3.25 §5 "Trust bar", §2.5 re-auth, "Sign out of
// Sagebrush"), on the notebook page only when it is the entry (web/cocalc-entry.mts writes <meta name="sagebrush-entry"
// content="cocalc"> into it). It says whose files these are and who can read them, links back to CoCalc, signs out of
// Sagebrush on this origin, and shows a lapsed sign-in with what can be done about it.
//
//   session = S2's client (web/cocalc/session.js; its fake, web/cocalc/fake-session.js): project.title, account.name,
//             cocalcUrl(path), signOut(), reauth(), lapsed, lapseReason, on("authLapse" | "reconnected", cb) -> off
//   store   = the open notebook's CocalcProjectStore (web/cocalc/store.js): unsynced(), push(), clearOrigin()
//
// Sign out pushes first, then clears this origin's drafts, recovery copies and local history (store.clearOrigin, which
// refuses while anything is unsynced or a copy isn't confirmed), and only then drops the session's token
// (session.signOut): nothing unsaved is ever lost to it, and a refusal before the drafts are cleared leaves everything
// as it was, with the reason shown. With no notebook open (no store) it still clears the origin, over the same drafts
// database and with the same refusals (Drafts.unconfirmed, then clearAll): earlier notebooks and other tabs leave
// entries there, and a shared computer's next user must not find them (the #5951 security review). Reconnect calls session.reauth() at once in
// its click handler, as its popup needs. Every text shown is set as text (textContent), never as HTML: the project's
// title and the account's name come from CoCalc, a service's error message from the wire.
//
// When the sign-in can't come back (no longer a collaborator, exam mode, an archived project), Sign out can't save
// first, so it would refuse for good and leave this origin's drafts and history on a shared computer. For those
// lapses the bar offers Download (the page's own, o.onDownload) and "Sign out and discard what isn't saved", which
// asks once more, then deletes every draft and copy in this origin, unconfirmed ones included, the local history, and
// the session (#5969). Notebooks kept only in this browser's own workspace are never touched, and the bar says so.
import { ENTRY_WRITES } from "./entry-boot.js";
import { Drafts, idbKv } from "./drafts.js";
import { holdHistories, othersSaved, sealHistories } from "./history-recorder.js";
import { readUnsavedHistories } from "../notebook/stores.js";

/** Whether this page is the per-project CoCalc entry. */
export const isCocalcEntry = (doc = globalThis.document) => !!doc?.querySelector?.('meta[name="sagebrush-entry"][content="cocalc"]');

/** The bar's statement (plan §5), with the project's title and the account's name as given. Where the edit history is
 *  kept is said as it is: in this browser until the history is kept in the project (`historyInProject`, the plan's
 *  wording then), so the bar never says the project holds what it doesn't yet. */
export const trustText = (title, name, { historyInProject = false } = {}) =>
  `Files in CoCalc project ${title} · signed in as ${name}. CoCalc can read these files; they are not end-to-end encrypted. ` +
  (historyInProject
    ? "Sagebrush keeps this notebook's edit history, including deleted text and what you ran, in the project's hidden folder " +
      ".local/share/sagebrush; anyone with access to this project can read it."
    : "Sagebrush keeps this notebook's edit history, including deleted text and what you ran, in this browser on this " +
      "computer, where anyone using this browser can read it; Sign out of Sagebrush deletes it.");

// (a lapsed sign-in, by the wire's reason: what it means here, and whether Reconnect can help; any other reason, or
//  none, is taken as an ended sign-in. An archived project comes as ARCHIVED, or as the service's PROJECT_ARCHIVED)
const ARCHIVED = { text: "Not saved to CoCalc: this project is archived. Restore the project in CoCalc, then reload this page.", reconnect: false };
const LAPSES = Object.freeze({
  SID_DEAD: { text: "Not saved to CoCalc: your CoCalc sign-in ended. Editing and running go on here.", runOnlyText: "Not saved to CoCalc: your CoCalc sign-in ended. Running goes on here.", reconnect: true },
  NOT_COLLABORATOR: { text: "Not saved to CoCalc: you are no longer a collaborator on this project.", reconnect: false },
  EXAM_MODE: { text: "Not saved to CoCalc: this project is in exam mode, so Sagebrush can't reach its files.", reconnect: false },
  ARCHIVED,
  PROJECT_ARCHIVED: ARCHIVED,
});
/** What a lapse with this reason says, and whether Reconnect is offered (only the table's own keys: never an inherited
 *  property such as "constructor"). */
export const lapseFor = (reason) => (typeof reason === "string" && Object.hasOwn(LAPSES, reason) ? LAPSES[reason] : LAPSES.SID_DEAD);

/** This origin's local edit history (web/notebook/stores.js openHistoryDb, and a board's): sign-out deletes it. The
 *  workspace's own databases are not touched: a notebook kept only on this computer would be lost with them. */
export const LOCAL_HISTORY_DBS = ["sagebrush-history", "sagebrush-board-history"];
/** How long sign-out waits for another tab to let go of the local history before it refuses (ms). */
export const LOCAL_HISTORY_WAIT_MS = 5000;
/** Delete the local history databases: resolves once all are gone; rejects LOCAL_HISTORY_FAILED on an error, or
 *  LOCAL_HISTORY_BUSY if they aren't all gone after `ms` (another tab holding one: its deletion goes on once that tab
 *  lets go). A BUSY refusal carries `late`, a promise of how the deletions still asked for end ("deleted" or
 *  "failed"), so the page can correct what it said when one fails after the wait (#6698's review). */
export function deleteLocalHistory(idb = globalThis.indexedDB, names = LOCAL_HISTORY_DBS, ms = LOCAL_HISTORY_WAIT_MS) {
  if (!idb) return Promise.resolve();
  // (each deletion's own end, however long it takes: it stays asked for after the wait)
  const ends = names.map((name) => new Promise((resolve) => {
    // (a request the browser refuses outright (a storage-denied context) has failed, said at once as before)
    let r;
    try { r = idb.deleteDatabase(name); } catch { resolve("failed"); return; }
    r.onsuccess = () => resolve("deleted");
    r.onerror = () => resolve("failed");
  }));
  // (the deletions' end as a whole: "failed" as soon as any one fails, whatever the others are still waiting on;
  //  "deleted" once all are gone, #6698's review)
  const late = new Promise((resolve) => {
    let gone = 0;
    for (const e of ends) e.then((r) => { if (r === "failed") resolve("failed"); else if (++gone === ends.length) resolve("deleted"); });
  });
  return new Promise((resolve, reject) => {
    // (the wait runs from the request, not from a "blocked" event: a tab the browser froze (asleep in the background)
    //  holds its connection without ever answering, and the browser may never say "blocked", #6461)
    // (said as what is known: the deletion hasn't finished within the wait. Most often another tab holds the history
    //  open, but a deletion that is merely slow ends here too, #6506)
    const timer = setTimeout(() => reject(Object.assign(new Error("this computer's history isn't deleted yet (another Sagebrush tab of this project may still have it open)"), { code: "LOCAL_HISTORY_BUSY", late })), ms);
    const failed = () => { clearTimeout(timer); reject(Object.assign(new Error("this computer's Sagebrush history couldn't be deleted"), { code: "LOCAL_HISTORY_FAILED" })); };
    // (an error within the wait is said at once, whatever the other deletions are doing)
    for (const e of ends) e.then((r) => { if (r === "failed") failed(); });
    late.then((r) => { if (r === "deleted") { clearTimeout(timer); resolve(); } });
  });
}

const fault = (code, message) => Object.assign(new Error(message), { code });
// (a refusal for history still held open: what happens next, as far as it can be known, #6698)
// (`done`: what happened to this computer's drafts, "cleared" by a sign-out or "discarded" by a confirmed discard, #6711)
const historyPending = (done) => `This computer's drafts were ${done}. Its history will finish deleting once no other tab has it open (keep this tab open, or try again to finish).`;
const historyFailedLate = (done) => `Not signed out: this computer's Sagebrush history couldn't be deleted. This computer's drafts were ${done}; try again to finish.`;
const EDITS_WAIT_MS = 3000;
const DISCARD_LABEL = "Sign out and discard what isn't saved";
const DISCARD_CONFIRM = "Click again to discard: changes not saved to CoCalc are lost";
const SIGNED_OUT_ELSEWHERE = "Signed out of Sagebrush in another tab of this project. Your files stay in CoCalc.";
const HOLDING = "Another tab of this project is signing out, which clears this browser's edit history. Saving this tab's to the project: keep this tab open.";
const STOPPED = " Reload this page to go on recording edit history.";
const HELD = "Another tab of this project cleared this browser's edit history while signing out. This tab's is in the project." + STOPPED;
const SIGNED_OUT = "Signed out of Sagebrush on this computer. Your files stay in CoCalc; notebooks kept only in this browser's own workspace stay on this computer.";

/**
 * @param o.session S2's session; o.store the open notebook's store (or null: nothing open, so nothing to push); o.drafts
 * the origin's drafts (with no store: the default, this origin's IndexedDB, web/cocalc/drafts.js); o.clearLocal() the
 * local history's deletion (default deleteLocalHistory); o.root the element the bar goes in; o.doc the document (for
 * createElement); o.path the open file's path in the project (for Open in CoCalc); o.onSignedOut() once signed out;
 * o.files the project's files where history is kept in the project (none: sign-out looks for no other notebook's), and
 * o.localHistory() what this browser alone may have of it;
 * o.onDownload() the open notebook's download (offered with the discard path; none: not offered)
 * @returns {el, destroy()}
 */
export function trustBar({ session, store = null, drafts = null, clearLocal = () => deleteLocalHistory(), root, doc = globalThis.document, path = "", onSignedOut = () => {}, onDownload = null, flushEdits = null, lockEdits = () => {}, shared = null, historyInProject = false, files = null, localHistory = readUnsavedHistories }) {
  const el = doc.createElement("div");
  el.className = "sb-trust-bar";
  el.setAttribute?.("role", "region");
  el.setAttribute?.("aria-label", "Sagebrush in CoCalc");
  const text = doc.createElement("span");
  const noticeKey = "sb-cocalc-input-notice-v1";
  let checked = false, student = "";
  const setHistory = (inProject, notice) => {
    // This entry has a project origin of its own. If storage is unavailable,
    // show the notice again on the next open. Keep it through status updates.
    // (it is shown before the history has opened; only then does it count as shown)
    if (!inProject) { student = ""; checked = false; }
    if (inProject && store?.inputJournal && !checked) {
      checked = true;
      if (!shared?.getItem(noticeKey)) {
        student = " Sagebrush records your edit history, including how and when text was typed or pasted. Your instructor can see it." +
          " It's kept in this project's hidden folder .local/share/sagebrush, readable by anyone with access to the project." +
          " CoCalc's own TimeTravel separately keeps the edits made in CoCalc.";
      }
    }
    text.textContent = trustText(String(session.project?.title ?? ""), String(session.account?.name ?? ""), { historyInProject: inProject })
      + student + (notice ? " " + notice : "");
    if (student && store?.recorder) shared?.setItem(noticeKey, "1");
  };
  setHistory(historyInProject);
  const open = doc.createElement("a");
  open.textContent = "Open in CoCalc";
  open.href = session.cocalcUrl(path);
  open.target = "_blank";
  open.rel = "noopener noreferrer";
  const signOut = doc.createElement("button");
  signOut.textContent = "Sign out of Sagebrush";
  const lapse = doc.createElement("span");
  lapse.className = "sb-trust-lapse";
  const reconnect = doc.createElement("button");
  reconnect.textContent = "Reconnect";
  const download = doc.createElement("button");
  download.textContent = "Download this notebook";
  const discard = doc.createElement("button");
  discard.textContent = DISCARD_LABEL;
  const status = doc.createElement("span");
  status.className = "sb-trust-status";
  el.append(text, open, signOut, lapse, reconnect, download, discard, status);
  root.append(el);

  const others = files ? { files, local: localHistory } : {};
  // (each button its own flag: a sign-out waiting on a save never keeps Reconnect from working)
  let signingOut = false, reconnecting = false, gone = false, lapsed = false, signedOut = false;
  // (signed out by another tab of the project: set at once on its event, before signedOutElsewhere's own wait)
  let outElsewhere = false;
  // (a lapse during a sign-out ends that attempt at once: a save the lapse stopped never settles otherwise)
  let lapseDuringSignOut = null;
  // (each lapse shown has its own number: a Reconnect that started before a newer lapse never hides that one)
  let lapseGen = 0;
  const showLapse = (reason) => {
    const l = lapseFor(reason);
    lapsed = true;
    lapseGen++;
    // (a file that can't be written here has its edits locked (store.runOnly, #6276): only running is said to go on)
    lapse.textContent = (store?.runOnly && l.runOnlyText) || l.text;
    lapse.hidden = false;
    reconnect.hidden = !l.reconnect;
    // (whether or not it can come back: Download and discard are offered beside Reconnect, never Reconnect alone, so
    //  edits that can't be saved meanwhile always have a way out that keeps or drops them as chosen)
    discard.hidden = false;
    download.hidden = !onDownload;
    disarm();
  };
  // (sign-out refused over edits that aren't saved: Download, and Sign out and discard (asked twice), offered)
  const offerDiscard = (lapsedNow = false) => {
    const readOnly = store?.refusedDoc != null;
    status.textContent = lapsedNow
      ? "Not signed out: your CoCalc sign-in lapsed, and this notebook has changes not saved to CoCalc. Reconnect, or Download it to keep them, or sign out and discard them. Nothing was cleared."
      : readOnly
      ? "Not signed out: this notebook has changes that can't be saved to CoCalc, because it is read-only here. Download it to keep them, or sign out and discard them. Nothing was cleared."
      : "Not signed out: this notebook has changes not saved to CoCalc yet. Download it to keep them, or sign out and discard them. Nothing was cleared.";
    discard.hidden = false;
    download.hidden = !onDownload;
    disarm();
  };
  // (the page's editor flushed (its autosave run now) and waited for: true if something in it isn't saved, refused or
  //  not answered within EDITS_WAIT_MS (a save that can't land, a lapse while it waits))
  // (the page's editor locked from a sign-out's click until it is refused (unlocked) or done (the page goes): an
  //  edit typed while sign-out runs is never silently lost)
  const lock = (on) => { try { lockEdits(on); } catch {} };
  const editsPending = async () => {
    if (!flushEdits) return false;
    let timer;
    try {
      await Promise.race([Promise.resolve().then(flushEdits), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("not answered")), EDITS_WAIT_MS); })]);
      return false;
    } catch { return true; } finally { clearTimeout(timer); }
  };
  const hideLapse = () => { lapsed = false; lapse.textContent = ""; lapse.hidden = true; reconnect.hidden = true; discard.hidden = true; download.hidden = true; disarm(); };
  // (discarding asks once more: the first click arms it, the second discards)
  let armed = false;
  function disarm() { armed = false; discard.textContent = DISCARD_LABEL; }
  // (a page opened with a dead session starts lapsed: read once now, as well as listening)
  if (session.lapsed) showLapse(session.lapseReason); else hideLapse();
  const offs = [
    // (after a done sign-out the session's events change nothing: the bar stays signed out)
    session.on("authLapse", (e) => { if (!gone && !signedOut) { showLapse(e?.reason); lapseDuringSignOut?.(e?.reason); } }),
    session.on("reconnected", () => { if (!gone && !signedOut) { hideLapse(); status.textContent = ""; } }),
    // (signed out by another of the project's tabs, #6318: this tab is signed out too. Its notebook goes, as its own
    //  sign-out's does, unless it has edits not saved, which are kept, the editor locked, with Download and the
    //  confirmed discard offered: never lost to another tab's sign-out)
    //  (a sign-out under way here ends at once, its session gone: that tab has deleted the local history and its own
    //  account's drafts. Another account's sign-out ends this one too when storage couldn't record whose it was; this
    //  account's drafts then stay, as when no sign-out was under way here)
    session.on("signedOut", (e) => { if (e?.elsewhere) { outElsewhere = true; void signedOutElsewhere(); lapseDuringSignOut?.(); } }),
  ];
  async function signedOutElsewhere() {
    if (gone || signedOut) return;
    lock(true);
    if (store?.historyReady) store.detachHistory();
    const unsaved = (await editsPending()) || !!store?.unsynced?.();
    if (gone || signedOut) return;
    signOut.hidden = true; reconnect.hidden = true; lapse.hidden = true;
    if (unsaved) {
      status.textContent = "Signed out of Sagebrush in another tab of this project. This notebook has changes not saved to CoCalc: Download it to keep them, or discard them.";
      discard.hidden = false;
      download.hidden = !onDownload;
      disarm();
      return;
    }
    signedOut = true;
    try { store?.close?.(); } catch {}
    status.textContent = SIGNED_OUT_ELSEWHERE;
    for (const b of [download, discard]) b.hidden = true;
    try { onSignedOut(); } catch {}
  }

  download.onclick = () => { if (!gone && onDownload) onDownload(); };
  // (each sign-out attempt's number, a discard's included: a late outcome of an earlier attempt never speaks over a
  //  later one's status)
  let attempts = 0;
  // (said by a refusal once this browser's history is gone: TimeTravel here has nowhere to keep more)
  let stopped = "";
  discard.onclick = async () => {
    if (signingOut || gone || signedOut || discard.hidden) return;
    if (!armed) { armed = true; discard.textContent = DISCARD_CONFIRM; return; }
    signingOut = true;
    discard.disabled = true;
    lock(true);
    const attempt = ++attempts, outBefore = outElsewhere;
    status.textContent = "Discarding what isn't saved and signing out…";
    const d = store?.drafts ?? drafts ?? new Drafts({ kv: idbKv(), project: session.projectId, path: "", tab: "", account: session.account?.account_id });
    // (how far it got, for what the refusal says, #6711: "start" discarded nothing; "discard" may have discarded some;
    //  "discarded" discarded every stored draft)
    let ended = false, stage = "start";
    try {
      // Save any history still in memory before the confirmed discard, that of notebooks left earlier included.
      if (!session.lapsed && session.caps?.write !== false) await sealHistories(session, store, others);
      // A timed-out seal may still be preparing a write, or history may open during cleanup.
      if (store?.writes) store.discardingHistory = true;
      // (the session marker first (web/cocalc/drafts.js): from then on no tab of this project keeps a draft, not even
      //  an autosave already queued, so the one scan after it finds every draft there is; nothing after the session
      //  goes touches this computer's storage, so a done sign-out is never reported as not done)
      await d.endSession();
      ended = true;
      stage = "discard";
      await d.discardAll();
      stage = "discarded";
      await clearLocal();
      // (the open notebook's unsaved edits, as chosen: dropped, so its store no longer counts them)
      store?.discardUnsaved?.();
      await session.signOut();
      // (the notebook's store closed with the session: a read still out is discarded, never shown)
      try { store?.close?.(); } catch {}
    } catch (e) {
      // (the drafts said discarded only if none is left before they may be kept again: another tab's refused discard
      //  may have put the marker back and kept a draft while this one's scan ran, #11116's review)
      if (stage === "discarded" && !gone) {
        try { if ((await d.remaining()) > 0) stage = "discard"; } catch { stage = "discard"; }
      }
      // (signed out by another tab meanwhile: that sign-out stands, as signedOutElsewhere says it; the marker, its
      //  record, is not put back, the editor stays locked and the status is its, #11116's round-2 review. Only the
      //  discard is enabled again, for when this tab keeps edits not saved)
      if (outElsewhere && !outBefore) { discard.disabled = false; return; }
      // (not signed out: drafts may be kept again, and the editor edited again, as before)
      if (store?.writes) store.discardingHistory = false;
      if (ended) d.startSession().catch(() => {});
      lock(false);
      if (!gone) {
        const left = stage === "start" ? " Nothing was discarded; try again."
          : stage === "discard" ? " Some of this computer's drafts may have been discarded; try again."
          : e?.code === "LOCAL_HISTORY_BUSY" ? ` ${historyPending("discarded")}`
          : " This computer's drafts were discarded; try again to finish.";
        status.textContent = `Not signed out: ${String(e?.message ?? e).slice(0, 300)}.${left}${stopped}`;
        // (the history's deletion still asked for: a late failure corrects what was said, as for a sign-out, #6737)
        if (stage === "discarded" && e?.code === "LOCAL_HISTORY_BUSY" && e.late?.then) {
          const said = status.textContent;
          e.late.then((r) => { if (r === "failed" && attempt === attempts && status.textContent === said) status.textContent = historyFailedLate("discarded"); }, () => {});
        }
        discard.disabled = false;
        disarm();
      }
      return;
    } finally {
      signingOut = false;
    }
    // (or signed out by another tab meanwhile, and already said so)
    if (gone || signedOut) return;
    signedOut = true;
    status.textContent = SIGNED_OUT;
    for (const b of [signOut, reconnect, download, discard]) b.hidden = true;
    try { onSignedOut(); } catch {}
  };

  reconnect.onclick = () => {
    if (reconnecting || gone || signedOut) return undefined;
    reconnecting = true;
    const gen = lapseGen;
    // (at once, inside the click: reauth opens a popup, which a later call would have blocked; one that throws at
    //  once (a popup blocked) is refused as one that rejects, so the bar says so and Reconnect works again, #5957)
    let p;
    try { p = session.reauth(); } catch (e) { p = Promise.reject(e); }
    status.textContent = "Reconnecting in a CoCalc window…";
    return Promise.resolve(p).then(
      () => { if (!gone && !signedOut && gen === lapseGen) { hideLapse(); status.textContent = ""; } },
      () => { if (!gone) status.textContent = "Not reconnected: the CoCalc window was closed or didn't sign you in."; },
    ).finally(() => { reconnecting = false; });
  };

  signOut.onclick = async () => {
    // (signed out by another tab: signedOutElsewhere is taking the notebook away)
    if (signingOut || gone || outElsewhere) return;
    // (nothing can be saved while the sign-in is lapsed: refused, so the user reconnects first, or, with edits not
    //  saved (typed just now, autosave still to run, included), downloads or discards them)
    if (lapsed) {
      signingOut = discard.disabled = true;
      lock(true);
      const unsaved = await editsPending().finally(() => { signingOut = discard.disabled = false; });
      if (outElsewhere) return;
      lock(false);
      if (gone) return;
      if (unsaved || store?.unsynced?.()) offerDiscard(true);
      else status.textContent = "Not signed out: reconnect first, so what's here can be saved to CoCalc. Nothing was cleared.";
      return;
    }
    // (the discard, offered by an earlier attempt, waits for this one)
    signingOut = discard.disabled = true;
    signOut.disabled = true;
    lock(true);
    const attempt = ++attempts;
    status.textContent = "Saving to CoCalc before signing out…";
    // (how far it got, for what the refusal says: "save" and "check" cleared nothing; "clear" may have cleared some)
    let stage = "save";
    const placement = () => store?.placement?.() ?? session.placementRevision?.();
    const unconfirmed = () => fault("UNCONFIRMED_RECOVERY", "a copy kept on this computer isn't confirmed in CoCalc yet");
    const unsaved = () => fault("UNSYNCED", "not everything is saved to CoCalc yet");
    // (every step before the session goes is raced with a lapse: the attempt is refused, never left waiting)
    const lapsedNow = new Promise((_, reject) => {
      lapseDuringSignOut = () => reject(fault("AUTH_LAPSED", "your CoCalc sign-in lapsed while saving"));
    });
    lapsedNow.catch(() => {});
    const step = (p) => Promise.race([p, lapsedNow]);
    let d = store?.drafts ?? null, ended = false, pendingEdits = false;
    try {
      // (the editor's own unsaved edits first, an autosave still to run included: flushed, and if they can't be saved
      //  (read-only here, say), sign-out is refused with the way out offered, before anything else is decided)
      if (await step(editsPending())) { pendingEdits = true; throw fault("UNSYNCED", "not everything is saved to CoCalc yet"); }
      if (store) await step(store.push());
      // (the open notebook's history and, within the same limits, that of notebooks left earlier or never opened)
      await step(sealHistories(session, store, { strict: true, ...others }));
      if (outElsewhere) return;
      if (store) {
        stage = "clear";
        await step(store.clearOrigin());
      } else {
        // (nothing open: the same clearing as store.clearOrigin, over the whole origin's drafts)
        d = drafts ?? new Drafts({ clearPlaceholders: ENTRY_WRITES, kv: idbKv(), project: session.projectId, path: "", tab: "", account: session.account?.account_id });
        stage = "check";
        if (await step(d.unconfirmed(placement()))) throw unconfirmed();
        stage = "clear";
        if ((await step(d.clearAll(placement()))) > 0) throw unconfirmed();
      }
      stage = "cleared";
      // (checked again after the clearing: an edit typed meanwhile, or a draft another tab kept since the keys were
      //  read, refuses sign-out; the edit stays in the page and saves as usual)
      if (store?.unsynced()) throw unsaved();
      if (d && (await step(d.unconfirmed(placement())))) throw unconfirmed();
      // (looked at again right before it goes: another tab may have made a version since, and be closed by now)
      if (others.local) await step(sealHistories(session, store, { strict: true, ...others }));
      if (outElsewhere) return;
      const asked = performance.now();
      await step(clearLocal());
      // (another tab's versions, if that deletion left it the only one with them, within what is left of the same wait)
      if (files) await step(othersSaved(session, Math.max(1000, LOCAL_HISTORY_WAIT_MS - (performance.now() - asked))));
      // (the session marker goes before the last check (web/cocalc/drafts.js): no tab keeps a draft after it, so what
      //  the check finds is all there is; refused, the marker comes back)
      if (d) { await step(d.endSession()); ended = true; }
      // (and once more after the history went, the last check before the session: a draft another tab kept while it
      //  waited, or an edit, refuses sign-out with both kept)
      if (store?.unsynced()) throw unsaved();
      if (d && (await step(d.unconfirmed(placement())))) throw unconfirmed();
      if (outElsewhere) return;
      await session.signOut();
      // (the notebook's store closed with the session: a read still out is discarded, never shown, no check scheduled)
      try { store?.close?.(); } catch {}
    } catch (e) {
      // (signed out by another tab meanwhile: that sign-out stands, as signedOutElsewhere says it; the marker, its
      //  record, is not put back and the editor stays locked, as for a discard)
      if (outElsewhere) return;
      if (ended) d.startSession().catch(() => {});
      lock(false);
      if (!gone) {
        const why = e?.code === "UNSYNCED" ? "not everything is saved to CoCalc yet" : String(e?.message ?? e).slice(0, 300);
        const kept = e?.code === "UNCONFIRMED_RECOVERY" ? " Copies not yet confirmed in CoCalc were kept: open that notebook (or download it) and try again." : "";
        const left = stage === "save" || stage === "check" || (stage === "clear" && e?.code === "UNSYNCED") ? " Nothing was cleared."
          : stage === "clear" ? (kept ? "" : " Some of this computer's drafts may have been cleared; the rest were kept.")
          : e?.code === "LOCAL_HISTORY_BUSY" ? ` ${historyPending("cleared")}`
          : e?.code === "HISTORY_UNSAVED" ? " This computer's drafts were cleared."
          : " This computer's drafts were cleared; try again to finish.";
        status.textContent = `Not signed out: ${why}.${kept}${left}${stopped}`;
        // (the deletion still asked for: if it fails after all, what was said is corrected, unless the status has
        //  moved on since, a new attempt's)
        if (e?.code === "LOCAL_HISTORY_BUSY" && e.late?.then) {
          const said = status.textContent;
          e.late.then((r) => { if (r === "failed" && attempt === attempts && status.textContent === said) status.textContent = historyFailedLate("cleared"); }, () => {});
        }
        signOut.disabled = false;
        if (e?.code === "HISTORY_UNSAVED") {
          status.textContent += " Try again, or sign out and discard unsaved history.";
          discard.hidden = false;
          disarm();
        }
        // (the open notebook has edits that aren't saved (read-only here, they can't be): the way out is to download
        //  them, or to sign out and discard them, confirmed; else nothing changes and the edits stay)
        if (stage === "save" && e?.code !== "AUTH_LAPSED" && (pendingEdits || ((e?.code === "UNSYNCED" || store?.refusedDoc != null) && store?.unsynced?.()))) offerDiscard();
      }
      return;
    } finally {
      signingOut = discard.disabled = false;
      lapseDuringSignOut = null;
    }
    if (gone) return;
    signedOut = true;
    status.textContent = SIGNED_OUT;
    for (const b of [signOut, reconnect, download, discard]) b.hidden = true;
    // (the page's own follow-up: its failure never turns a done sign-out into "not signed out")
    try { onSignedOut(); } catch {}
  };

  // (the sign-out under way, whichever button started it, until it is done or refused)
  let leaving = null;
  for (const b of [signOut, discard]) {
    const run = b.onclick;
    b.onclick = () => {
      const p = run();
      if (signingOut && !leaving) leaving = Promise.resolve(p).catch(() => {}).finally(() => { leaving = null; });
      return p;
    };
  }

  return {
    el, setHistory,
    /** The sign-out under way, as a promise of its end (done or refused), or null. */
    signingOut: () => leaving,
    /** The page's current document: its project path (Open in CoCalc goes to that file), or "" for a document not
     *  from the project (Open in CoCalc goes to the project). */
    setPath(p) { open.href = session.cocalcUrl(typeof p === "string" ? p : ""); },
    /** This browser's history is about to be deleted by another tab's sign-out: null where none is kept in the project,
     *  else a promise of when the database may be let go of (holdHistories). */
    holdHistory() {
      if (!files) return null;
      // (a sign-out of this tab's own, whose deletion this may be, says how it ends itself)
      if (signingOut) stopped = STOPPED;
      return holdHistories(session, store, (saved) => { if (!signingOut) status.textContent = saved ? HELD : HOLDING; });
    },
    destroy() { gone = true; for (const off of offs) off?.(); el.remove?.(); },
  };
}
