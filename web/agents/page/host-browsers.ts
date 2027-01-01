// The browsers and apps a host is paired with, in its own window (host-page.ts, Details): a line each, this one first, the
// others by when they last used it, the ones signed out last, each with its code (a browser gives its own name, so two may have the same) and those
// another one added with that one's name; each other one has Remove: the host ends its connections, refuses it from then on,
// and ends what runs there for it alone (its device.remove verb). As last known while the host isn't connected, with
// nothing to press. What came of it is said below the list: a toast would be behind the window. The ones it let in stay, and are named before and after; or
// they go with it, by a second button where it let in any (a phone that's lost, say): all but this browser and what this one let in.
import { type Chain, type Device, type HostFacts, letInOf } from "./host-facts";
import type { HostLink } from "./host-live";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const day = (t: number) => new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
const nameOf = (d: Device) => d.name || "a browser or app without a name";
const gone = (d: Device) => !!d.out || !!d.idle;
const lineOf = (d: Device) => (d.current ? `${nameOf(d)} (this browser)` : d.out ? `${nameOf(d)}, signed out ${day(d.out)}` : d.idle ? `${nameOf(d)}, last used ${day(d.lastUsed)}, so it has to be paired again` : d.lastUsed ? `${nameOf(d)}, last used ${day(d.lastUsed)}` : nameOf(d));

