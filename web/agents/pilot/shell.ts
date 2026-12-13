// What the pilot's pages share (app.ts and views/): the backend, the helpers, the route and its URLs, the regions a
// tick refreshes, the dialogs and the toast. Loaded first: the backend is seeded and the clock set before any page
// reads them.
import type { Agent } from "./stub";
import { FleetBackend } from "./fleet-adapter";
import { ARTIFACT_CSS } from "./artifacts";
import { SELECTION_CSS } from "./selection";
import { initTimeago, timeagoHtml, refreshTimes } from "./timeago";
import { METRIC, type Metric } from "./usage";

export const B = new FleetBackend();
document.head.append(Object.assign(document.createElement("style"), { textContent: ARTIFACT_CSS + SELECTION_CSS }));
B.seed();
initTimeago(() => B.now);
B.onError((m) => toast(m));
export const $ = (sel: string, el: ParentNode = document) => el.querySelector(sel) as HTMLElement;
export const esc = (s: string) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const md = (s: string) => esc(s).replace(/`([^`]+)`/g, "<code>$1</code>").split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, "<br>")}</p>`).join("");
export const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" });
export const kb = (n: number) => (n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
export const bytes = (n: number) => (n >= 2 ** 30 ? `${(n / 2 ** 30).toFixed(n >= 10 * 2 ** 30 ? 0 : 1)} GB` : n >= 2 ** 20 ? `${(n / 2 ** 20).toFixed(1)} MB` : kb(n));
export const ta = timeagoHtml;
export const DAY = 86_400_000, HOUR = 3_600_000;

// ---- routes
export type Tab = "chat" | "log" | "usage" | "artifacts" | "sensors" | "memory" | "settings";
export const TABS: Tab[] = ["chat", "log", "usage", "artifacts", "sensors", "memory", "settings"];
export type Range = "24h" | "7d" | "30d";
export type By = "agent" | "model" | "host" | "subscription";
export type Route = { view: "hosts" | "all" | "chat" | "search" | "artifacts" | "usage" | "storage" | "audit" | "memory" | "networks" | "policy"; agent?: string; tab: Tab; q?: string; t?: number; range?: Range; by?: By; m?: Metric };
const VIEWS = ["hosts", "all", "chat", "search", "artifacts", "usage", "storage", "audit", "memory", "networks", "policy"];
export const ROOT = "/agents";
// (importers read the live binding; only setRoute and go assign it)
export let route: Route = parse();
export function setRoute(r: Route) { route = r; }
export function parse(): Route {
  const parts = location.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  if (parts[0] === "agents") parts.shift();
  const q = new URLSearchParams(location.search), hash = new URLSearchParams(location.hash.slice(1));
  const view = (VIEWS.includes(parts[0]) ? parts[0] : "hosts") as Route["view"];
  const tab = (TABS.includes(parts[2] as Tab) ? parts[2] : "chat") as Tab;
  const pick = <T extends string>(v: string | null, ok: readonly T[], d: T) => (ok.includes(v as T) ? (v as T) : d);
  return { view, agent: parts[1], tab, q: q.get("q") ?? undefined, t: hash.get("t") ? Number(hash.get("t")) : undefined,
    range: pick(q.get("range"), ["24h", "7d", "30d"] as const, "24h"), by: pick(q.get("by"), ["agent", "model", "host", "subscription"] as const, "agent"), m: pick(q.get("m"), Object.keys(METRIC) as Metric[], "output") };
}
export const agentByName = (n?: string) => { if (!n) return undefined; const r = B.resolveName(n); return r ? B.agent(r.id) : undefined; };
export function href(r: Partial<Route>) {
  const v = r.view ?? "hosts";
  if (v === "search") return `${ROOT}/search?q=${encodeURIComponent(r.q ?? "")}`;
  if (v === "all" && r.q) return `${ROOT}/all?q=${encodeURIComponent(r.q)}`;
  if (v === "usage") return `${ROOT}/usage?range=${r.range ?? "24h"}&by=${r.by ?? "agent"}&m=${r.m ?? "output"}`;
  if ((v === "hosts" || v === "chat") && r.agent) return `${ROOT}/${v}/${encodeURIComponent(r.agent)}${r.tab && r.tab !== "chat" ? `/${r.tab}` : ""}${r.t ? `#t=${r.t}` : ""}`;
  return `${ROOT}/${v}`;
}
// (draw is app.ts's: it registers it here, so the pages can go somewhere without importing app.ts)
let draw = () => {};
export function setDraw(f: () => void) { draw = f; }
export function go(r: Partial<Route>, replace = false) {
  const url = href(r);
  if (url !== location.pathname + location.search + location.hash) (replace ? history.replaceState : history.pushState).call(history, null, "", url);
  route = parse();
  draw();
}

// ---- the regions: each a function of the backend's state; refresh() sets only those that changed
export const cache = new Map<string, string>();
export function setRegion(name: string, html: string) {
  const el = document.querySelector<HTMLElement>(`[data-region="${name}"]`);
  if (!el || cache.get(name) === html) return;
  cache.set(name, html);
  // (a log keeps its place: at the bottom it follows, elsewhere it stays)
  const keep = el.scrollHeight - el.scrollTop - el.clientHeight < 8 ? "bottom" : el.scrollTop;
  el.innerHTML = html;
  if (el.classList.contains("follow")) el.scrollTop = keep === "bottom" ? el.scrollHeight : (keep as number);
  refreshTimes(el);
}
export const STATUS_WORD: Record<string, string> = { starting: "starting", working: "working", idle: "idle", "needs-approval": "needs you", blocked: "blocked", paused: "paused", stopped: "stopped", archived: "archived" };
// (each page adds its own regions as it loads)
const REGIONS: Record<string, () => string> = {};
export function regions(r: Record<string, () => string>) { Object.assign(REGIONS, r); }
export function refresh() { for (const [k, f] of Object.entries(REGIONS)) if (document.querySelector(`[data-region="${k}"]`)) setRegion(k, f()); }
export let showArchived = false;
export function setShowArchived(v: boolean) { showArchived = v; }
export const cur = () => agentByName(route.agent);
export function turnsOf(a: Agent) { return a.thread.entries.filter((e) => e.kind === "turn") as import("../../workspace/agent-chat/events").Turn[]; }
let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function toast(s: string) { const t = document.getElementById("toast"); if (!t) return; t.textContent = s; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 3500); }

