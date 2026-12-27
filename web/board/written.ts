// The files a whiteboard's code wrote, where the whiteboard itself is a file somewhere else (a host's, open in a pane:
// ?pane=1). Its code runs in this browser, and so its files are here only, gone once the frame is: they are named, over
// the board, each with Download. Names and bytes are the board's own code's: shown as text, saved only by a click, and
// kept up to a bound.
import { downloadName } from "../workspace/download-name";

/** How much is kept for Download, how many files are named, and how many of them are listed. */
export const WRITTEN_MAX = 64 * 2 ** 20, WRITTEN_FILES = 500, WRITTEN_LISTED = 6;
/** The interpreter's own places, and those for files nobody means to keep. */
const SCRATCH = /^\/(tmp|\$pyjs)(\/|$)/;

export class Written {
  /** by its path: the bytes, or null where they are too many to keep */
  private files = new Map<string, Uint8Array | null>();
  private held = 0;
  /** (more were written than are named) */
  private past = false;
  private hidden = false;
  private bar: HTMLElement | null = null;
  private timer = 0;

  /** A message of the interpreter's worker, of any kind: whether it told of a file. */
  heard(m: any): boolean {
    if (!m || typeof m !== "object" || typeof m.fsChanged !== "string") return false;
    const { fsChanged: path, data } = m;
    if (!path.startsWith("/") || path.length > 1000 || SCRATCH.test(path)) return true;
    const was = this.files.get(path);
    if (data === null) { if (!this.files.delete(path)) return true; this.held -= was?.length ?? 0; }
    else {
      const b = data instanceof Uint8Array ? data : data instanceof ArrayBuffer ? new Uint8Array(data) : null;
      if (!b) return true;
      if (was === undefined && this.files.size >= WRITTEN_FILES) { this.past = true; return true; }
      this.held -= was?.length ?? 0;
      const fits = this.held + b.length <= WRITTEN_MAX;
      if (fits) this.held += b.length;
      this.files.set(path, fits ? b : null);
      // (closed by the person: up again for another file, not for the same one written again)
      if (was === undefined) this.hidden = false;
    }
    this.timer ||= window.setTimeout(() => { this.timer = 0; this.draw(); }, 200);
    return true;
  }

  list(): { path: string; bytes: Uint8Array | null }[] { return [...this.files].map(([path, bytes]) => ({ path, bytes })); }

  private draw() {
    if (this.hidden || !this.files.size) { this.bar?.remove(); this.bar = null; return; }
    if (!this.bar) {
      this.bar = Object.assign(document.createElement("div"), { id: "sbb-written" });
      this.bar.setAttribute("role", "status");
      this.bar.style.cssText = "position:fixed;left:8px;bottom:8px;z-index:49;max-width:min(420px,calc(100vw - 16px));box-sizing:border-box;background:#fff8e1;color:#3d2c00;border:1px solid #e0b000;border-radius:6px;padding:6px 10px;font:13px/1.45 system-ui,sans-serif;box-shadow:0 2px 6px #0002";
      document.body.append(this.bar);
    }
    const all = this.list(), top = document.createElement("div"), close = Object.assign(document.createElement("button"), { type: "button", textContent: "×", title: "Close" });
    top.style.cssText = "display:flex;gap:8px;align-items:start;justify-content:space-between";
    close.setAttribute("aria-label", "Close");
    close.dataset.sbb = "written-close";
    close.onclick = () => { this.hidden = true; this.draw(); };
    top.append(Object.assign(document.createElement("span"), { textContent: "The code here wrote files in this browser only. They go when the whiteboard is closed:" }), close);
    // (the newest first: what was just written is the one looked for)
    const rows = all.slice(-WRITTEN_LISTED).reverse().map(({ path, bytes }) => {
      const row = document.createElement("div"), name = Object.assign(document.createElement("span"), { textContent: path.replace(/^\//, ""), title: path });
      row.style.cssText = "display:flex;gap:8px;align-items:center;margin-top:4px";
      name.style.cssText = "flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap";
      row.append(name);
      if (bytes) {
        const dl = Object.assign(document.createElement("button"), { type: "button", textContent: "Download" });
        dl.dataset.sbb = "written-download";
        // (as it is by now)
        dl.onclick = () => save(path, this.files.get(path) ?? bytes);
        row.append(dl);
      } else row.append(Object.assign(document.createElement("span"), { textContent: "too large to download here" }));
      return row;
    });
    const more = all.length - rows.length;
    if (more || this.past) rows.push(Object.assign(document.createElement("div"), { textContent: `and ${this.past ? "more" : `${more} more`}` }));
    this.bar.replaceChildren(top, ...rows);
  }
}

function save(path: string, bytes: Uint8Array) {
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/octet-stream" }));
  Object.assign(document.createElement("a"), { href: url, download: downloadName(path.split("/").pop() || "file") }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
