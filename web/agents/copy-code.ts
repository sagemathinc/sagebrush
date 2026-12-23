// A copy button on the code blocks of the agents page (William, Dec 17: "make fenced code blocks easily copyable", as in
// CoCalc): pointing at a block (a chat message's, a document's, a tool's output, a code artifact) shows the button in
// the block's upper right; a click copies the block's text, exactly (never the button: it's one button of the page's
// own, placed over the block, not put inside it, so a message re-rendered while it streams loses nothing). On a touch
// screen a tap on the block shows it.
const SEL = ".msg pre, .doc pre, .user pre, pre.out, pre.code:not(.code-hl):not(.code-view), .att-detail pre";
const COPY_ICON = `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M4 1.5A1.5 1.5 0 0 1 5.5 0h7A1.5 1.5 0 0 1 14 1.5v9a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 4 10.5zM5.5 1a.5.5 0 0 0-.5.5v9a.5.5 0 0 0 .5.5h7a.5.5 0 0 0 .5-.5v-9a.5.5 0 0 0-.5-.5zM2 4.5a.5.5 0 0 1 1 0v10a.5.5 0 0 0 .5.5h7a.5.5 0 0 1 0 1h-7A1.5 1.5 0 0 1 2 14.5z"/></svg>`;
const DONE_ICON = `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M13.85 3.65a.5.5 0 0 1 0 .7l-7.5 7.5a.5.5 0 0 1-.7 0l-3.5-3.5a.5.5 0 1 1 .7-.7L6 10.79l7.15-7.14a.5.5 0 0 1 .7 0"/></svg>`;

/** The text a block holds: its code element's, if it has one (the markdown's), else its own. */
export const codeText = (pre: HTMLElement) => (pre.querySelector("code") ?? pre).textContent ?? "";

async function copy(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch {}
  // (no clipboard API here (an insecure origin, or refused): the old way, through a selection)
  const ta = Object.assign(document.createElement("textarea"), { value: text });
  ta.setAttribute("readonly", ""); Object.assign(ta.style, { position: "fixed", top: "-1000px", opacity: "0" });
  document.body.append(ta); ta.select();
  let ok = false; try { ok = document.execCommand("copy"); } catch {}
  ta.remove();
  return ok;
}

export function mountCopyCode(toast?: (s: string) => void) {
  const btn = Object.assign(document.createElement("button"), { type: "button", className: "copy-code", title: "Copy", innerHTML: COPY_ICON });
  btn.setAttribute("aria-label", "Copy this code");
  btn.hidden = true;
  document.body.append(btn);
  let target: HTMLElement | null = null, doneTimer = 0;
  const hide = () => { btn.hidden = true; target = null; };
  const show = (pre: HTMLElement) => {
    target = pre;
    if (!doneTimer) btn.innerHTML = COPY_ICON;
    btn.hidden = false;
    const r = pre.getBoundingClientRect();
    btn.style.top = `${Math.max(0, r.top + 4)}px`;
    btn.style.left = `${r.right - btn.offsetWidth - 4}px`;
  };
  document.addEventListener("pointerover", (e) => {
    const t = e.target as Element | null;
    if (t === btn || btn.contains(t)) return;
    const pre = t?.closest?.(SEL) as HTMLElement | null;
    if (pre && pre.offsetHeight > 0) show(pre);
    else if (target) hide();
  });
  // (it stays put over the block, so anything that moves the block hides it)
  document.addEventListener("scroll", () => { if (target) hide(); }, true);
  addEventListener("resize", () => { if (target) hide(); });
  btn.addEventListener("pointerleave", (e) => { const to = e.relatedTarget as Node | null; if (!to || !target?.contains(to)) hide(); });
  btn.addEventListener("click", async (e) => {
    e.preventDefault(); e.stopPropagation();
    if (!target) return;
    const ok = await copy(codeText(target));
    if (!ok) { toast?.("Couldn't copy: this browser refused the clipboard."); return; }
    btn.innerHTML = DONE_ICON; btn.title = "Copied";
    clearTimeout(doneTimer);
    doneTimer = window.setTimeout(() => { doneTimer = 0; btn.innerHTML = COPY_ICON; btn.title = "Copy"; }, 1500);
  });
  return { button: btn };
}