// ---- dialogs
// (the title is text, escaped here; the inner markup is the caller's, its data escaped there)
export function dialog(title: string, inner: string, onMount: (box: HTMLElement, close: () => void) => void) {
  const d = document.createElement("dialog");
  d.className = "dlg";
  d.innerHTML = `<div class="dlg-head"><h3>${esc(title)}</h3><button class="x" aria-label="Close">✕</button></div>${inner}`;
  document.body.append(d);
  const close = () => { d.close(); d.remove(); };
  d.addEventListener("close", () => d.remove());
  $(".x", d).onclick = close;
  onMount(d, close);
  d.showModal();
}
/** E1: every remove, stop and archive asks first, saying what is lost; the button says the action */
export function confirmDialog(title: string, body: string, ok: string, onOk: () => void, opts: { typeToConfirm?: string } = {}) {
  dialog(title, `<div class="confirm">${body}${opts.typeToConfirm ? `<div class="cf-type"><label for="cf-type">Type <b>${esc(opts.typeToConfirm)}</b> to confirm</label><input id="cf-type" autocomplete="off" spellcheck="false"></div>` : ""}
    <div class="row"><button class="danger" id="cf-ok" ${opts.typeToConfirm ? "disabled" : ""}>${esc(ok)}</button><button id="cf-no">Cancel</button></div></div>`, (box, close) => {
    const okBtn = $("#cf-ok", box) as HTMLButtonElement;
    if (opts.typeToConfirm) ($("#cf-type", box) as HTMLInputElement).oninput = (e) => { okBtn.disabled = (e.target as HTMLInputElement).value.trim() !== opts.typeToConfirm; };
    okBtn.onclick = () => { close(); onOk(); };
    $("#cf-no", box).onclick = close;
    (opts.typeToConfirm ? $("#cf-type", box) : $("#cf-no", box)).focus();
  });
}
export const copyBtn = (text: string, label = "Copy") => `<button type="button" class="small copy" data-copy="${esc(text)}">${label}</button>`;
