// How a computer is now, said with its name wherever one is chosen (＋ New chat, the clone window): a dot and a word, as
// it changes while the person looks. "connecting" only until it's known: one that didn't answer is tried again every few
// seconds, and stays "offline" till it does.
import type { HostLink } from "./host-live";

export type HostState = { dot: "on" | "wait" | "off"; word: string };
export const hostState = (l: Pick<HostLink, "client" | "quiet" | "away" | "down" | "opening">): HostState =>
  l.client ? (l.quiet ? { dot: "wait", word: "not answering…" } : { dot: "on", word: "online" })
    : l.away ? { dot: "wait", word: `${l.away}…` } : l.down === undefined && l.opening ? { dot: "wait", word: "connecting…" } : { dot: "off", word: "offline" };

/** The dot and the word, kept as the computer is until they're off the page: put there at once by whoever asks for them, in
 *  a menu or a window of the page's body, and nothing of it is held once that is gone. `told`: at once, and as it changes. */
export function stateMark(link: HostLink, told: (s: HostState) => void = () => {}): HTMLElement {
  const e = document.createElement("span"), dot = document.createElement("span"), word = document.createElement("span");
  let placed = false, was = "";
  e.className = "host-state";
  e.append(dot, word);
  const draw = () => {
    if (gone()) return;
    const s = hostState(link);
    if (was === (was = s.dot + s.word)) return;
    dot.className = `conn ${s.dot}`; word.textContent = s.word;
    told(s);
  };
  // (a connection that stays as it is says nothing: the menu's going is seen by itself)
  const gone = () => {
    if (!placed || e.isConnected) return false;
    link.state.delete(draw); link.tried.delete(draw); seen.disconnect();
    return true;
  };
  const seen = new MutationObserver(gone);
  seen.observe(document.body, { childList: true });
  queueMicrotask(() => { placed = true; gone(); });
  link.state.add(draw); link.tried.add(draw);
  draw();
  return e;
}
