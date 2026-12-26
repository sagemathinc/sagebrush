// What was written in this browser for all the person's agents while nobody was signed in, asked about once somebody is
// (hostlink/sign-out.ts, COPY_WHOSE): theirs, or deleted. Until they say, no host and no agent is given it.
import { COPY_WHOSE, HOSTS_FORGOTTEN } from "../../workspace/hostlink/sign-out";
import { el } from "../window/window";

/** true: theirs; false: delete it; null: not said (closed, or signed out meanwhile); "elsewhere": said in another tab. */
export function askWhose(): Promise<boolean | null | "elsewhere"> {
  return new Promise((done) => {
    // (by the person's own press, not a script's: it makes what's there their word)
    const say = (label: string, yes: boolean, cls: string) => { const b = el("button", cls, { type: "button" }, label); b.onclick = (e: MouseEvent) => { if (e.isTrusted) over(yes); }; return b; };
    const keep = say("Keep them", true, "sb-yes"), d = el("dialog", "arts-dlg sb-hosts-dlg sb-whose", { "aria-labelledby": "sb-whose-t" },
      el("h3", "", { id: "sb-whose-t" }, "Are these yours?"),
      el("p", "", {}, "Notes were written in this browser before you signed in. Keep them as yours, or delete them?"),
      el("div", "row", {}, say("Delete them", false, "sb-no"), " ", keep));
    let said = false;
    const over = (r: boolean | null | "elsewhere") => {
      if (said) return;
      said = true;
      window.removeEventListener(HOSTS_FORGOTTEN, out); window.removeEventListener("storage", other);
      d.close(); d.remove(); done(r);
    };
    const out = () => over(null), other = (e: StorageEvent) => { if ((e.key === COPY_WHOSE && e.newValue === null) || e.key === null) over("elsewhere"); };
    window.addEventListener(HOSTS_FORGOTTEN, out); window.addEventListener("storage", other);
    d.addEventListener("close", () => over(null));
    document.body.append(d);
    d.showModal(); keep.focus();
  });
}
