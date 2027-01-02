// The LaTeX editor couldn't be fetched (no network, say): said where it would be, with a button that tries again. Once
// there's a network it tries by itself. Used by the editor's own page (boot-place.ts), and by the page around its frame
// where that page itself isn't there (agents/page/place-views.ts).
export function noEditor(again: () => void): HTMLElement {
  const el = document.createElement("div");
  el.className = "tex-no";
  el.setAttribute("role", "status");
  el.style.cssText = "position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:24px;text-align:center;background:var(--bg);color:var(--muted);font:14px/1.5 system-ui,sans-serif";
  const b = Object.assign(document.createElement("button"), { type: "button", textContent: "Try again" });
  b.onclick = () => { if (el.isConnected) again(); };
  addEventListener("online", () => b.click(), { once: true });
  el.append(navigator.onLine ? "The LaTeX editor couldn't be loaded." : "No network: the LaTeX editor can't be loaded. It opens once you're online.", b);
  return el;
}
