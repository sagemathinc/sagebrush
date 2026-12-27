// Clear an agent (William, Dec 19: "a command to reset the context to blank for an agent. ie clear the agent"): "/clear"
// in the composer, or the chat's ⋯ ▸ Clear context…, after a short confirm. The agent starts fresh: on a host, a new
// session (Claude Code's new session id, a new Codex thread, an open model with no exchanges; chat.clear); in this
// browser, the agent in browser's own clear, or an open model's context cut at the line. The chat's log stays, with a
// "Context cleared" line. What stays: the agent's configuration (kind, model, folder, handle, tags, memory scopes) and
// its sensors and watches, unless the person asks its sensors deleted too. Never while a turn runs: "Stop and clear".
import { focusBack } from "../workspace/focus-back";
import { dialogStyle } from "./chat-clone";
import { type About, headFor, whoWords } from "./dialog-head";
import { CLOSE_MENUS } from "./page/close-menus";
type Opts = {
  /** which chat it is */
  about: About;
  /** what answers here, in words */
  agent: string;
  /** a host's chat: its name, and how many sensors and watches it has there (null: not known, so none can be deleted) */
  host: string | null;
  sensors: number | null;
  running: boolean;
};
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string | null)[]): HTMLElementTagNameMap[K] { const e = document.createElement(tag); Object.assign(e, props); e.append(...kids.filter((k): k is Node | string => k !== null)); return e; }

/** The confirm: resolves with what the person chose ({stop: they asked to stop the running turn first}), or null. */
export function clearDialog(o: Opts): Promise<{ stop: boolean; sensors: boolean } | null> {
  dialogStyle();
  return new Promise((done) => {
    const dlg = el("div", { className: "cl-dlg" });
    dlg.setAttribute("role", "dialog"); dlg.setAttribute("aria-label", `Clear context: ${whoWords(o.about)}`);
    const from = document.activeElement as HTMLElement | null;
    const none = () => close(null);
    const close = (v: { stop: boolean; sensors: boolean } | null) => { removeEventListener(CLOSE_MENUS, none); dlg.remove(); focusBack(() => from, { preventScroll: true }); done(v); };
    const del = el("input", { type: "checkbox", className: "cc-del-sensors" });
    const keeps = ["its settings", o.sensors ? "its sensors and watches" : ""].filter(Boolean).join(", ");
    const go = el("button", { type: "button", className: "primary cl-clear-go", textContent: o.running ? "Stop and clear" : "Clear" }), cancel = el("button", { type: "button", textContent: "Cancel" });
    cancel.onclick = () => close(null);
    go.onclick = () => close({ stop: o.running, sensors: del.checked });
    const box = el("div", { className: "cl-box" },
      headFor(el("h2"), "Clear context", o.about),
      el("p", { textContent: `Start this agent fresh? ${o.agent} forgets this conversation; the log stays here for you. Kept: ${keeps}.` }),
      o.running ? el("p", { className: "cl-err", textContent: `It's working now: Stop and clear stops its turn first.${o.host ? " Messages that wait aren't sent." : ""}` }) : null,
      o.sensors ? el("label", { className: "cl-opt" }, del, el("span", { textContent: `Also delete its sensors and watches (${o.sensors})` })) : null,
      el("div", { className: "cl-foot" }, cancel, go));
    dlg.append(box);
    dlg.onpointerdown = (e) => { if (e.target === dlg) close(null); };
    dlg.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); close(null); } });
    document.body.append(dlg);
    addEventListener(CLOSE_MENUS, none);
    go.focus();
  });
}
