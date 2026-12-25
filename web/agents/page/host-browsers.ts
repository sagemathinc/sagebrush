// The browsers and apps a host is paired with, in its own window (host-page.ts, Details): a line each, this one first, the
// others by when they last used it, each of those with Remove: the host ends its connections, refuses it from then on,
// and ends what runs there for it alone (its device.remove verb). As last known while the host isn't connected, with
// nothing to press. What came of it is said below the list: a toast would be behind the window.
import type { Device, HostFacts } from "./host-facts";
import type { HostLink } from "./host-live";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const day = (t: number) => new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
const nameOf = (d: Device) => d.name || "a browser or app without a name";
const lineOf = (d: Device) => (d.current ? `${nameOf(d)} (this browser)` : d.lastUsed ? `${nameOf(d)}, last used ${day(d.lastUsed)}` : nameOf(d));

export function pairedBrowsers(link: HostLink, facts: HostFacts): { el: HTMLElement; note: HTMLElement; draw: () => void } {
  const host = link.record.name, list = el("dd", { className: "hp-paired", tabIndex: -1 }), note = el("p", { className: "muted hp-paired-note" });
  note.setAttribute("role", "status");
  let drawn = "", removing = "";
  async function remove(d: Device) {
    if (removing) return;
    const which = `${lineOf(d)}${d.added ? `, paired ${day(d.added)}` : ""}`;
    if (!confirm(`Remove ${which} from ${host}? It's disconnected at once and has to be paired again to come back${facts.ends ? "; notebooks and terminals only it uses there end" : ""}; agents' work goes on.`)) return;
    // (the connection as it is after the question: it may have been opened anew meanwhile)
    const c = link.client;
    if (!c) { note.textContent = `Not removed: ${host} isn't connected.`; return; }
    removing = d.key!; note.textContent = ""; draw();
    const r = await c.call("device.remove", { key: d.key });
    removing = "";
    const said = typeof r.error?.message === "string" ? r.error.message.replace(/\p{C}/gu, " ").trim().slice(0, 300) : "";
    note.textContent = r.result ? `Removed ${nameOf(d)}.` : r.error ? `Not removed: ${said || "the host refused"}.` : `${host} didn't answer, so ${nameOf(d)} may not be removed yet: look at the list again once it's connected.`;
    draw();
    await facts.ask();
  }
  function draw() {
    const ds = facts.devices, on = !!link.client, words = ds ? "" : on ? "…" : `shown when ${host} is connected`;
    // (the same as is drawn: left alone, the keyboard with it)
    const now = JSON.stringify([ds, on, words, removing]);
    if (now === drawn) return;
    drawn = now;
    if (!ds) { list.textContent = words; return; }
    const at = list.contains(document.activeElement) ? [...list.querySelectorAll("button")].findIndex((b) => b === document.activeElement) : -1, had = list.contains(document.activeElement);
    list.replaceChildren(...[...ds].sort((a, b) => Number(b.current) - Number(a.current) || b.lastUsed - a.lastUsed).map((d) => {
      const row = el("div", { className: "hp-b" }, el("span", { textContent: lineOf(d), title: d.added ? `Paired ${day(d.added)}` : "" }));
      if (d.key && !d.current && on) {
        const b = el("button", { type: "button", textContent: "Remove", disabled: !!removing, onclick: () => void remove(d) });
        b.setAttribute("aria-label", `Remove ${lineOf(d)}`);
        row.append(b);
      }
      return row;
    }));
    // (the keyboard on the next one's button, or on the list)
    if (had) { const bs = [...list.querySelectorAll("button")].filter((b) => !b.disabled); (bs[Math.min(Math.max(at, 0), bs.length - 1)] ?? list).focus(); }
  }
  return { el: list, note, draw };
}
