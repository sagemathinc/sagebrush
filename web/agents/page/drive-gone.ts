// What's gone from a host's saved folder and still in its copy (host/src/drive/save.ts, Away), in the folder's dialog and
// in the host's line: a day's wait, a question where it's much, and what the person had kept there.
import { sizeText } from "../../workspace/size-text";

export type Gone = { files: number; bytes: number; empty?: number; folders: { path: string; files: number; bytes: number }[] };
export type Away = { n?: number; asks?: Gone; waits?: Gone; kept?: Gone; answered?: true };
const count = (n: number) => `${n.toLocaleString("en")} file${n === 1 ? "" : "s"}`;
const them = (g: Gone) => (g.files === 1 ? "it" : "them"), are = (g: Gone) => (g.files === 1 ? "is" : "are");
/** "20 files (1.2 GB) in big/ and notes/" */
export function goneText(g: Gone): string {
  const seen = g.folders.filter((f) => f.path).slice(0, 2), rest = g.files - seen.reduce((n, f) => n + f.files, 0);
  const where = [...seen.map((f) => `${f.path}/`), ...(seen.length && rest > 0 ? ["elsewhere"] : [])];
  return `${count(g.files)} (${sizeText(g.bytes)})${where.length ? ` in ${where.length > 1 ? `${where.slice(0, -1).join(", ")} and ${where.at(-1)}` : where[0]}` : ""}`;
}
/** For the host's line: only what waits for the person's word */
export const goneLine = (a: Away | undefined): string => (a?.asks && !a.answered ? `, but ${count(a.asks.files)} ${are(a.asks)} ${!a.asks.empty ? "gone from the folder" : a.asks.empty === a.asks.files ? "empty now" : "gone from the folder, or empty now"}` : "");

/** What has become of them: gone from the folder, or there with nothing in them, or both */
const became = (g: Gone) => (!g.empty ? `${are(g)} no longer in this folder. Your saved copy still has ${them(g)}.` : g.empty === g.files ? `${are(g)} empty now. Your saved copy still has what was in ${them(g)}.` : `are no longer in this folder, or empty now (${g.empty.toLocaleString("en")} of them). Your saved copy still has what was in them.`);

/** The block; `act` says the person's word to the host */
export function goneBlock(a: Away | undefined, act: ((p: { keep: boolean; n?: number; kept?: true }) => (b: HTMLButtonElement) => unknown) | null): HTMLElement[] {
  if (!a) return [];
  const p = (className: string, textContent: string) => Object.assign(document.createElement("p"), { className, textContent });
  const press = (text: string, sure: string | null, go: (b: HTMLButtonElement) => unknown) => {
    const b = Object.assign(document.createElement("button"), { type: "button", textContent: text });
    let first = sure !== null;
    // (a double click is one press, not both)
    b.onclick = (e) => { if (first) { first = false; b.textContent = sure; return; } if (sure === null || e.detail < 2) void go(b); };
    return b;
  };
  const row = (...b: HTMLElement[]) => { const d = Object.assign(document.createElement("div"), { className: "row" }); d.append(...b.flatMap((x) => [x, " "])); return d; };
  const out: HTMLElement[] = [];
  if (a.asks) {
    out.push(p("sb-drive-gone", `${goneText(a.asks)} ${became(a.asks)}${a.answered ? " What you chose is done with the next save." : ""}`));
    if (act && !a.answered) out.push(row(press(`Keep ${them(a.asks)} in Cloud`, null, act({ keep: true, n: a.n! })), press(`Remove ${them(a.asks)} from the copy`, `Remove: only its earlier versions have ${them(a.asks)} then`, act({ keep: false, n: a.n! }))));
  }
  if (a.kept) {
    out.push(p("sb-drive-kept", `Only in Cloud, as you chose: ${goneText(a.kept)}. Restore brings ${a.kept.empty ? `what was in ${them(a.kept)}` : them(a.kept)} back${a.kept.empty ? (a.kept.empty === 1 ? ", beside the empty one" : ", beside the empty ones") : ""}.`));
    if (act && !a.answered) out.push(row(press(`Remove ${them(a.kept)} from the copy`, `Remove: only its earlier versions have ${them(a.kept)} then`, act({ keep: false, kept: true }))));
  }
  if (a.waits) out.push(p("muted small sb-drive-waits", `${goneText(a.waits)} ${!a.waits.empty ? "deleted from the folder" : a.waits.empty === a.waits.files ? `${are(a.waits)} empty now` : "deleted from the folder, or empty now"}: the copy has ${a.waits.empty ? `what was in ${them(a.waits)}` : them(a.waits)} for about a day more.`));
  return out;
}
