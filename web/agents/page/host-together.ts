// Whether a host works with the person's others (host/docs/global.md), in its own window (host-page.ts, Details): a switch,
// and which of them it's connected to, as the host says it. The person's word is signed by this page (global.ts), and the
// host goes by that.
import { sayTogether } from "./global";
import type { HostLink } from "./host-live";

type Said = { on: boolean; relay: boolean; hosts: { name: string; connected: boolean }[] };
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const names = (l: Said["hosts"]) => l.map((h) => h.name).join(", ");

export function together(link: HostLink): { el: HTMLElement; box: HTMLInputElement; draw: () => void; told: (method: string) => void } {
  const host = link.record.name, box = el("input", { type: "checkbox" }), line = el("small"), dd = el("dd", { className: "hp-together" }, el("label", {}, box, el("span", { textContent: "Its agents share notes and the board with your other computers, and write to agents there that have the same tag, with no page open" })), line);
  let said: Said | null = null, gen = -1, busy = false, why = "";
  line.setAttribute("role", "status");
  async function ask() {
    const c = link.client;
    if (!c) return;
    const r = (await c.call("peer.list", {})).result as Said | undefined;
    if (link.client !== c || !Array.isArray(r?.hosts)) return;
    said = { on: r.on === true, relay: r.relay === true, hosts: r.hosts.slice(0, 40).map((h) => ({ name: String(h?.name).replace(/\p{C}/gu, "").slice(0, 80), connected: h?.connected === true })) };
    busy = false;
    draw();
  }
  box.onchange = async () => {
    const on = box.checked;
    busy = true; why = ""; draw();
    // (the host says how it is once it has this: peer.changed)
    if (!(await sayTogether(link.record, on))) { busy = false; why = "It couldn't be changed: this browser can't open what it keeps for every computer now."; }
    draw();
    setTimeout(() => void ask(), 3000);
  };
  function draw() {
    if (link.client && link.gen !== gen) { gen = link.gen; void ask(); }
    const on = said?.hosts.filter((h) => h.connected) ?? [], off = said?.hosts.filter((h) => !h.connected) ?? [];
    box.disabled = busy || !said || !link.client;
    if (!busy) box.checked = !!said?.on;
    line.textContent = why || (!said ? (link.client ? "…" : `Shown when ${host} is connected.`) : busy || !said.on ? "" : !said.relay ? "It isn't on a relay, so it reaches none." : !said.hosts.length ? "You have no other computer that does." : [on.length && `Connected to ${names(on)}.`, off.length && `Not connected now: ${names(off)}.`].filter(Boolean).join(" "));
  }
  return { el: dd, box, draw, told: (method) => { if (method === "peer.changed") void ask(); } };
}
