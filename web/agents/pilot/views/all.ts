// ---- every agent (C9): one table (or cards) with what you'd otherwise open each agent to see, filtered, grouped,
// sorted, and changed several at a time
import type { Agent } from "../stub";
import { MODELS, EFFORTS, type AgentConfig } from "../fleet-adapter";
import { Usage, fmt } from "../usage";
import { B, esc, ta, href, route, setRegion, regions, STATUS_WORD, DAY, showArchived, turnsOf, toast, confirmDialog } from "../shell";
let allQ = "", allGroup: "none" | "host" | "model" | "subscription" | "status" | "network" = "none", allSort: "recent" | "name" | "output" | "status" = "name", allCards = false;
const allSel = new Set<string>();
let allLast: string | null = null;
export function allView() {
  if (route.q !== undefined) allQ = route.q;
  const opt = <T extends string>(id: string, cur: T, o: Record<T, string>) => `<select id="${id}">${(Object.keys(o) as T[]).map((k) => `<option value="${k}" ${cur === k ? "selected" : ""}>${o[k]}</option>`).join("")}</select>`;
  return `<main class="page full"><h1>Agents</h1>
    <div class="row controls"><input id="allq" type="search" placeholder="Filter: name, host, model, status, subscription, network" value="${esc(allQ)}" autocomplete="off">
      <label class="muted check">group ${opt("allgroup", allGroup, { none: "none", host: "by host", model: "by model", subscription: "by subscription", status: "by status", network: "by network" })}</label>
      <label class="muted check">sort ${opt("allsort", allSort, { recent: "last turn", name: "name", output: "output, 24 h", status: "status" })}</label>
      <div class="seg"><button type="button" data-allview="list" class="${allCards ? "" : "on"}">List</button><button type="button" data-allview="cards" class="${allCards ? "on" : ""}">Cards</button></div>
      <button class="small primary" id="new">+ Start an agent</button></div>
    <div data-region="allbulk"></div><div data-region="alllist"></div></main>`;
}
type Row = { a: Agent; c: AgentConfig; last?: number; out: number; turns: number; host: string; sub: string; nets: string[] };
function allRows(): Row[] {
  const U = B.usageNow(), q = allQ.trim().toLowerCase();
  const rows = B.agents.filter((a) => showArchived || a.status !== "archived").map((a) => {
    const c = B.config(a.id), d = Usage.total(U.rowsIn(B.now, DAY, a.id)), last = Math.max(U.lastTurn(a.id) ?? 0, ...turnsOf(a).map((t) => t.started)) || undefined;
    return { a, c, last, out: d.output, turns: d.turns, host: B.host(a.hostId)?.name ?? "", sub: B.loginLabel(c.sub), nets: B.networks.filter((n) => n.members.includes(a.id)).map((n) => n.name) };
  }).filter((r) => !q || [r.a.name, r.host, r.c.model, r.a.status, STATUS_WORD[r.a.status], r.sub, r.a.provider, ...r.nets].join(" ").toLowerCase().includes(q));
  const by: Record<typeof allSort, (x: Row, y: Row) => number> = { recent: (x, y) => (y.last ?? 0) - (x.last ?? 0), name: (x, y) => x.a.name.localeCompare(y.a.name), output: (x, y) => y.out - x.out, status: (x, y) => x.a.status.localeCompare(y.a.status) || x.a.name.localeCompare(y.a.name) };
  return rows.sort(by[allSort]);
}
function allList() {
  const rows = allRows(), pinned = rows.filter((r) => r.c.pinned), rest = rows.filter((r) => !r.c.pinned);
  const key = (r: Row): string[] => allGroup === "host" ? [r.host] : allGroup === "model" ? [r.c.model] : allGroup === "subscription" ? [`${r.a.provider}: ${r.sub}`] : allGroup === "status" ? [STATUS_WORD[r.a.status]] : allGroup === "network" ? (r.nets.length ? r.nets : ["no network"]) : [""];
  const groups = new Map<string, Row[]>(); for (const r of rest) for (const k of key(r)) groups.set(k, [...(groups.get(k) ?? []), r]);
  const sections: [string, Row[]][] = [...(pinned.length ? [["Pinned", pinned] as [string, Row[]]] : []), ...[...groups.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([k, v]) => [k || (pinned.length ? "Others" : ""), v] as [string, Row[]])];
  const allOn = rows.length > 0 && rows.every((r) => allSel.has(r.a.id));
  const head = `<tr><th class="ck"><input type="checkbox" data-allsel="*" ${allOn ? "checked" : ""} title="Select every agent shown"></th><th>Agent</th><th>Status</th><th>Last turn</th><th>Model</th><th>Effort</th><th>Fast</th><th>Subscription</th><th class="num">Output, 24 h</th><th class="num">Turns</th><th></th></tr>`;
  const row = (r: Row) => `<tr data-go="${href({ view: "chat", agent: r.a.name })}" class="${allSel.has(r.a.id) ? "sel" : ""}"><td class="ck"><input type="checkbox" data-allsel="${r.a.id}" ${allSel.has(r.a.id) ? "checked" : ""}></td>
    <td><span class="dot ${r.a.status}"></span> <b>${esc(r.a.name)}</b><div class="muted">${r.a.provider} on ${esc(r.host)}</div></td><td><span class="st ${r.a.status}">${STATUS_WORD[r.a.status]}</span></td>
    <td>${r.last ? ta(r.last) : `<span class="muted">never</span>`}</td><td>${esc(r.c.model)}</td><td>${r.c.effort}</td><td>${r.c.fast ? "fast" : `<span class="muted">no</span>`}</td><td>${esc(r.sub)}</td>
    <td class="num">${fmt(r.out)}</td><td class="num">${r.turns}</td><td><button type="button" class="pin ${r.c.pinned ? "on" : ""}" data-pin="${r.a.id}" title="${r.c.pinned ? "Unpin" : "Pin to the top"}">📌</button></td></tr>`;
  const card = (r: Row) => `<div class="acard ${allSel.has(r.a.id) ? "sel" : ""}" data-go="${href({ view: "chat", agent: r.a.name })}"><div class="row"><input type="checkbox" data-allsel="${r.a.id}" ${allSel.has(r.a.id) ? "checked" : ""}><span class="dot ${r.a.status}"></span><b>${esc(r.a.name)}</b><span class="spacer"></span><button type="button" class="pin ${r.c.pinned ? "on" : ""}" data-pin="${r.a.id}">📌</button></div>
    <div class="muted">${r.a.provider} on ${esc(r.host)} · <span class="st ${r.a.status}">${STATUS_WORD[r.a.status]}</span></div><div class="small">${esc(r.c.model)} · ${r.c.effort}${r.c.fast ? " · fast" : ""} · ${esc(r.sub)}</div>
    <div class="row muted small">${r.last ? ta(r.last) : "never"}<span class="spacer"></span>${fmt(r.out)} output, 24 h</div></div>`;
  return `<div class="muted small pad">${rows.length} agent${rows.length === 1 ? "" : "s"}${allQ ? ` matching “${esc(allQ)}”` : ""}</div>` + sections.map(([k, rs]) =>
    `${k ? `<div class="sechead"><h2>${esc(k)} <span class="muted">${rs.length}</span></h2></div>` : ""}${allCards ? `<div class="acards">${rs.map(card).join("")}</div>` : `<table class="agents clickable all fixed"><colgroup><col style="width:34px"><col style="width:17%"><col style="width:9%"><col style="width:13%"><col style="width:13%"><col style="width:6%"><col style="width:5%"><col style="width:12%"><col style="width:9%"><col style="width:6%"><col style="width:40px"></colgroup><thead>${head}</thead><tbody>${rs.map(row).join("")}</tbody></table>`}`).join("");
}
function allBulk() {
  const ids = [...allSel].filter((id) => B.agent(id)); if (!ids.length) return "";
  const prov = new Set(ids.map((id) => B.agent(id)!.provider));
  const models = [...prov].flatMap((p) => MODELS[p].map((m) => `<option value="${m}">${m}</option>`)).join("");
  const subs = [...prov].flatMap((p) => B.loginsFor(p).map((l) => `<option value="${esc(l.id)}">${p}: ${esc(l.label)}</option>`)).join("");
  return `<div class="bulk"><b>${ids.length} selected</b><button class="small" data-bulk="clear">Clear</button><span class="sep"></span>
    <label class="check">Model <select data-bulkset="model"><option value="">…</option>${models}</select></label>
    <label class="check">Effort <select data-bulkset="effort"><option value="">…</option>${EFFORTS.map((e) => `<option>${e}</option>`).join("")}</select></label>
    <label class="check">Fast <select data-bulkset="fast"><option value="">…</option><option value="1">on</option><option value="0">off</option></select></label>
    <label class="check">Subscription <select data-bulkset="sub"><option value="">…</option><option value="auto">Auto</option>${subs}</select></label><span class="sep"></span>
    <button class="small" data-bulk="pin">Pin</button><button class="small" data-bulk="unpin">Unpin</button><button class="small" data-bulk="restart">Restart</button><button class="small" data-bulk="stop">Stop</button></div>`;
}
function bulkSet(field: string, value: string) {
  const ids = [...allSel].filter((id) => B.agent(id)); if (!ids.length || !value) return;
  // (a model or a login belongs to one provider: it's set on that provider's agents, and the others are left as they are)
  const fits = (id: string) => { const p = B.agent(id)!.provider; return field === "model" ? (MODELS[p] as readonly string[]).includes(value) : field === "sub" ? value === "auto" || B.loginsFor(p).some((l) => l.id === value) : true; };
  const ok = ids.filter(fits), change: Partial<AgentConfig> = field === "fast" ? { fast: value === "1" } : field === "effort" ? { effort: value as AgentConfig["effort"] } : field === "model" ? { model: value } : { sub: value };
  B.configure(ok, change);
  toast(`Set ${field === "sub" ? "subscription" : field} for ${ok.length} agent${ok.length === 1 ? "" : "s"}${ok.length < ids.length ? `; ${ids.length - ok.length} of another provider left as they are` : ""}`);
}
regions({ allbulk: () => allBulk(), alllist: () => allList() });
/** the page's clicks, asked by app.ts's delegated listener: true when handled */
export function click(t: HTMLElement, ev: MouseEvent): boolean {
  const sel = t.closest<HTMLInputElement>("input[data-allsel]");
  if (sel) {
    // (E2: shift-click selects the range from the last box clicked)
    const order = allRows().map((r) => r.a.id), at = order.indexOf(sel.dataset.allsel!), from = allLast ? order.indexOf(allLast) : -1;
    const ids = sel.dataset.allsel === "*" ? order : ev.shiftKey && at >= 0 && from >= 0 ? order.slice(Math.min(at, from), Math.max(at, from) + 1) : [sel.dataset.allsel!];
    if (sel.dataset.allsel !== "*") allLast = sel.dataset.allsel!;
    for (const id of ids) if (sel.checked) allSel.add(id); else allSel.delete(id);
    setRegion("alllist", allList()); setRegion("allbulk", allBulk()); return true;
  }
  const pin = t.closest<HTMLElement>("[data-pin]");
  if (pin) { B.configure([pin.dataset.pin!], { pinned: !B.config(pin.dataset.pin!).pinned }); return true; }
  const av = t.closest<HTMLElement>("[data-allview]");
  if (av) { allCards = av.dataset.allview === "cards"; document.querySelectorAll<HTMLElement>("[data-allview]").forEach((b) => b.classList.toggle("on", b === av)); setRegion("alllist", allList()); return true; }
  const bk = t.closest<HTMLElement>("[data-bulk]");
  if (bk) {
    const ids = [...allSel].filter((id) => B.agent(id)), op = bk.dataset.bulk;
    if (op === "clear") allSel.clear();
    else if (op === "pin" || op === "unpin") B.configure(ids, { pinned: op === "pin" });
    else if (op === "stop") { confirmDialog(`Interrupt ${ids.length} agents' turns?`, `<p>Their running turns stop where they are. Messages already queued for them still start their next turns. Nothing is deleted.</p>`, `Interrupt ${ids.length}`, () => { for (const id of ids) B.stop(id); setRegion("alllist", allList()); }); return true; }
    else if (op === "restart") for (const id of ids) B.restart(id);
    setRegion("alllist", allList()); setRegion("allbulk", allBulk()); return true;
  }
  return false;
}
export function change(t: HTMLInputElement): boolean {
  if (t.dataset.bulkset) { bulkSet(t.dataset.bulkset, t.value); t.value = ""; }
  else if (t.id === "allgroup" || t.id === "allsort") { if (t.id === "allgroup") allGroup = t.value as typeof allGroup; else allSort = t.value as typeof allSort; setRegion("alllist", allList()); }
  else return false;
  return true;
}
export function input(t: HTMLInputElement): boolean {
  if (t.id !== "allq") return false;
  allQ = t.value; history.replaceState(null, "", href({ view: "all", q: allQ || undefined })); setRegion("alllist", allList()); return true;
}
