// The browsers and apps a host is paired with, in its own window (host-page.ts, Details): a line each, this one first, the
// others by when they last used it, the ones signed out last, each with its code (a browser gives its own name, so two may have the same) and those
// another one added with that one's name; each other one has Remove: the host ends its connections, refuses it from then on,
// and ends what runs there for it alone (its device.remove verb). As last known while the host isn't connected, with
// nothing to press. What came of it is said below the list: a toast would be behind the window.
import type { Device, HostFacts } from "./host-facts";
import type { HostLink } from "./host-live";
import { keepThem, letInByNow } from "./outside";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const day = (t: number) => new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
const nameOf = (d: Device) => d.name || "a browser or app without a name";
const gone = (d: Device) => !!d.out || !!d.idle;
const lineOf = (d: Device) => (d.current ? `${nameOf(d)} (this browser)` : d.out ? `${nameOf(d)}, signed out ${day(d.out)}` : d.idle ? `${nameOf(d)}, last used ${day(d.lastUsed)}, so it has to be paired again` : d.lastUsed ? `${nameOf(d)}, last used ${day(d.lastUsed)}` : nameOf(d));

export function pairedBrowsers(link: HostLink, facts: HostFacts): { el: HTMLElement; note: HTMLElement; draw: () => void } {
  const host = link.record.name, list = el("dd", { className: "hp-paired", tabIndex: -1 }), note = el("p", { className: "muted hp-paired-note" });
  note.setAttribute("role", "status");
  let drawn = "", removing = "";
  /** The browsers whose button the keyboard goes to: the one it's on, then those after it, then those before. */
  let next: string[] = [];
  const byOf = (d: Device) => {
    if (!d.addedBy) return "";
    const by = facts.devices?.find((x) => x.code === d.addedBy);
    return `added by ${by ? (by.current ? "this browser" : nameOf(by)) : "one that isn't in this list any more"}${by?.current ? "" : ` (${d.addedBy})`}`;
  };
  /** The agents outside that only this one let in: which of them this browser lets in from now on; null: nothing is removed.
   *  None is chosen already: one the person doesn't know is a reason to remove the browser. */
  async function whichStay(d: Device): Promise<string[] | null> {
    const its = await letInByNow(d.signer);
    if (!its.length) return [];
    return new Promise((done) => {
      const x = el("dialog", { className: "arts-dlg host-chat-dlg ou-stay" }), end = (l: string[] | null) => { done(l); x.close(); };
      const ticks = its.map((a) => { const t = el("input", { type: "checkbox", value: a.key }); return el("label", { className: "hcs-may" }, t, el("span", {}, a.name, el("small", { className: "muted", textContent: `on ${a.computer}` }))); });
      x.append(el("h3", { textContent: "Agents outside it let in" }), el("p", { textContent: `Only ${nameOf(d)} let ${its.length === 1 ? "this agent" : "these agents"} in, so with it ${its.length === 1 ? "it ends" : "they end"} on ${host}. Tick what should stay: this browser lets it in from now on. Leave out any you don't know.` }), ...ticks,
        el("div", { className: "row" }, el("button", { type: "button", textContent: "Cancel", onclick: () => end(null) }), el("button", { type: "button", className: "primary", textContent: "Continue", onclick: () => end(ticks.flatMap((l) => { const t = l.querySelector("input")!; return t.checked ? [t.value] : []; })) })));
      x.addEventListener("close", () => { x.remove(); done(null); });
      document.body.append(x);
      x.showModal();
    });
  }
  async function remove(d: Device) {
    if (removing) return;
    const stay = await whichStay(d);
    if (!stay || removing) return;
    const which = `${lineOf(d)}${d.added ? `, paired ${day(d.added)}` : ""}${d.code ? `, code ${d.code},` : ""}`;
    // (a host from before removals ended anything: said, for it's the reason to remove one you don't have any more)
    const ends = facts.ends ? "notebooks and terminals only it uses there end, a shared terminal stays open" : `what it runs there goes on, for ${host} is of an older version: update it first to have that end too`;
    if (!confirm(gone(d) ? `Remove ${which} from ${host}? It can't connect any more as it is. What it said of your other hosts no longer counts on ${host} then.` : `Remove ${which} from ${host}? It's disconnected at once and has to be paired again to come back; ${ends}. Agents' work goes on.`)) return;
    // (the connection as it is after the question: it may have been opened anew meanwhile)
    const c = link.client;
    if (!c) { note.textContent = `Not removed: ${host} is offline.`; return; }
    removing = d.key!; note.textContent = ""; draw();
    // (first, so none of them is cut off in between)
    const unkept = stay.length ? await keepThem(stay) : null;
    if (unkept) { removing = ""; note.textContent = `Not removed: ${unkept}`; draw(); return; }
    const r = await c.call("device.remove", { key: d.key });
    removing = "";
    const said = typeof r.error?.message === "string" ? r.error.message.replace(/\p{C}/gu, " ").trim().slice(0, 300) : "";
    note.textContent = r.result ? ((r.result as { removed?: unknown }).removed === false ? `Nothing was changed: ${nameOf(d)} isn't in ${host}'s list any more as it was shown here. Look at the list as it is now.` : `Removed ${nameOf(d)}.`) : r.error ? `Not removed: ${said || "the host refused"}.` : `${host} didn't answer, so ${nameOf(d)} may not be removed yet: look at the list again once it's connected.`;
    draw();
    await facts.changed();
  }
  function draw() {
    const ds = facts.devices, on = !!link.client, words = ds ? "" : on ? "…" : `shown when ${host} is connected`;
    // (the same as is drawn: left alone, the keyboard with it)
    const now = JSON.stringify([ds, on, words, removing]);
    if (now === drawn) return;
    drawn = now;
    if (!ds) { list.textContent = words; return; }
    const had = list.contains(document.activeElement), its = [...list.querySelectorAll("button")], at = its.findIndex((b) => b === document.activeElement);
    if (at >= 0) next = [...its.slice(at), ...its.slice(0, at).reverse()].map((b) => b.dataset.key!);
    else if (!had) next = [];
    list.replaceChildren(...[...ds].sort((a, b) => Number(b.current) - Number(a.current) || Number(gone(a)) - Number(gone(b)) || b.lastUsed - a.lastUsed).map((d) => {
      const row = el("div", { className: "hp-b" }, el("span", { textContent: lineOf(d), title: d.added ? `Paired ${day(d.added)}` : "" }));
      const more = [d.code, byOf(d)].filter(Boolean).join(", ");
      if (more) row.firstElementChild!.append(el("small", { textContent: more }));
      if (d.key && !d.current && on) {
        const b = el("button", { type: "button", textContent: "Remove", disabled: !!removing, onclick: () => void remove(d) });
        b.dataset.key = d.key;
        b.setAttribute("aria-label", `Remove ${lineOf(d)}${d.code ? `, code ${d.code}` : ""}`);
        row.append(b);
      }
      return row;
    }));
    // (the keyboard stays on its browser's button; that one gone, the next one's, or the list, as while one is being removed)
    if (had) { const bs = [...list.querySelectorAll("button")].filter((b) => !b.disabled); (next.map((k) => bs.find((b) => b.dataset.key === k)).find(Boolean) ?? list).focus(); }
  }
  return { el: list, note, draw };
}
