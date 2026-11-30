// Times as CoCalc shows them: relative ("2 hours ago") by default; one click on any time switches every time on the
// page between relative and absolute, remembered in this browser. The title always has both, and the ISO time.
// Times are on the pilot's clock (now() is the backend's), and refresh() keeps the relative ones current.
//   timeagoHtml(t)             a <time> for string templates
//   timeago(t): HTMLElement    the same as an element (the chat pane)
//   initTimeago(now)           once: the click toggle and the refresh on the clock
const KEY = "pilot-time-mode";
let mode: "relative" | "absolute" = (localStorage.getItem(KEY) as "relative" | "absolute") || "relative";
let nowFn: () => number = () => Date.now();

const abs = (t: number) => new Date(t).toLocaleString([], { month: "numeric", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit" });
export function relative(t: number, now = nowFn()) {
  const s = Math.round((now - t) / 1000), a = Math.abs(s), fut = s < 0;
  const say = (n: number, u: string) => `${fut ? "in " : ""}${n} ${u}${n === 1 ? "" : "s"}${fut ? "" : " ago"}`;
  if (a < 10) return fut ? "in a moment" : "just now";
  if (a < 60) return say(a, "second");
  if (a < 3600) return say(Math.round(a / 60), "minute");
  if (a < 86400) return say(Math.round(a / 3600), "hour");
  return say(Math.round(a / 86400), "day");
}
const text = (t: number) => (mode === "relative" ? relative(t) : abs(t));
const title = (t: number) => `${abs(t)}\n${relative(t)}\n${new Date(t).toISOString()}\n(click to show ${mode === "relative" ? "absolute" : "relative"} times)`;

export function timeagoHtml(t: number) { return `<time class="ta" data-t="${t}" title="${title(t)}">${text(t)}</time>`; }
export function timeago(t: number): HTMLElement {
  const el = document.createElement("time");
  el.className = "ta"; el.dataset.t = String(t); el.title = title(t); el.textContent = text(t);
  return el;
}
/** Every time on the page, again (after a toggle, or as the clock moves). */
export function refreshTimes(root: ParentNode = document) {
  root.querySelectorAll<HTMLElement>("time.ta").forEach((el) => { const t = Number(el.dataset.t); el.textContent = text(t); el.title = title(t); });
}
export function initTimeago(now: () => number) {
  nowFn = now;
  document.addEventListener("click", (ev) => {
    const el = (ev.target as HTMLElement).closest("time.ta");
    if (!el) return;
    ev.preventDefault(); ev.stopPropagation();
    mode = mode === "relative" ? "absolute" : "relative";
    localStorage.setItem(KEY, mode);
    refreshTimes();
  }, true);
  setInterval(() => refreshTimes(), 1000);
}
