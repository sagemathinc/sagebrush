// A file of a host's folder saved in Cloud, as it was before (host/docs/drive.md): a dialog with the versions its saved
// copy has, the newest first, each to be looked at or downloaded. Read from the copy, whether the host is on or off;
// nothing on the host is changed. They're found by going back from save to save, a part at a time.
import { copyHidden, HOSTS_FORGOTTEN } from "../../workspace/hostlink/sign-out";
import type { Back, PastFile } from "../../workspace/hostlink/host-copy";
import { sizeText } from "../../workspace/files-tree";
import { pastName, textOf } from "../../workspace/copied";
import { saveBlob } from "../../workspace/place-download";
import { button, copyOf, el } from "./host-drive";

const when = (t: number) => new Date(t).toLocaleString();

/** The versions of the file at `abs` on a host. */
export function openVersions(host: string, abs: string) {
  if (copyHidden()) return;
  const name = abs.slice(abs.lastIndexOf("/") + 1), over = new AbortController(), copy = copyOf(host);
  const d = el("dialog", { className: "arts-dlg sb-drive-dlg sb-past" }), title = el("h3"), msg = el("p", { className: "sb-hosts-msg", role: "status" });
  const list = el("div", { className: "sb-versions", tabIndex: 0 }), one = el("div", { className: "sb-versions", tabIndex: 0, hidden: true }), row = el("div", { className: "row" });
  /** closed: from the moment it is, the "close" event comes a while after */
  const shut = () => over.signal.aborted || !d.open, end = () => { over.abort(); d.close(); };
  const say = (t: string) => { if (!shut()) msg.textContent = t; };
  let back: Back | null = null, count = 0, said = "", reading = false, failed = false, looking = false;
  const all = () => {
    title.textContent = `Earlier versions of ${name}`;
    one.hidden = true; list.hidden = false; say(said);
    row.replaceChildren(...(!looking && (failed || back) ? [button(failed ? "Try again" : "Look further back", look), " "] : []), close);
  };
  const close = button("Close", end);
  /** its bytes, then `use`; one at a time */
  const get = (f: PastFile, use: (b: Uint8Array) => void) => async () => {
    if (reading) return;
    reading = true; msg.textContent = "Reading it…";
    try { const b = await copy.readPast(abs, f); if (!shut()) { msg.textContent = said; use(b); } }
    catch (e) { say(`It can't be read: ${String((e as Error)?.message ?? e).slice(0, 200)}`); }
    finally { reading = false; }
  };
  const save = (f: PastFile) => (b: Uint8Array) => saveBlob({ name: pastName(name, f.time), data: new Blob([b as BlobPart], { type: "application/octet-stream" }) });
  const show = (f: PastFile) => (b: Uint8Array) => {
    const text = textOf(b);
    title.textContent = `${name}, saved ${when(f.time)}`;
    one.replaceChildren(text === null ? el("p", { textContent: "It can't be shown here. Download it to open it." }) : el("pre", { textContent: text }));
    one.scrollTop = 0; one.hidden = false; list.hidden = true; msg.textContent = "";
    row.replaceChildren(button("Back", all), " ", button("Download", () => save(f)(b)), " ", close);
  };
  const add = (f: PastFile) => {
    list.append(el("div", { className: "row" }, el("span", { textContent: `${when(f.time)} · ${sizeText(f.size)}${count++ ? "" : " · the last one saved"}` }), button("Open", get(f, show(f))), button("Download", get(f, save(f)))));
  };
  async function look() {
    const from = back ?? undefined, words = (t: string) => { said = t; if (one.hidden && !reading) say(t); };
    failed = false; looking = true; words("Looking…");
    row.replaceChildren(close);
    try {
      if (!from && !(await copy.look())) words("There's no saved copy that this browser can open.");
      else {
        // (where it got to is kept as it goes: after an error it goes on from there)
        back = await copy.earlier(abs, add, { from, signal: over.signal, looked: (t, at) => { back = at; words(`Looking… back to ${when(t)}`); } });
        words(back ? "" : count > 1 ? "Nothing older is kept." : count ? "No other version is kept." : "It isn't in the saved copy yet.");
      }
    } catch (e) {
      if (shut()) return;
      failed = true;
      words(`The saved copy can't be read now: ${String((e as Error)?.message ?? e).slice(0, 200)}`);
    }
    looking = false;
    if (!shut() && one.hidden) all();
  }
  d.append(title, list, one, msg, row);
  document.body.append(d);
  window.addEventListener(HOSTS_FORGOTTEN, end);
  d.addEventListener("close", () => { over.abort(); copy.forget(); window.removeEventListener(HOSTS_FORGOTTEN, end); d.remove(); });
  all();
  d.showModal();
  void look();
}
