// What was written in this browser for all the person's agents while nobody was signed in, asked about once somebody is; or
// by someone whose sign-in is over, as a first host is paired (hostlink/sign-out.ts, COPY_WHOSE): theirs, or deleted. Until
// they say, no host and no agent is given it.
import { COPY_WHOSE, HOSTS_FORGOTTEN } from "../../workspace/hostlink/sign-out";
import { cut, el, HIDDEN, plural } from "../window/window";

/** What was written here: how many notes and posts, and the words of each. */
export type Here = { notes: number; posts: number; words: string[] };
/** A text's first line with something in it, and nothing that doesn't show. */
const firstLine = (s: string) => cut(s.split(/[\n\r\u2028\u2029]/).map((l) => l.replace(HIDDEN, "").replace(/\p{C}/gu, " ").replace(/\s+/g, " ").trim()).find(Boolean) ?? "", 90);

/** true: theirs; false: delete it; null: not said (closed, or signed out meanwhile); "elsewhere": said in another tab. */
export function askWhose(here: Here): Promise<boolean | null | "elsewhere"> {
  return new Promise((done) => {
    // (by the person's own press, not a script's: it makes what's there their word)
    const say = (label: string, yes: boolean, cls: string) => { const b = el("button", cls, { type: "button" }, label); b.onclick = (e: MouseEvent) => { if (e.isTrusted) over(yes); }; return b; };
    const what = [here.notes && plural(here.notes, "note"), here.posts && plural(here.posts, "post")].filter(Boolean).join(" and ") || "something";
    const lines = here.words.map(firstLine).filter(Boolean).slice(0, 3), title = el("h3", "", { id: "sb-whose-t", tabIndex: -1 }, "Are these yours?");
    const d = el("dialog", "arts-dlg sb-hosts-dlg sb-whose", { "aria-labelledby": "sb-whose-t", "aria-describedby": "sb-whose-p" },
      title,
      el("p", "", { id: "sb-whose-p" }, `Already written in this browser: ${what}. Keep them as yours, or delete them?`),
      lines.length > 0 && el("ul", "", {}, ...lines.map((l) => el("li", "", { dir: "auto" }, l))),
      el("div", "row", {}, say("Delete them", false, "sb-no"), " ", say("Keep them", true, "sb-yes")));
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
    // (it opens by itself, maybe as they type: no answer has the focus, so no key meant for something else is one)
    d.showModal(); title.focus();
  });
}
