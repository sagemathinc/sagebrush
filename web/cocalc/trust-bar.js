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
import { Drafts, idbKv } from "./drafts.js";

/** Whether this page is the per-project CoCalc entry. */
export const isCocalcEntry = (doc = globalThis.document) => !!doc?.querySelector?.('meta[name="sagebrush-entry"][content="cocalc"]');

/** The bar's statement (plan §5), with the project's title and the account's name as given. */
export const trustText = (title, name) =>
  `Files in CoCalc project ${title} · signed in as ${name}. CoCalc can read these files; they are not end-to-end encrypted. ` +
  "Sagebrush keeps this notebook's edit history, including deleted text and what you ran, in the project's hidden folder " +
  ".local/share/sagebrush; anyone with access to this project can read it.";

// (a lapsed sign-in, by the wire's reason: what it means here, and whether Reconnect can help; any other reason, or
//  none, is taken as an ended sign-in)
const LAPSES = {
  SID_DEAD: { text: "Not saved to CoCalc: your CoCalc sign-in ended. Editing and running go on here.", reconnect: true },
  NOT_COLLABORATOR: { text: "Not saved to CoCalc: you are no longer a collaborator on this project.", reconnect: false },
  EXAM_MODE: { text: "Not saved to CoCalc: this project is in exam mode, so Sagebrush can't reach its files.", reconnect: false },
  ARCHIVED: { text: "Not saved to CoCalc: this project is archived. Restore the project in CoCalc, then reload this page.", reconnect: false },
};
/** What a lapse with this reason says, and whether Reconnect is offered. */
export const lapseFor = (reason) => LAPSES[reason] ?? LAPSES.SID_DEAD;

/**
 * @param o.session S2's session; o.store the open notebook's store (or null: nothing open, so nothing to push); o.drafts
 * the origin's drafts (with no store: the default, this origin's IndexedDB, web/cocalc/drafts.js); o.root
 * the element the bar goes in; o.doc the document (for createElement); o.path the open file's path in the project (for
 * Open in CoCalc); o.onSignedOut() once signed out
 * @returns {el, destroy()}
 */
export function trustBar({ session, store = null, drafts = null, root, doc = globalThis.document, path = "", onSignedOut = () => {} }) {
  const el = doc.createElement("div");
  el.className = "sb-trust-bar";
  el.setAttribute?.("role", "region");
  el.setAttribute?.("aria-label", "Sagebrush in CoCalc");
  const text = doc.createElement("span");
  text.textContent = trustText(String(session.project?.title ?? ""), String(session.account?.name ?? ""));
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
  const status = doc.createElement("span");
  status.className = "sb-trust-status";
  el.append(text, open, signOut, lapse, reconnect, status);
  root.append(el);

  let busy = false, gone = false;
  const showLapse = (reason) => {
    const l = lapseFor(reason);
    lapse.textContent = l.text;
    lapse.hidden = false;
    reconnect.hidden = !l.reconnect;
  };
  const hideLapse = () => { lapse.textContent = ""; lapse.hidden = true; reconnect.hidden = true; };
  // (a page opened with a dead session starts lapsed: read once now, as well as listening)
  if (session.lapsed) showLapse(session.lapseReason); else hideLapse();
  const offs = [
    session.on("authLapse", (e) => { if (!gone) showLapse(e?.reason); }),
    session.on("reconnected", () => { if (!gone) { hideLapse(); status.textContent = ""; } }),
  ];

  reconnect.onclick = () => {
    if (busy || gone) return undefined;
    busy = true;
    // (at once, inside the click: reauth opens a popup, which a later call would have blocked)
    const p = session.reauth();
    status.textContent = "Reconnecting in a CoCalc window…";
    return Promise.resolve(p).then(
      () => { if (!gone) { hideLapse(); status.textContent = ""; } },
      () => { if (!gone) status.textContent = "Not reconnected: the CoCalc window was closed or didn't sign you in."; },
    ).finally(() => { busy = false; });
  };

  signOut.onclick = async () => {
    if (busy || gone) return;
    busy = true;
    signOut.disabled = true;
    status.textContent = "Saving to CoCalc before signing out…";
    let cleared = false;
    try {
      if (store) {
        await store.push();
        await store.clearOrigin();
      } else {
        // (nothing open: the same clearing as store.clearOrigin, over the whole origin's drafts)
        const d = drafts ?? new Drafts({ kv: idbKv(), project: session.projectId, path: "", tab: "" });
        const placement = session.placementRevision?.();
        const unconfirmed = () => Object.assign(new Error("a copy kept on this computer isn't confirmed in CoCalc yet"), { code: "UNCONFIRMED_RECOVERY" });
        if (await d.unconfirmed(placement)) throw unconfirmed();
        if ((await d.clearAll(placement)) > 0) throw unconfirmed();
      }
      cleared = true;
      await session.signOut();
      status.textContent = "Signed out of Sagebrush on this computer. Your files stay in CoCalc.";
      signOut.hidden = true;
      reconnect.hidden = true;
      onSignedOut();
    } catch (e) {
      const why = e?.code === "UNSYNCED" ? "not everything is saved to CoCalc yet" : String(e?.message ?? e).slice(0, 300);
      const left = cleared ? "This computer's drafts were cleared; try again to finish." : e?.code === "UNCONFIRMED_RECOVERY" ? "Copies not yet confirmed in CoCalc were kept: open that notebook (or download it) and try again." : "Nothing was cleared.";
      status.textContent = `Not signed out: ${why}. ${left}`;
      signOut.disabled = false;
    } finally {
      busy = false;
    }
  };

  return {
    el,
    destroy() { gone = true; for (const off of offs) off?.(); el.remove?.(); },
  };
}
