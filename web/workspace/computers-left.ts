// After a browser is removed, or an account recovered: whom each of the person's computers lets in, by that computer's own
// answer. A browser that was removed may have let others in there, and one that was paired before it said who it is isn't
// touched by a removal in the account. A part of the keys' dialogs (my-files-keys-ui.ts) and of the Sync panel's
// (sync-e2e-panel.ts), before the relay's tokens (relay-left.ts): a computer hears of a removal through those.
//
// - Every computer has its own line: it let go of it ("Removed there", only when it answered that it refuses it), it hasn't
//   confirmed it, or it can't be asked now. There is never one word for all.
// - What a removed browser started there may go on: that is said, with the command that stops all of it on a computer.
// - All that it lets in are listed, newest first, with who let each in. Nothing is chosen, or removed without a press.
import { BROWSERS_RUN } from "./hostlink/drop-at";
import type { PairedAt, PairedOne } from "./hostlink/account-hosts";
import { day, dayOf, h, p, removable, styled, whenWords, type Asker } from "./relay-left";

/** What it needs of the account's hosts (hostlink/account-hosts.ts AccountHosts). */
export type Computers = { paired(): Promise<PairedAt[]>; codeAt(host: string, code: string): PairedOne | null; endAt(host: string, key: string): Promise<"removed" | "no" | "refused" | "away"> };
/** …of a page that has no connection to them: their names. */
export const namesOnly = (l: { id: string; name: string }[]): Computers => ({ paired: async () => l.map((x) => ({ host: x.id, name: x.name, on: false, refuses: false, ones: [] })), codeAt: () => null, endAt: async () => "away" });

/** all that runs at a computer stops, and goes on again: each in a box of its own, as copying both would undo the first at once */
const PAUSE_RUN = "~/.sagebrush-host/bin/current pause", RESUME_RUN = "~/.sagebrush-host/bin/current resume";
const WORDS = {
  runs: "Terminals and agents that browser started may still be running there, and what it left for later, such as queued messages and timed runs, may still start.",
  pause: "To stop all agents, their jobs, terminals, notebooks and sensors on a computer, yours too, run this there. Nothing is deleted. Programs that another service there runs (systemd, cron, a container) go on.",
  resume: "Later, to have them go on:",
  title: "Browsers at your computers",
  what: "Each computer keeps its own list of browsers that may use it, with its terminals and agents. Remove those you don't know.",
  told: "Removed there: this computer answered that it doesn't let it in any more.",
  untold: "This computer hasn't confirmed the removal. Look for it here:",
  away: (gone: boolean) => `Off, or not connected to this page.${gone ? " It will learn of the removal when it's back online, or, with a Sagebrush older than 0.1.39 there, once one of your browsers reaches it. Until then it may still let it in." : ""} To see whom it lets in, and to remove one, run this there:`,
  alone: "It lets in no other browser.",
  since: "Let in since then",
  unknown: "We can't tell if it was let in since",
  count: (n: number) => (n === 0 ? "None was let in since then." : `${n} ${n === 1 ? "was" : "were"} let in since then.`),
  unnamed: (gone: boolean) => `It never said whose it is${gone ? ", so it may be the one you removed" : ""}`,
  other: "It isn't one of your account's browsers",
  still: "You removed it from your account, and it's still let in here",
  under: (name: string) => `Let in by ${name}, which you removed`,
  sure: "It's disconnected at once, and has to be paired again to come back.",
  no: "This computer answered that it has no such browser any more. Look at its list again.",
  refused: "This computer refused, and still lets it in. Remove it there by its code.",
  noAnswer: "No answer, so it may still be let in. Try again.",
};
const nameOf = (d: PairedOne) => d.name || "A browser or app without a name";

/** Asks about them in the dialog `b`. `gone`: the browsers just removed (their places in the account), `name`: the one, by name;
 *  `always`: also when no computer can be asked now. Gives the day that the person said, for the next list. */
