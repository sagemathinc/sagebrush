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
};

/**
 * @param o.store the CocalcProjectStore; o.notebook {snapshot(), applyRemote(doc, keepLocal)}; o.root the element the
 * dialog goes in; o.doc the document (for createElement); o.onCopy(path) when a copy was made
 * @returns {close()} (it also closes itself once answered)
 */
export function diskChangedDialog({ store, notebook, root, doc = globalThis.document, onCopy = () => {} }) {
  const box = doc.createElement("div");
  box.className = "sb-disk-changed";
  box.setAttribute?.("role", "alertdialog");
  const text = doc.createElement("p");
  const detail = doc.createElement("p");
  const buttons = doc.createElement("div");
  box.append(text, detail, buttons);
  let busy = false;

  const say = () => {
    const d = store.lastDisk;
    const p = store.problem ?? "";
    text.textContent = /moved or restored/.test(p) ? MESSAGES.host : d && d.doc === null ? MESSAGES.unreadable : /again/.test(p) ? `${MESSAGES.changed} It changed again.` : MESSAGES.changed;
    detail.textContent = store.state === "held" ? "Saving is paused for this file until you choose." : "Your changes since then are kept until you choose.";
    reload.disabled = !d || d.doc === null; // (never "reload" a file that isn't a notebook)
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
  const close = () => { off(); box.remove(); };
  button("Overwrite", async () => {
    const r = await store.overwrite(notebook.snapshot());
    if (r && typeof r === "object" && r.policy === "ask") return say(); // (changed again: the dialog stays)
    close();
  });
  const reload = button("Reload (discard my changes)", async () => {
    const d = store.reload();
    if (d) notebook.applyRemote(d, false);
    close();
  });
  button("Cancel", async () => { store.hold(); say(); });
  button("Save as copy…", async () => {
    const path = await store.saveAsCopy(notebook.snapshot());
    close();
    onCopy(path);
  });

  const off = store.onState(({ state }) => {
    if (state === "diskChanged" || state === "held") say();
    else if (state === "clean" || state === "dirty" || state === "saving") close();
  });
  say();
  root.append(box);
  return { close, element: box };
}

/** Opens the dialog whenever the store reports a changed file and none is open (after Overwrite raced by a third
 *  write, the state passes through "saving" and comes back as "diskChanged": a new dialog then).  Returns off(). */
export function watchDiskChanged(o) {
  let open = null;
  const off = o.store.onState(({ state }) => {
    if (state !== "diskChanged" || open) return;
    open = diskChangedDialog(o);
    const close = open.close;
    open.close = () => { close(); open = null; };
    const offClose = o.store.onState(({ state: s }) => { if (s === "clean" || s === "dirty" || s === "saving") { open = null; offClose(); } });
  });
  return () => { off(); open?.close(); };
}