const when = (t: number) => new Date(t).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
/** Said above the browsers, where the host can't go by the account's own list of them; "": all is well. */
export const chainSaid = (c: Chain | null, host: string): string => (!c ? ""
  : c.state === "silent" && c.fault === "token" ? `The site refuses the relay token on ${host}, so ${host} doesn't hear which of your browsers you remove from your account${c.heard ? `. The last it heard was ${when(c.heard)}` : ""}. Remove them here too, or give ${host} a new token: the command sagebrush-host browsers, run on it, says how. The browsers below can still connect. A new one can't until then.`
  : c.state === "silent" && c.fault === "answer" ? `${host} asks the site which of your browsers you removed, and can't use its answer${c.heard ? `. The last it heard was ${when(c.heard)}` : ""}. Remove them here too. The browsers below can still connect. A new one can't until the site gives an answer ${host} can use.`
  : c.state === "silent" ? `${host} asks the site which of your browsers you removed, and has had no answer${c.heard || c.since ? ` since ${when(c.heard || c.since)}` : ""}. The browsers below can still connect. A new one can't until the site answers.`
  : c.state === "other" ? `The relay token on ${host} belongs to another account than the browsers below. If you remove one of them from your account, ${host} isn't told: remove it here too, or give ${host} a token of your own account.`
  : `${c.state === "anew" ? `Your account's keys were begun anew, and ${host} knows your browsers by the old ones` : `The site's list of your browsers isn't one ${host} can rely on`}, so no browser can connect to it from another computer. To go on, make a new link on ${host} itself and open it in your browser.`);

/** …and which of them the host can't find in that list: paired before browsers said who they are, or without an account. */
export const namelessSaid = (ds: Device[], host: string): string => {
  const l = ds.filter((d) => d.nameless && !gone(d)), others = l.filter((d) => !d.current), one = l.length === 1;
  if (!l.length) return "";
  const names = l.map((d) => (d.current ? "this browser" : `${nameOf(d)}${d.code ? ` (${d.code})` : ""}`)).join(", ");
  return `${host} can't tell which of your account's browsers ${one ? "this one is" : "these are"}: ${names}. If you remove ${one ? "it" : "one of them"} from your account, ${host} still lets it in. ${others.length ? `Open Sagebrush in ${one ? "it" : "each of them"}, signed in to your account and approved there, and ${host} knows. Or remove ${one ? "it" : "those you don't use"} here: with a new link made on ${host} ${one ? "it" : "one"} can be paired again` : `Sign in to your account here, and ${host} knows`}.`;
};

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
  const and = (l: string[]) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l.at(-1)}`);
  /** These, which one that's removed let in, stay as it goes: said before, as the list has them, and after, as the host answers. */
  const stay = (its: Device[]) => {
    const paired = its.filter((x) => !gone(x)), out = its.filter(gone);
    return (paired.length ? ` It let in ${and(paired.map((x) => `${nameOf(x)} (${x.code})`))}: ${paired.length === 1 ? "that one stays paired until you remove it" : "those stay paired until you remove them"} too.` : "")
      + (out.length ? ` It ${paired.length ? "also " : ""}let in ${and(out.map((x) => `${lineOf(x)} (${x.code})`))}.` : "");
  };
  /** Those that one let in and that go with it, as the list has them: not this browser, nor what this one let in. */
  const goWith = (d: Device) => { const me = facts.devices?.find((x) => x.current); return (facts.devices ?? []).filter((x) => x.code && x.code !== d.code && !x.current && d.letIn?.includes(x.code) && !me?.letIn?.includes(x.code)); };
  const named = (l: Device[]) => and(l.map((x) => `${lineOf(x)} (${x.code})`));
  async function remove(d: Device, all = false) {
    if (removing) return;
    const which = `${lineOf(d)}${d.added ? `, paired ${day(d.added)}` : ""}${d.code ? `, code ${d.code},` : ""}`;
    // (a host from before removals ended anything: said, for it's the reason to remove one you don't have any more)
    const ends = facts.ends ? "notebooks and terminals only it uses there end, a shared terminal stays open" : `what it runs there goes on, for ${host} is of an older version: update it first to have that end too`;
    const its = stay((facts.devices ?? []).filter((x) => x.code && x.code !== d.code && !x.current && d.letIn?.includes(x.code)));
    const go = all ? goWith(d) : [];
    if (all && !confirm(`Remove ${which} from ${host}, and with it all that it let in: ${named(go)}? They're disconnected at once and have to be paired again to come back; notebooks and terminals only they use there end, a shared terminal stays open. Agents' work goes on. This browser stays${facts.devices?.find((x) => x.current)?.letIn?.length ? ", and those it let in" : ""}.`)) return;
    if (!all && !confirm(gone(d) ? `Remove ${which} from ${host}? It can't connect any more as it is. What it said of your other computers no longer counts on ${host} then.${its}` : `Remove ${which} from ${host}? It's disconnected at once and has to be paired again to come back; ${ends}. Agents' work goes on.${its}`)) return;
    // (the connection as it is after the question: it may have been opened anew meanwhile)
    const c = link.client;
    if (!c) { note.textContent = `Not removed: ${host} isn't connected.`; return; }
    removing = d.key!; note.textContent = ""; draw();
    const r = await c.call("device.remove", { key: d.key, ...(all ? { its: true } : {}) });
    removing = "";
    const said = typeof r.error?.message === "string" ? r.error.message.replace(/\p{C}/gu, " ").trim().slice(0, 300) : "";
    note.textContent = r.result ? ((r.result as { removed?: unknown }).removed === false ? `Nothing was changed: ${nameOf(d)} isn't in ${host}'s list any more as it was shown here. Look at the list as it is now.` : all ? `Removed ${nameOf(d)}${((l) => (l.length ? `, and with it ${named(l)}` : ". It had let in nobody else"))(letInOf(r.result, "also"))}. If it's lost, remove it from your account too: this was for ${host} alone.` : `Removed ${nameOf(d)}.${stay(letInOf(r.result))}`) : r.error ? `Not removed: ${said || "it refused"}.` : `${host} didn't answer, so ${nameOf(d)} may not be removed yet: look at the list again once it's connected.`;
    draw();
    await facts.changed();
  }
  function draw() {
    const ds = facts.devices, on = !!link.client, words = ds ? "" : on ? "…" : `shown when ${host} is connected`;
    // (the same as is drawn: left alone, the keyboard with it)
    const now = JSON.stringify([ds, on, words, removing, facts.withIts, facts.chain, facts.asks]);
    if (now === drawn) return;
    drawn = now;
    if (!ds) { list.textContent = words; return; }
    const had = list.contains(document.activeElement), its = [...list.querySelectorAll("button")], at = its.findIndex((b) => b === document.activeElement);
    if (at >= 0) next = [...its.slice(at), ...its.slice(0, at).reverse()].map((b) => b.dataset.key!);
    else if (!had) next = [];
    const says = on ? chainSaid(facts.chain, host) : "";
    const whose = on && facts.asks ? namelessSaid(ds, host) : "";
    list.replaceChildren(...[says, whose].filter(Boolean).map((textContent) => el("p", { className: "hp-chain", textContent })), ...[...ds].sort((a, b) => Number(b.current) - Number(a.current) || Number(gone(a)) - Number(gone(b)) || b.lastUsed - a.lastUsed).map((d) => {
      const row = el("div", { className: "hp-b" }, el("span", { textContent: lineOf(d), title: d.added ? `Paired ${day(d.added)}` : "" }));
      const more = [d.code, byOf(d)].filter(Boolean).join(", ");
      if (more) row.firstElementChild!.append(el("small", { textContent: more }));
      if (d.key && !d.current && on) {
        const b = el("button", { type: "button", textContent: "Remove", disabled: !!removing, onclick: () => void remove(d) });
        b.dataset.key = d.key;
        b.setAttribute("aria-label", `Remove ${lineOf(d)}${d.code ? `, code ${d.code}` : ""}`);
        row.append(b);
        const n = facts.withIts ? goWith(d).length : 0;
        if (n) {
          const w = el("button", { type: "button", className: "hp-its", textContent: `Remove with the ${n === 1 ? "one" : n} it let in`, disabled: !!removing, onclick: () => void remove(d, true) });
          w.dataset.key = `${d.key} its`;
          w.setAttribute("aria-label", `Remove ${lineOf(d)}${d.code ? `, code ${d.code}` : ""}, with the ${n === 1 ? "one" : n} it let in`);
          row.append(w);
        }
      }
      return row;
    }));
    // (the keyboard stays on its browser's button; that one gone, the next one's, or the list, as while one is being removed)
    if (had) { const bs = [...list.querySelectorAll("button")].filter((b) => !b.disabled); (next.map((k) => bs.find((b) => b.dataset.key === k)).find(Boolean) ?? list).focus(); }
  }
  return { el: list, note, draw };
}
