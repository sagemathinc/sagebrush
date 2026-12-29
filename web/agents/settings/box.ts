// The box at the top of Settings: every setting there is (list.ts) by plain words, wherever it stands; pressed, it
// is gone to. While something is typed its answers take the place of the window's own sections.
import { find, type Setting } from "./find";

const MOST = 12;
const CSS = `
.set-find { padding: 0 18px 12px; }
.set-find input { box-sizing: border-box; width: 100%; height: 34px; padding: 0 11px; border: 1px solid var(--line); border-radius: 8px; background: var(--card); color: inherit; font: inherit; }
.set-found { margin: 0; padding: 0 8px 14px; list-style: none; }
.set-found button { display: block; box-sizing: border-box; width: 100%; min-height: 44px; padding: 5px 10px; border: 0; border-radius: 8px; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; overflow-wrap: anywhere; }
.set-found button:is(:hover, :focus-visible) { background: var(--line); }
.set-found small, .set-found p { display: block; color: var(--muted); font-size: 12.5px; }
.set-found p { margin: 0; padding: 4px 10px; }
dialog.om-set-dlg.finding > .om-set-sec { display: none; }
`;

/** Put into the Settings window `d`, over its sections. `all`: every setting there is as something is typed. */
export function findBox(d: HTMLDialogElement, all: () => Setting[]) {
  if (!document.getElementById("sb-find-css")) document.head.append(Object.assign(document.createElement("style"), { id: "sb-find-css", textContent: CSS }));
  const wrap = Object.assign(document.createElement("div"), { className: "set-find" }), box = Object.assign(document.createElement("input"), { type: "search", placeholder: "Find a setting", autocomplete: "off", spellcheck: false });
  const list = Object.assign(document.createElement("ul"), { className: "set-found", hidden: true });
  box.setAttribute("aria-label", "Find a setting, here or on a computer or in this chat");
  list.setAttribute("aria-label", "Settings found");
  wrap.append(box);
  d.querySelector(".om-set-head")!.after(wrap, list);
  const buttons = () => [...list.querySelectorAll<HTMLButtonElement>("button")];
  const draw = () => {
    const q = box.value.trim(), l = q ? find(all(), q) : [];
    d.classList.toggle("finding", !!q);
    list.hidden = !q;
    list.replaceChildren(...l.slice(0, MOST).map((s) => {
      const li = document.createElement("li"), b = Object.assign(document.createElement("button"), { type: "button" });
      b.append(s.name, Object.assign(document.createElement("small"), { textContent: s.where }));
      b.onclick = () => s.go();
      li.append(b);
      return li;
    }));
    // (said first, whatever else is found: a chat's own name may have the word)
    const notif = /\bnotif/i.test(q), say = !l.length ? (notif ? "" : "No setting has these words. Try another, or fewer.") : l.length > MOST ? `${l.length - MOST} more: type another word.` : "";
    const line = (textContent: string) => { const li = document.createElement("li"), p = Object.assign(document.createElement("p"), { textContent }); p.setAttribute("role", "status"); li.append(p); return li; };
    if (notif) list.prepend(line("Sagebrush sends no notifications."));
    if (q && say) list.append(line(say));
  };
  box.oninput = draw;
  d.addEventListener("keydown", (e) => {
    const bs = buttons(), i = bs.indexOf(document.activeElement as HTMLButtonElement), here = document.activeElement === box;
    if (!here && i < 0) return;
    if (e.key === "Enter" && here && !e.isComposing) { e.preventDefault(); bs[0]?.click(); }
    // (the first Escape leaves the search, the next one the window)
    else if (e.key === "Escape" && box.value) { e.preventDefault(); box.value = ""; draw(); box.focus(); }
    else if (e.key === "ArrowDown" && bs.length) { e.preventDefault(); bs[Math.min(i + 1, bs.length - 1)].focus(); }
    else if (e.key === "ArrowUp" && !here) { e.preventDefault(); (i ? bs[i - 1] : box).focus(); }
  });
  /** The search left, and one of the window's own controls shown. */
  return (control: HTMLElement) => { box.value = ""; draw(); control.scrollIntoView({ block: "center" }); (control.matches("input") ? control : control.querySelector<HTMLElement>("input:checked, input, button") ?? control).focus(); };
}
