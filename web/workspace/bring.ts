// A file of My files that is in Cloud, not on this device, fetched as it is opened (Workspace.read, write and duplicate ask;
// so do the pages that open one by its record). Each once at a time in a page, however many ask; two tabs that ask at the same
// time each fetch it. What fetches is in the Cloud chunk (bring-from.ts), loaded when it is first needed.
//
// While it takes longer than a moment, a card over the page's lower corner says which file and how far it is: over what is
// there, so nothing moves. It says too when a file couldn't be had, with a way to try again.
import type { Entry, Workspace } from "./api";
import { WorkspaceError } from "./api";
import { nameOf } from "./paths";

type Chunk = { bringFile(ws: Workspace, e: Entry, progress: (bytes: number) => void): Promise<void> };
export const BRING = {
  /** the card shows once a fetch has taken this long */
  soonMs: 400,
  /** what it says of a failure stays this long */
  saidMs: 12_000,
  chunk: (): Promise<Chunk> => import(/* @vite-ignore */ new URL("/sagebrush-cloud.js", location.href).href),
};

type One = { path: string; size: number; got: number; since: number; done: Promise<void> };
const now = new Map<string, One>();

/** The contents of `e` are here once this answers; else why not (WorkspaceError). */
export function bring(ws: Workspace, e: Entry): Promise<void> {
  const id = `${ws.identity.workspace} ${e.fid ?? e.ref}`, one = now.get(id);
  if (one) return one.done;
  const x: One = { path: e.path, size: e.cloud?.size ?? e.size ?? 0, got: 0, since: Date.now(), done: Promise.resolve() };
  now.set(id, x);
  const f = async () => {
    try {
      const m = await BRING.chunk().catch(() => { throw new WorkspaceError("missing", `${e.path} is only in Cloud, and this device is offline`); });
      await m.bringFile(ws, e, (n) => { x.got = n; });
    } catch (err) {
      // (the chunk's own classes are others than the page's)
      const { code, message } = err as { code?: unknown; message?: string };
      const said = new WorkspaceError(code === "invalid" || code === "storage" || code === "limit" || code === "quarantined" ? code : "missing", message ?? String(err));
      failed(ws, e, said.message);
      throw said;
    } finally { now.delete(id); }
  };
  x.done = f();
  card();
  return x.done;
}

const size = (n: number) => (n < 2 ** 20 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 2 ** 20).toFixed(n < 2 ** 24 ? 1 : 0)} MB`);
let box: HTMLElement | null = null, timer: ReturnType<typeof setInterval> | null = null, fail: { text: string; until: number; again: () => void } | null = null;

function failed(ws: Workspace, e: Entry, text: string) {
  if (typeof document === "undefined") return;
  fail = { text, until: Date.now() + BRING.saidMs, again: () => { fail = null; void bring(ws, e).catch(() => {}); } };
}
function card() {
  if (typeof document === "undefined" || timer) return;
  timer = setInterval(draw, 100);
}
function draw() {
  const all = [...now.values()], t = Date.now();
  if (fail && t > fail.until) fail = null;
  if (!all.length && !fail) {
    clearInterval(timer!);
    timer = null;
    box?.remove();
    box = null;
    return;
  }
  const slow = all.some((x) => t - x.since > BRING.soonMs);
  if (!slow && !fail && !box) return;
  if (!box) {
    box = document.createElement("div");
    box.className = "sb-bring";
    box.setAttribute("role", "status");
    box.style.cssText = "position:fixed;right:12px;bottom:12px;z-index:2147483000;width:min(340px,calc(100vw - 24px));box-sizing:border-box;padding:10px 12px;border:1px solid var(--line,#8886);border-radius:8px;background:var(--cell,var(--bg,#fff));color:var(--fg,#222);font:13px/1.4 system-ui,sans-serif;box-shadow:0 4px 16px #0003";
    const text = document.createElement("div"), bar = document.createElement("progress"), again = document.createElement("button");
    text.style.cssText = "overflow-wrap:anywhere";
    bar.style.cssText = "display:block;width:100%;height:6px;margin-top:6px";
    again.type = "button";
    again.textContent = "Try again";
    again.style.cssText = "margin-top:6px";
    again.onclick = () => fail?.again();
    box.append(text, bar, again);
    document.body.append(box);
  }
  const [text, bar, again] = box.children as unknown as [HTMLElement, HTMLProgressElement, HTMLButtonElement];
  const total = all.reduce((n, x) => n + x.size, 0), got = all.reduce((n, x) => n + Math.min(x.got, x.size), 0);
  const words = all.length ? `Fetching ${all.length === 1 ? nameOf(all[0].path) : `${all.length} files`} from Cloud · ${size(total)}` : fail!.text;
  if (text.textContent !== words) text.textContent = words;
  bar.hidden = !all.length;
  bar.style.display = all.length ? "block" : "none";
  if (total) { bar.max = total; bar.value = got; } else bar.removeAttribute("value");
  again.style.display = all.length ? "none" : "";
}
