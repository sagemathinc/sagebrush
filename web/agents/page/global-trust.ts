// In the Memory window: the other browsers whose records are here, which only the person can say are theirs (host/docs/
// global.md, "Whose word it is"). Until they do, what those signed waits, as anything does that says it's the person's.
import { ago, el } from "../window/window";
import { toast } from "./dom";
import { globalNow } from "./global";
import { ourHosts } from "./host-live";

const busy = new Set<string>();
/** A line for each, with its code to compare with the one that browser shows. */
export function strangers(): HTMLElement[] {
  const p = globalNow();
  if (!p) return [];
  return p.copy.strangers().map((s) => {
    const say = (label: string, mine: boolean, cls: string) => {
      const b = el("button", cls, { type: "button", "data-key": `browser ${mine} ${s.key.slice(-8)}`, disabled: busy.has(s.key) }, label);
      // (by the person's own press, not a script's)
      b.onclick = (e: MouseEvent) => { if (!e.isTrusted || busy.has(s.key)) return; busy.add(s.key); b.disabled = true; p.copy.vouch(s.key, mine).catch((x: Error) => toast(`That couldn't be kept: ${x.message}`, 6000)).finally(() => busy.delete(s.key)); };
      return b;
    };
    return el("section", "mem-browser", { "data-code": s.code },
      el("p", "", {}, `Another browser signed ${s.count === 1 ? "something" : `${s.count} things`} here as you, ${ago(s.last)}. Its Memory window shows the code `, el("b", "", {}, s.code), " if it's yours."),
      el("div", "mem-acts", {}, say("It's my browser", true, "btn primary"), say("It isn't", false, "btn")));
  });
}
/** This browser's own code, for the person to compare in another: once there may be one that asks, by a computer they
 *  share or by what it signed here. */
export function ownCode(): HTMLElement[] {
  const p = globalNow();
  if (!p || !(ourHosts()?.length || p.copy.strangers().length || [...p.copy.all()].some((k) => "key" in k.rec.by && k.rec.by.key !== p.copy.key))) return [];
  return [el("p", "mem-none mem-code", {}, `This browser's code: ${p.copy.code}. If another browser of yours asks whether this one is yours, it shows the same code.`)];
}