export async function askComputers(b: Asker, c: Computers, { gone = [], name, always = false }: { gone?: string[]; name?: string; always?: boolean } = {}): Promise<string> {
  b.say([p("One moment…", "rl-small")]);
  const at = await c.paired();
  if (!at.some((x) => x.on || always)) return "";
  styled();
  const out = new Set(gone), any = gone.length > 0, marks: ((from: number | null) => boolean)[] = [], ended = new Set<string>();
  /** the one that was removed and let this one in, at any remove */
  const under = (host: string, d: PairedOne): PairedOne | null => {
    for (let by = d.by, n = 0; by && n < 100; n++) {
      const x = c.codeAt(host, by);
      if (!x) return null;
      if ((x.id && out.has(x.id)) || ended.has(`${host} ${x.key}`)) return x;
      by = x.by;
    }
    return null;
  };
  const date = h<HTMLInputElement>("input", { type: "date" }), count = p("", "rl-small");
  count.setAttribute("role", "status");
  const mark = () => {
    const from = dayOf(date.value), n = marks.filter((f) => f(from)).length;
    count.textContent = from === null ? "" : WORDS.count(n);
  };
  const rows = at.flatMap((x) => {
    const head = h("h3", { textContent: x.name });
    if (!x.on) return [head, p(WORDS.away(any), any ? "rl-bad" : ""), h("pre", { textContent: BROWSERS_RUN })];
    return [head, ...(any ? [p(x.refuses ? WORDS.told : WORDS.untold, x.refuses ? "" : "rl-bad")] : []),
      ...(x.ones.some((d) => !d.current) ? [] : [p(WORDS.alone)]),
      ...[...x.ones].sort((a, z) => z.added - a.added).map((d) => {
        const by = d.by ? c.codeAt(x.host, d.by) : null;
        const about = [d.added ? `let in ${day(d.added / 1000)}` : "", d.by ? `by ${by ? (by.current ? "this browser" : `“${nameOf(by)}”`) : "one that isn't there any more"}` : "", d.lastUsed ? `last used ${day(d.lastUsed / 1000)}` : "", d.code].filter(Boolean).join(" · ");
        const line = removable({ name: d.current ? `${nameOf(d)} (this browser)` : nameOf(d), about, sure: () => [WORDS.sure], done: "Removed there",
          end: d.current ? null : async () => {
            const r = await c.endAt(x.host, d.key);
            if (r !== "removed") return r === "no" ? WORDS.no : r === "refused" ? WORDS.refused : WORDS.noAnswer;
            ended.add(`${x.host} ${d.key}`);
            // (what it let in stays, and is marked now)
            queueMicrotask(mark);
            return "";
          } });
        if (!d.current) marks.push((from) => {
          const over = under(x.host, d), since = from !== null && d.added >= from * 1000, bad = over ? WORDS.under(`“${nameOf(over)}”`) : d.whose === "removed" ? WORDS.still : d.whose === "unnamed" ? WORDS.unnamed(any && !x.refuses) : d.whose === "other" ? WORDS.other : "";
          line.mark([bad, from === null || !d.added ? WORDS.unknown : since ? WORDS.since : ""].filter(Boolean).join(". "), !!bad || since);
          return since;
        });
        return line.row;
      })];
  });
  date.oninput = mark;
  mark();
  const stop = any ? [h("div", {}, p(WORDS.runs), p(WORDS.pause), h("pre", { textContent: PAUSE_RUN }), p(WORDS.resume), h("pre", { textContent: RESUME_RUN }))] : [];
  b.name(WORDS.title);
  await b.ask([p(WORDS.what), ...(at.some((x) => x.on) ? [h("label", { className: "rl-when" }, whenWords(name), " ", date), count] : []), h("div", { className: "rl-list" }, ...rows), ...stop], [{ label: "Done", primary: true }], { escape: false });
  return date.value;
}
