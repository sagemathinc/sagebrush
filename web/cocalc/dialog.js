// S3: the "changed on disk" dialog for a notebook opened from a cocalc.ai project (the plan's William rule, Dec 5:
// standard editor behaviour, Overwrite / Reload / Cancel, no automatic merges; the document-layer annex §1.7).
//
// The store (web/cocalc/store.js) reports state "diskChanged" with the disk's document; the notebook emits
// "diskChanged" when a save is answered that way.  This shows one dialog per file:
//   Overwrite      the open notebook is written over the disk version just read (a third change asks again)
//   Reload         the disk version replaces what's here (the notebook applies it as a replace)
//   Cancel         keep editing; saving is held, and a bar with the same choices stays
//   Save as copy…  the open notebook goes into a new file beside this one; the page opens that
// Every text shown is set as text (textContent), never as HTML: store problems can carry a service's message.

const MESSAGES = {
  changed: "This file changed on disk since you opened it.",
  host: "The file in the project isn't the version you last saved here (the project was moved or restored).",
  unreadable: "The file on disk can't be read as a notebook (changed in another program?).",
  refused: "You made changes here while this file couldn't be opened. It can be read again now.",
  missing: "This file was deleted or renamed in CoCalc. Save as copy keeps your changes.",
  unknown: "This file changed on disk. Checking it again in the project: Reload and Overwrite come back once it's read.",
};

/**
 * @param o.store the CocalcProjectStore; o.notebook {snapshot(), applyRemote(doc, keepLocal)}; o.root the element the
 * dialog goes in; o.doc the document (for createElement); o.onCopy(path) when a copy was made; o.onClose() once closed
 * @returns {close()} (it also closes itself once answered)
 */
export function diskChangedDialog({ store, notebook, root, doc = globalThis.document, onCopy = () => {}, onClose = () => {} }) {
  const box = doc.createElement("div");
  box.className = "sb-disk-changed";
  box.setAttribute?.("role", "alertdialog");
  const text = doc.createElement("p");
  const detail = doc.createElement("p");
  // (a draft this browser couldn't keep, said on its own line until one is kept: a choice's failure in `detail` never
  //  hides it, and it follows the store in every state, paused by a lapse too: #5475 and its Codex review)
  const warn = doc.createElement("p");
  const buttons = doc.createElement("div");
  box.append(text, detail, warn, buttons);
  const sayDraft = () => { warn.textContent = store.draftProblem ?? ""; };
  let busy = false;

  const say = () => {
    const d = store.lastDisk;
    const p = store.problem ?? "";
    text.textContent = d?.unknown ? MESSAGES.unknown : d?.missing ? MESSAGES.missing : /moved or restored/.test(p) ? MESSAGES.host : d && d.doc === null ? MESSAGES.unreadable : /couldn't be opened/.test(p) ? MESSAGES.refused : /again/.test(p) ? `${MESSAGES.changed} It changed again.` : MESSAGES.changed;
    detail.textContent = store.state === "held" ? "Saving is paused for this file until you choose." : "Your changes since then are kept until you choose.";
    sayDraft();
    reload.disabled = !d || d.doc === null; // (never "reload" a file that isn't a notebook, or one that's gone)
    // (nor overwrite a version not read since this file was shown again: a check out, or one that failed (I2))
    overwrite.disabled = !d || !!d.missing || !!d.unknown;
  };
  const button = (label, f) => {
    const b = doc.createElement("button");
    b.textContent = label;
    b.onclick = async () => {
      if (busy) return;
      busy = true;
      try { await f(); } catch (e) { detail.textContent = `Couldn't do that: ${String(e?.message ?? e)}`; } finally { busy = false; }
    };
    buttons.append(b);
    return b;
  };
  let closed = false;
  const close = () => { if (closed) return; closed = true; off(); offDraft(); box.remove(); onClose(); };
  const overwrite = button("Overwrite", async () => {
    // (a failed write leaves the question, and the dialog, with every choice: the button's catch says why)
    const r = await store.overwrite(notebook.snapshot());
    if (r && typeof r === "object" && r.policy === "ask") return say(); // (changed again: the dialog stays)
    close();
  });
  const reload = button("Reload (discard my changes)", async () => {
    const d = store.reload();
    if (!d) return say(); // (the disk isn't a notebook (any more): nothing reloaded, the dialog stays)
    notebook.applyRemote(d, false);
    close();
  });
  button("Cancel", async () => { store.hold(); say(); });
  button("Save as copy…", async () => {
    const path = await store.saveAsCopy(notebook.snapshot());
    close();
    onCopy(path);
  });

  // (answered elsewhere (another dialog, a page action): closed; not while one of its own choices is under way, as
  //  Overwrite passes through "dirty" and "saving" and may come back to the question)
  const off = store.onState(({ state }) => {
    if (state === "diskChanged" || state === "held") say();
    else if (!busy && (state === "clean" || state === "dirty" || state === "saving")) close();
  });
  const offDraft = store.onDraftProblem?.(sayDraft) ?? (() => {});
  say();
  root.append(box);
  return { close, element: box };
}

/** Opens the dialog whenever the store reports a changed file and none is open (after Overwrite raced by a third
 *  write, the state passes through "saving" and comes back as "diskChanged": a new dialog then).  Returns off(). */
export function watchDiskChanged(o) {
  let open = null;
  const off = o.store.onState(({ state }) => {
    // (also "held": after Cancel then Save as copy, a later change on disk shows the choices again)
    if ((state !== "diskChanged" && state !== "held") || open) return;
    // (however it closes (answered, Save as copy, closed by the page), the next change on disk opens one again)
    open = diskChangedDialog({ ...o, onClose: () => { open = null; o.onClose?.(); } });
  });
  return () => { off(); open?.close(); };
}
