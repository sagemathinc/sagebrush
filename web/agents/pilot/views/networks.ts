// ---- networks (C7, C8): a picture of each network, its edges weighted by the messages they carried; a pause per network
import { B, $, esc, href, setRegion, regions, STATUS_WORD, toast, dialog, confirmDialog } from "../shell";
let netRange: "15m" | "1h" | "24h" | "7d" | "all" = "24h";
const NET_RANGE = { "15m": ["15 minutes", 15 * 60_000], "1h": ["1 hour", 3_600_000], "24h": ["24 hours", 86_400_000], "7d": ["7 days", 7 * 86_400_000], all: ["all time", Infinity] } as const;
export function networksView() {
  return `<main class="page wide"><h1>Agent networks</h1>
    <p class="muted">A network is who may message whom: everyone with everyone (a swarm, a complete graph), or members with a hub only (a coordinator and its workers, a star). On one host messages go over its local bus, across hosts through the relay.</p>
    <div class="row controls"><span class="muted">messages in</span><div class="seg">${(Object.keys(NET_RANGE) as (keyof typeof NET_RANGE)[]).map((r) => `<button type="button" data-netrange="${r}" class="${netRange === r ? "on" : ""}">${NET_RANGE[r][0]}</button>`).join("")}</div><span class="spacer"></span><button class="small primary" id="net-new">+ New network</button></div>
    <div data-region="nets" class="nets"></div></main>`;
}
function netCards() {
  const t0 = B.now - NET_RANGE[netRange][1], msgs = B.messages.filter((m) => m.t >= t0 && m.from !== "you");
  return B.networks.map((n) => {
    const ids = n.members.filter((id) => B.agent(id)), names = new Map(ids.map((id) => [B.agent(id)!.name, id])), count = new Map<string, number>();
    for (const m of msgs) { const a = m.from, b = m.to; if (!names.has(a) || !names.has(b)) continue; const k = a < b ? `${a}|${b}` : `${b}|${a}`; count.set(k, (count.get(k) ?? 0) + 1); }
    const total = [...count.values()].reduce((x, y) => x + y, 0), waiting = B.messages.filter((m) => m.state === "queued" && names.has(m.to) && names.has(m.from)).length;
    const hub = n.rule === "via-coordinator" ? n.coordinator : undefined;
    return `<section class="card net ${n.paused ? "paused" : ""}"><div class="row"><b>${esc(n.name)}</b><span class="pill2">${hub ? "star" : "complete"}</span><span class="spacer"></span>
        <button class="small ${n.paused ? "primary" : ""}" data-net-pause="${n.id}" title="${n.paused ? "Members take turns again; waiting messages are delivered" : "Every member stops its running turn and takes no new one; messages wait"}">${n.paused ? "Resume" : "Pause"}</button>${n.name === "default" ? "" : `<button class="small quiet" data-net-del="${n.id}">Remove</button>`}</div>
      <div class="muted">${ids.length} agents · ${hub ? `through ${esc(B.agent(hub)?.name ?? "?")}` : "everyone with everyone"} · ${total.toLocaleString()} messages</div>
      ${n.paused ? `<div class="banner warn">Paused: members stopped their running turns and take no new ones. ${waiting} message${waiting === 1 ? "" : "s"} waiting.</div>` : ""}
      ${netGraph(ids, hub, count)}</section>`;
  }).join("") || `<div class="muted">No networks.</div>`;
}
/** the network as Sagebrush's notebooks draw a graph: round vertices, straight edges; an edge's width and label are its messages */
function netGraph(ids: string[], hub: string | undefined, count: Map<string, number>) {
  const n = ids.length; if (!n) return "";
  const W = 760, Hh = n <= 4 ? 260 : n > 24 ? 640 : 460, cx = W / 2, cy = Hh / 2, longest = Math.max(...ids.map((id) => B.agent(id)!.name.length)), R = Math.min(cx, cy) - longest * 6.6 - 24, pos = new Map<string, [number, number]>();
  const ring = hub ? ids.filter((x) => x !== hub) : ids;
  ring.forEach((id, i) => { const a = -Math.PI / 2 + (2 * Math.PI * i) / ring.length; pos.set(id, [cx + R * Math.cos(a), cy + R * Math.sin(a)]); });
  if (hub) pos.set(hub, [cx, cy]);
  const name = (id: string) => B.agent(id)!.name, max = Math.max(1, ...count.values());
  const pairs: [string, string][] = [];
  if (hub) for (const id of ring) pairs.push([hub, id]); else for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) pairs.push([ids[i], ids[j]]);
  const key = (a: string, b: string) => { const x = name(a), y = name(b); return x < y ? `${x}|${y}` : `${y}|${x}`; };
  // (a big complete graph draws only the edges that carried messages; the busiest few are labelled)
  const labelled = new Set([...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, n > 12 ? 8 : 40).map(([k]) => k));
  const edges = pairs.map(([a, b]) => { const c = count.get(key(a, b)) ?? 0; if (!c && !hub && n > 12) return ""; const [x1, y1] = pos.get(a)!, [x2, y2] = pos.get(b)!, w = c ? 0.8 + 3.2 * Math.sqrt(c / max) : 0.7;
    return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${c ? "#2f5d50" : "#c9c3b6"}" stroke-opacity="${c ? 0.75 : 0.6}" stroke-width="${w.toFixed(1)}"><title>${esc(name(a))} ↔ ${esc(name(b))}: ${c} message${c === 1 ? "" : "s"}</title></line>${c && labelled.has(key(a, b)) ? `<text x="${((x1 + x2) / 2).toFixed(1)}" y="${((y1 + y2) / 2 - 3).toFixed(1)}" class="elab">${c}</text>` : ""}`; }).join("");
  const r = n > 30 ? 9 : n > 14 ? 12 : 16;
  // (names point outward from the circle, so even 50 of them don't overlap)
  const label = (id: string, x: number, y: number) => {
    if (id === hub) return `<text x="${x.toFixed(1)}" y="${(y + r + 20).toFixed(1)}" text-anchor="middle" class="vlab hub">${esc(name(id))}</text>`;
    const ang = Math.atan2(y - cy, x - cx), deg = (ang * 180) / Math.PI, left = Math.cos(ang) < 0, lx = x + (r + 5) * Math.cos(ang), ly = y + (r + 5) * Math.sin(ang);
    return `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" dy="3.5" text-anchor="${left ? "end" : "start"}" transform="rotate(${(left ? deg + 180 : deg).toFixed(1)} ${lx.toFixed(1)} ${ly.toFixed(1)})" class="vlab">${esc(name(id))}</text>`;
  };
  const verts = ids.map((id) => { const [x, y] = pos.get(id)!, a = B.agent(id)!;
    return `<a href="${href({ view: "hosts", agent: a.name })}" data-nav><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${id === hub ? r + 6 : r}" class="v ${a.status}"><title>${esc(a.name)}: ${esc(STATUS_WORD[a.status])}. Click to open.</title></circle>${label(id, x, y)}</a>`; }).join("");
  return `<svg class="netg" viewBox="0 0 ${W} ${Hh}" role="img" aria-label="Network graph">${edges}${verts}</svg>`;
}
function networkDialog() {
  dialog("New agent network", `<form id="nf"><label>Name <input name="name" value="reviewers" required></label>
    <label>Who may message whom <select name="rule"><option value="all">Everyone with everyone (a swarm: complete graph)</option><option value="via-coordinator">Members with a hub only (a coordinator: star)</option></select></label>
    <label id="nf-hub" hidden>Hub: the agent at the star's center. Members message it and it messages them; members don't message each other here. <select name="hub">${B.agents.filter((a) => a.status !== "archived").map((a) => `<option value="${a.id}">${esc(a.name)}</option>`).join("")}</select></label>
    <fieldset class="scrolly"><legend>Members <span class="muted small">(shift-click selects a range)</span></legend>${B.agents.filter((a) => a.status !== "archived").map((a) => `<label class="inline"><input type="checkbox" name="m" value="${a.id}"> ${esc(a.name)}</label>`).join("")}</fieldset>
    <div class="row"><button class="primary">Create</button><button type="button" id="nfc">Cancel</button></div></form>`, (box, close) => {
    const f = $("#nf", box) as HTMLFormElement, rule = f.elements.namedItem("rule") as HTMLSelectElement, hub = f.elements.namedItem("hub") as HTMLSelectElement;
    rule.onchange = () => { $("#nf-hub", box).hidden = rule.value !== "via-coordinator"; };
    $("#nfc", box).onclick = close;
    f.onsubmit = (e) => {
      e.preventDefault();
      const ms = Array.from(f.querySelectorAll<HTMLInputElement>("input[name=m]:checked")).map((x) => x.value), star = rule.value === "via-coordinator";
      if (star && !ms.includes(hub.value)) ms.unshift(hub.value);
      B.addNetwork((f.elements.namedItem("name") as HTMLInputElement).value, ms, rule.value as "all", star ? hub.value : undefined); close();
    };
  });
}
regions({ nets: () => netCards() });
/** the elements whose clicks act() takes, for app.ts's delegated listener */
export const ACTS = "[data-net-del],[data-net-pause],[data-netrange],#net-new";
/** a click on one of ACTS, past app.ts's checks: true when handled */
export function act(el: HTMLElement): boolean {
  const d = el.dataset;
  if (d.netPause) { const n = B.networks.find((x) => x.id === d.netPause); if (n) { B.setNetworkPaused(n.id, !n.paused); toast(n.paused ? `Paused ${n.name}: its members stop, and messages wait` : `Resumed ${n.name}`); } }
  else if (d.netrange) { netRange = d.netrange as typeof netRange; document.querySelectorAll<HTMLElement>("[data-netrange]").forEach((b) => b.classList.toggle("on", b.dataset.netrange === netRange)); setRegion("nets", netCards()); }
  else if (d.netDel) { const n = B.networks.find((x) => x.id === d.netDel); if (n) confirmDialog(`Remove the network ${n.name}?`, `<p>Its ${n.members.length} agents can no longer message each other through it (agents stay, and so do other networks they're in). Making it again means choosing every member${n.coordinator ? " and its hub" : ""} again.</p>`, "Remove network", () => B.removeNetwork(n.id), { typeToConfirm: n.name }); }
  else if (el.id === "net-new") networkDialog();
  else return false;
  return true;
}
