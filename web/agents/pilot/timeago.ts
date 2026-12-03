// Times as CoCalc shows them: relative ("2 hours ago") by default; one click on any time switches every time on the
// page between relative and absolute, remembered in this browser. Hovering shows both, and the ISO time.
// Times are on the pilot's clock (now() is the backend's), and refresh() keeps the relative ones current.
//   timeagoHtml(t)             a <time> for string templates
//   timeago(t): HTMLElement    the same as an element (the chat pane)
//   initTimeago(now)           once: the click toggle and the refresh on the clock
const KEY = "pilot-time-mode";
let mode: "relative" | "absolute" = (localStorage.getItem(KEY) as "relative" | "absolute") || "relative";
let nowFn: () => number = () => Date.now();

// (one formatter: toLocaleString builds a new one per call, which made a long log slow to draw)
const ABS = new Intl.DateTimeFormat([], { month: "numeric", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit" });
const abs = (t: number) => ABS.format(t);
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

// (the title is made when the pointer comes over a time, not for every time on every refresh)
export function timeagoHtml(t: number) { return `<time class="ta" data-t="${t}">${text(t)}</time>`; }
export function timeago(t: number): HTMLElement {
  const el = document.createElement("time");
  el.className = "ta"; el.dataset.t = String(t); el.textContent = text(t);
  return el;
}
/** Every time on the page, again (after a toggle, or as the clock moves). */
export function refreshTimes(root: ParentNode = document) {
  root.querySelectorAll<HTMLElement>("time.ta").forEach((el) => { const s = text(Number(el.dataset.t)); if (el.textContent !== s) el.textContent = s; });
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
  document.addEventListener("pointerover", (ev) => { const el = (ev.target as HTMLElement).closest?.<HTMLElement>("time.ta"); if (el) el.title = title(Number(el.dataset.t)); });
  setInterval(() => refreshTimes(), 1000);
}
