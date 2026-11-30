// The agent-hosts pilot (ux/agents-pilot): the page shell, on the contract-shaped mock fleet (mock/, through
// fleet-adapter.ts). Every screen has its own URL (A2):
//   /hosts                       hosts, agents, subscriptions, Needs you, messages between agents
//   /hosts/<agent>[/<tab>]       the same, with that agent's pane open (tabs: chat, log, usage, sensors, memory, settings)
//   /chat/<agent>[/<tab>]        agents in a sidebar, the agent filling the page
//   /search?q=...                search across every agent's chat, messages and logs (client side: A10)
//   /usage?range=&by=&m=          usage over time and by agent, model, host or subscription; the subscriptions' outlook
//   /audit  /memory  /networks  /policy
// The layout is drawn once per route; the clock's ticks only refresh the regions whose content changed, so scroll
// positions, open menus, focus and the chat pane are never disturbed (A3, A6, A8).
import type { Mock, Agent, Host, Permissions } from "./stub";
import { FleetBackend, type ExtraHost, type ExtraPool, type Sensor } from "./fleet-adapter";
import { mountChat } from "./chat/index";
import { initTimeago, timeagoHtml, refreshTimes } from "./timeago";
import { Usage, METRIC, fmt, type Metric, type Provider, type UsageRow } from "./usage";

const B = new FleetBackend();
B.seed();
initTimeago(() => B.now);
B.onError((m) => toast(m));
const $ = (sel: string, el: ParentNode = document) => el.querySelector(sel) as HTMLElement;
const esc = (s: string) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const md = (s: string) => esc(s).replace(/`([^`]+)`/g, "<code>$1</code>").split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, "<br>")}</p>`).join("");
const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" });
const kb = (n: number) => (n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
const ta = timeagoHtml;

// ---- routes
type Tab = "chat" | "log" | "usage" | "sensors" | "memory" | "settings";
const TABS: Tab[] = ["chat", "log", "usage", "sensors", "memory", "settings"];
type Range = "24h" | "7d" | "30d";
type By = "agent" | "model" | "host" | "subscription";
type Route = { view: "hosts" | "chat" | "search" | "usage" | "audit" | "memory" | "networks" | "policy"; agent?: string; tab: Tab; q?: string; t?: number; range?: Range; by?: By; m?: Metric };
let route: Route = parse();
function parse(): Route {
  const parts = location.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  const q = new URLSearchParams(location.search), hash = new URLSearchParams(location.hash.slice(1));
  const view = (["hosts", "chat", "search", "usage", "audit", "memory", "networks", "policy"].includes(parts[0]) ? parts[0] : "hosts") as Route["view"];
  const tab = (TABS.includes(parts[2] as Tab) ? parts[2] : "chat") as Tab;
  const pick = <T extends string>(v: string | null, ok: readonly T[], d: T) => (ok.includes(v as T) ? (v as T) : d);
  return { view, agent: parts[1], tab, q: q.get("q") ?? undefined, t: hash.get("t") ? Number(hash.get("t")) : undefined,
    range: pick(q.get("range"), ["24h", "7d", "30d"] as const, "24h"), by: pick(q.get("by"), ["agent", "model", "host", "subscription"] as const, "agent"), m: pick(q.get("m"), Object.keys(METRIC) as Metric[], "output") };
}
const agentByName = (n?: string) => { if (!n) return undefined; const r = B.resolveName(n); return r ? B.agent(r.id) : undefined; };
function href(r: Partial<Route>) {
  const v = r.view ?? "hosts";
  if (v === "search") return `/search?q=${encodeURIComponent(r.q ?? "")}`;
  if (v === "usage") return `/usage?range=${r.range ?? "24h"}&by=${r.by ?? "agent"}&m=${r.m ?? "output"}`;
  if ((v === "hosts" || v === "chat") && r.agent) return `/${v}/${encodeURIComponent(r.agent)}${r.tab && r.tab !== "chat" ? `/${r.tab}` : ""}${r.t ? `#t=${r.t}` : ""}`;
  return `/${v}`;
}
function go(r: Partial<Route>, replace = false) {
  const url = href(r);
  if (url !== location.pathname + location.search + location.hash) (replace ? history.replaceState : history.pushState).call(history, null, "", url);
  route = parse();
  draw();
}
window.addEventListener("popstate", () => { route = parse(); draw(); });
// (the chat pane asks to open another agent: a name or id; A4)
window.addEventListener("pilot:open-agent", (e) => { const d = (e as CustomEvent).detail ?? {}; const a = agentByName(d.name) ?? (d.id ? B.agent(d.id) : undefined); if (a) go({ view: route.view === "chat" ? "chat" : "hosts", agent: a.name }); });

// ---- the regions: each a function of the backend's state; refresh() sets only those that changed
const cache = new Map<string, string>();
function setRegion(name: string, html: string) {
  const el = document.querySelector<HTMLElement>(`[data-region="${name}"]`);
  if (!el || cache.get(name) === html) return;
  cache.set(name, html);
  // (a log keeps its place: at the bottom it follows, elsewhere it stays)
  const keep = el.scrollHeight - el.scrollTop - el.clientHeight < 8 ? "bottom" : el.scrollTop;
  el.innerHTML = html;
  if (el.classList.contains("follow")) el.scrollTop = keep === "bottom" ? el.scrollHeight : (keep as number);
  refreshTimes(el);
}
const STATUS_WORD: Record<string, string> = { starting: "starting", working: "working", idle: "idle", "needs-approval": "needs you", blocked: "blocked", paused: "paused", stopped: "stopped", archived: "archived" };
const REGIONS: Record<string, () => string> = {
  signing: () => B.signing.map((x) => `<span class="signing" title="A signed operation: the page asks your device to sign it">🔐 Confirm on your device: ${esc(x.summary)}</span>`).join(""),
  clock: () => clock(B.now),
  hosts: () => B.hosts.map(hostCard).join(""),
  pools: () => B.pools.map(poolCard).join(""),
  today: () => { const u = Usage.total(B.usageNow().rowsIn(B.now, DAY)); return `<div><b>${u.turns}</b> turns · <b>${fmt(u.output)}</b> output · <b>${fmt(u.input + u.cacheRead + u.cacheWrite)}</b> input</div><div class="muted">by ${B.agents.filter((a) => a.status !== "archived").length} agents, the last 24 hours · <a href="${href({ view: "usage" })}" data-nav>Usage</a></div>`; },
  usagebody: () => usageBody(),
  agents: () => { const shown = B.agents.filter((a) => showArchived || a.status !== "archived"); return shown.map(agentRow).join("") || `<tr><td colspan=4 class="muted">No agents yet. Start one.</td></tr>`; },
  needsCount: () => { const n = needsCount(); return n ? `<span class="badge">${n}</span>` : ""; },
  needs: () => needs(),
  teams: () => B.teams.map(teamCard).join(""),
  msgs: () => messages(),
  side: () => sidebar(),
  panehead: () => paneHead(),
  banner: () => banner(),
  tabbody: () => tabBody(),
};
function refresh() { for (const [k, f] of Object.entries(REGIONS)) if (document.querySelector(`[data-region="${k}"]`)) setRegion(k, f()); }
let showArchived = false, logAll = "";

// ---- hosts view parts
function hostCard(h: Host) {
  const x = h as ExtraHost, agents = B.agents.filter((a) => a.hostId === h.id && a.status !== "archived");
  return `<div class="card host ${h.status}">
    <div class="row"><span class="dot ${h.status}"></span><b>${esc(h.name)}</b><span class="muted">${h.kind === "vm" ? "VM" : "computer"}</span></div>
    <div class="muted">${h.status === "offline" ? `offline · last seen ${ta(h.lastSeen)}` : `${esc(h.os)} · ${agents.length} agent${agents.length === 1 ? "" : "s"}`}</div>
    ${x.fingerprint ? `<div class="muted small" title="The host certificate's fingerprint: check it matches the host">key ${esc(x.fingerprint.slice(0, 23))}</div>` : ""}
    <div class="links">${agents.map((a) => `<a href="${href({ view: "hosts", agent: a.name })}" data-nav><span class="dot ${a.status}"></span>${esc(a.name)}</a>`).join("")}</div>
  </div>`;
}
const WINDOW: Record<string, string> = { "5h": "5-hour", day: "daily", week: "weekly", month: "monthly" };
function poolCard(p: import("./stub").Pool) {
  const x = p as ExtraPool, used = B.seatsUsed(p.id), cls = p.state === "ok" ? (used >= p.seats ? "full" : "ok") : "bad";
  return `<div class="card pool ${cls}">
    <div class="row"><b>${p.provider}</b><span class="muted">${esc(p.plan)}</span><span class="spacer"></span>${p.state === "login-expired" ? `<button class="small primary" data-login="${p.id}">Sign in again</button>` : ""}</div>
    ${outlookLine(p.provider)}
    <div class="muted">${used} of ${p.seats} logins in use${p.state === "exhausted" ? ` · <b class="warn">usage limit reached</b>` : p.state === "login-expired" ? ` · <b class="warn">sign-in expired</b>` : ""}</div>
    ${(x.profiles ?? []).map((pr) => `<div class="prof"><span>${esc(pr.label)}${pr.state !== "bound" ? ` · <b class="warn">${esc(pr.state)}</b>` : ""}</span><span class="muted">${pr.limits.length ? "" : "no usage limit reported"}</span></div>
      ${pr.limits.map((l) => `<div class="lim"><span class="muted">${WINDOW[l.window]}: ${Math.round(l.used * 100)}%</span><span class="muted">resets ${ta(l.resetsAt)}</span></div><div class="bar"><span style="width:${Math.round(l.used * 100)}%"></span></div>`).join("")}`).join("")}
  </div>`;
}
function outlookLine(provider: Provider) {
  const o = B.usageNow().outlook(provider, B.now); if (!o) return "";
  return `<div class="outl"><b>${o.left.toFixed(1)}</b> of ${o.n} weekly limits left · ${o.out ? `<span class="warn">all reached ${when(o.out)}</span> at the last day's rate` : "lasts the week at the last day's rate"} · <a href="${href({ view: "usage" })}#subs" data-nav>outlook</a></div>`;
}
function agentRow(a: Agent) {
  const h = B.host(a.hostId), sel = route.agent === a.name, u = Usage.total(B.usageNow().rowsIn(B.now, DAY, a.id));
  return `<tr class="${sel ? "sel" : ""}" data-go="${href({ view: "hosts", agent: a.name })}">
    <td><span class="dot ${a.status}"></span> <b>${esc(a.name)}</b><div class="muted">${a.provider} on ${esc(h?.name ?? "?")}</div></td>
    <td><span class="st ${a.status}">${STATUS_WORD[a.status]}</span><div class="muted act">${esc(a.activity)}</div></td>
    <td class="num">${fmt(u.output)} output<div class="muted">${u.turns} turn${u.turns === 1 ? "" : "s"}</div></td>
    <td class="acts">${a.status === "stopped" ? `<button class="small" data-act="restart:${a.id}">Restart</button><button class="small" data-act="archive:${a.id}">Archive</button>` : a.status === "archived" ? "" : `<button class="small" data-act="stop:${a.id}">Stop</button>`}</td>
  </tr>`;
}
function teamCard(t: import("./stub").Team) {
  const h = B.host(t.hostId), members = t.members.map((id) => B.agent(id)!).filter(Boolean);
  const files = B.files.filter((f) => f.team === t.id).slice(0, 5), local = B.messages.filter((m) => m.via === "local" && members.some((a) => a.name === m.from)).length;
  return `<div class="sechead"><h2>Team</h2><span class="muted">${esc(h?.name ?? "")} · <code>${esc(t.dir)}</code></span></div>
  <div class="card team"><div class="muted small">These agents share the project directory and talk on the host's local bus; nothing they do waits on the cloud. This page watches and controls.</div>
    <div class="members">${members.map((a) => `<a href="${href({ view: "hosts", agent: a.name })}" data-nav class="member"><span class="dot ${a.status}"></span><b>${esc(a.name)}</b>${a.id === t.coordinator ? ` <span class="pill">coordinator</span>` : ""}<div class="muted act">${esc(a.activity)}</div></a>`).join("")}</div>
    <div class="muted small">${local} local messages${files.length ? " · recent file changes:" : ""}</div>
    ${files.map((f) => `<div class="msgrow"><code>${esc(f.path)}</code> by <a href="${href({ view: "hosts", agent: f.by })}" data-nav>${esc(f.by)}</a> · ${ta(f.t)}</div>`).join("")}
  </div>`;
}
function needsCount() {
  let n = B.records.filter((r) => r.state === "open").length;
  for (const a of B.agents) if (a.status === "needs-approval" || a.status === "blocked") n++;
  return n;
}
function needs() {
  const out: string[] = [];
  for (const r of B.records.filter((x) => x.state === "open"))
    out.push(`<div class="appr ${r.kind}"><b>${r.kind === "job-died" ? "⚠ Job died" : "⛔ Blocked by policy"}</b> · ${ta(r.t)}<div>${esc(r.title)}</div><div class="muted">${esc(r.detail)}</div>
      <div class="row">${r.kind === "job-died" ? `<button class="small primary" data-rec="${r.id}:restart">Restart job (signed)</button>` : `<a href="/policy" data-nav>See the team policy</a>`}<button class="small" data-rec="${r.id}:dismiss">Dismiss</button>${r.agentId ? `<a href="${href({ view: "hosts", agent: B.agent(r.agentId)?.name })}" data-nav>open ${esc(B.agent(r.agentId)?.name ?? "agent")}</a>` : ""}</div></div>`);
  for (const a of B.agents) {
    if (a.status === "blocked") out.push(`<div class="appr bad"><b>${esc(a.name)}</b> is blocked: ${esc(a.blocked ?? "")} <a href="${href({ view: "hosts", agent: a.name })}" data-nav>open</a></div>`);
    for (const e of a.thread.entries) if (e.kind === "turn" && !e.outcome) for (const k of Object.keys(e.attention)) {
      const x = e.attention[k];
      if (x.state === "open") out.push(`<div class="appr"><b>${esc(a.name)}</b>: ${md(x.title)}<div class="row"><button class="small primary" data-answer="${a.id}:${x.id}:1">Allow</button><button class="small" data-answer="${a.id}:${x.id}:0">Deny</button><a href="${href({ view: "hosts", agent: a.name })}" data-nav>open chat</a></div></div>`);
    }
  }
  return out.join("") || `<div class="muted">Nothing waiting for you.</div>`;
}
function messages(limit = 8) {
  const between = B.messages.filter((m) => m.from !== "you");
  if (!between.length) return `<div class="muted">No messages between agents yet.</div>`;
  const who = (n: string) => `<a href="${href({ view: "hosts", agent: n })}" data-nav>${esc(n)}</a>`;
  return between.slice(0, limit).map((m) => `<div class="msgrow one"><span class="who">${who(m.from)} → ${who(m.to)}</span> <span class="subj" title="${esc(m.text)}">${esc(m.text.split("\n")[0])}</span> ${ta(m.t)}</div>`).join("");
}
function sidebar() {
  return B.hosts.map((h) => { const as = B.agents.filter((a) => a.hostId === h.id && (showArchived || a.status !== "archived")); return as.length ? `<div class="side-h"><span class="dot ${h.status}"></span>${esc(h.name)}</div>${as.map((a) => `<a href="${href({ view: "chat", agent: a.name, tab: route.tab })}" data-nav class="side-a ${route.agent === a.name ? "sel" : ""}"><span class="dot ${a.status}"></span>${esc(a.name)}<span class="muted">${STATUS_WORD[a.status]}</span></a>`).join("")}` : ""; }).join("");
}

// ---- an agent's pane
const cur = () => agentByName(route.agent);
function paneHead() {
  const a = cur(); if (!a) return "";
  const h = B.host(a.hostId), dead = a.status === "stopped" || a.status === "archived";
  return `<span class="dot ${a.status}"></span><b>${esc(a.name)}</b><span class="st ${a.status}">${STATUS_WORD[a.status]}</span><span class="muted">${a.provider} on ${esc(h?.name ?? "")}</span><span class="spacer"></span>
    ${a.status === "stopped" ? `<button class="small" data-act="restart:${a.id}">Restart</button><button class="small" data-act="archive:${a.id}">Archive</button>` : dead || route.tab === "chat" ? "" : `<button class="small" data-act="stop:${a.id}">Stop</button>`}
    ${route.view === "hosts" ? `<a class="btn small" href="/hosts" data-nav title="Close">✕</a>` : ""}`;
}
function banner() {
  const a = cur(); if (!a) return "";
  if (a.status === "blocked") return `<div class="banner bad">Blocked: ${esc(a.blocked ?? "")}. ${a.blocked === "sign-in expired" ? `<button class="small primary" data-login="${a.poolId}">Sign in again</button>` : a.blocked === "host offline" ? "It goes on when the host is back." : "It goes on when the pool resets."}</div>`;
  if (a.status === "archived") return `<div class="banner">Archived: read-only.</div>`;
  if (a.status === "stopped") return `<div class="banner">Stopped.</div>`;
  return "";
}
function turnsOf(a: Agent) { return a.thread.entries.filter((e) => e.kind === "turn") as import("../../workspace/agent-chat/events").Turn[]; }
function tabBody() {
  const a = cur(); if (!a) return "";
  // (chat is the pane's own; settings and the sensor form are drawn on entering the tab, never by a tick)
  if (route.tab === "chat" || route.tab === "settings") return "";
  if (route.tab === "log") {
    const turns = turnsOf(a), t0 = route.t, end = t0 ? turns.find((x) => x.started === t0)?.finished ?? Infinity : 0;
    // (the last 400 lines, or from the turn asked for; all on asking: a long run's log is thousands of lines)
    const from = logAll === a.id ? 0 : Math.max(0, Math.min(a.log.length - 400, t0 ? a.log.findIndex((l) => l.t >= t0) : Infinity));
    return (from ? `<button class="small" data-logall="${a.id}">Show the ${from} earlier lines</button>` : "") + (a.log.slice(from).map((l) => `<div class="logl ${t0 && l.t >= t0 && l.t <= end ? "hit" : ""}" data-lt="${l.t}">${ta(l.t)}  ${esc(l.line)}</div>`).join("") || `<div class="muted">Nothing logged yet.</div>`);
  }
  if (route.tab === "usage") {
    const U = B.usageNow(), mine = U.rowsIn(B.now, 30 * DAY, a.id), day = Usage.total(U.rowsIn(B.now, DAY, a.id));
    const byTurn = new Map(mine.filter((r) => r.turn).map((r) => [r.turn!, r]));
    const rows = turnsOf(a).map((t, i) => {
      const u = byTurn.get(t.started), dur = t.finished ? `${((t.finished - t.started) / 1000).toFixed(1)} s` : "running", n = (k: "output" | "input" | "cacheRead" | "cacheWrite") => (u ? fmt(u[k]) : "…");
      return `<tr data-go="${href({ view: route.view, agent: a.name, tab: "log", t: t.started })}" title="Show this turn in the log"><td>${i + 1}</td><td>${ta(t.started)}</td><td>${dur}</td><td class="num">${n("output")}</td><td class="num">${n("input")}</td><td class="num">${n("cacheRead")}</td><td class="num">${n("cacheWrite")}</td><td>${Object.keys(t.tools).length}</td><td>${t.outcome ?? "running"}</td></tr>`;
    }).reverse().join("");
    return `<div class="usage">${kpi(day.turns, "turns")}${kpi(fmt(day.output), "output")}${kpi(fmt(day.input), "new input")}${kpi(fmt(day.cacheRead), "cache read")}${kpi(fmt(day.cacheWrite), "cache write")}</div>
      <p class="muted small pad">The last 24 hours, ${esc(a.model)}. <a href="${href({ view: "usage" })}" data-nav>Every agent's usage</a></p>
      <div class="pad"><b class="small">Output per day, the last 30 days</b>${stackChart(mine, 30 * DAY, DAY, () => a.name, "output", 90)}</div>
      <table class="agents clickable"><thead><tr><th>#</th><th>Started</th><th>Took</th><th class="num">Output</th><th class="num">New input</th><th class="num">Cache read</th><th class="num">Cache write</th><th>Tools</th><th>Outcome</th></tr></thead><tbody>${rows || `<tr><td colspan=9 class="muted">No turns in this session yet.</td></tr>`}</tbody></table>`;
  }
  if (route.tab === "sensors") {
    const mine = B.sensors.filter((s) => s.agent === a.id);
    return `<p class="muted small pad">Sensors wake ${esc(a.name)} when something happens, so it waits without polling.</p>
      <div class="pad">${mine.map((s) => `<div class="card sensor ${s.state}"><div class="row"><span class="st ${s.state === "active" ? "idle" : s.state === "fired" ? "working" : ""}">${s.state}</span><b>${esc(s.title)}</b><span class="spacer"></span><button class="small" data-sensor-del="${s.id}">Remove</button></div><div class="muted">${esc(s.detail)} · added ${ta(s.created)}${s.lastFired ? ` · last fired ${ta(s.lastFired)}` : ""}</div></div>`).join("") || `<div class="muted">No sensors.</div>`}
      <button class="small primary" data-sensor-add="${a.id}">+ Add a sensor</button></div>`;
  }
  if (route.tab === "memory") {
    const own = B.memory.notes.filter((n) => n.namespace === "global" || n.namespace === "project" || n.namespace === "lessons" || n.name.startsWith(`agent/${a.name}/`));
    return `<div class="pad"><div class="row"><span class="st ${B.memory.on ? "idle" : ""}">${B.memory.on ? "On" : "Off"}</span><span class="muted">${esc(a.name)} sees ${own.length} notes: global, project, lessons and its own (agent/${esc(a.name)}/).</span><a href="/memory" data-nav>All memory</a></div>
      ${own.map((n) => `<div class="note"><b>${esc(n.name)}</b> <span class="muted">${esc(n.description)} · ${kb(n.size)} · ${ta(n.updated)} by ${esc(n.by)}</span></div>`).join("")}</div>`;
  }
  return "";
}
function settingsForm(a: Agent) {
  const h = B.host(a.hostId);
  const nets = B.networks;
  const earlier = B.earlierNames(a.id);
  return `<div class="settings">
    <form class="rename" data-rename="${a.id}"><label>Name <span class="row"><input name="n" value="${esc(a.name)}" spellcheck="false" autocomplete="off"><button class="small">Rename</button></span></label>
      <div class="muted small">Unique in your account; 3 to 40 lowercase letters, digits and hyphens. It's the agent's URL: /chat/${esc(a.name)}.${earlier.length ? ` Earlier names still lead here until another agent takes them: ${earlier.map(esc).join(", ")}.` : ""}</div><div class="err" data-rename-err></div></form>
    <label>Permissions <select data-perm="${a.id}">${(["ask", "edits", "trusted"] as Permissions[]).map((p) => `<option value="${p}" ${a.permissions === p ? "selected" : ""}>${p === "ask" ? "Ask before every change" : p === "edits" ? "May edit files, asks before commands" : "Trusted: may edit and run"}</option>`).join("")}</select></label>
    <fieldset><legend>Agent networks</legend>${nets.map((n) => `<label class="inline"><input type="checkbox" data-net="${n.id}:${a.id}" ${n.members.includes(a.id) ? "checked" : ""}> ${esc(n.name)} <span class="muted">(${n.members.length} agents${n.rule === "via-coordinator" ? ", through its coordinator" : ""})</span></label>`).join("")}<a href="/networks" data-nav class="small">Manage networks</a></fieldset>
    <div class="muted">Host: ${esc(h?.name ?? "")} · Pool: ${B.pool(a.poolId)?.provider} · Started ${ta(a.created)}</div></div>`;
}

// ---- layouts (drawn per route)
function top() {
  const v = route.view === "chat" ? "chat" : route.view === "hosts" ? "hosts" : "", a = cur();
  return `<header class="top">
    <a class="brand" href="/hosts" data-nav><img src="/favicon.svg" alt="" width="20" height="20"> Sagebrush <b>Agents</b></a><span class="pill">pilot · simulated</span>
    <div class="seg" role="tablist" aria-label="Layout">
      <a href="${href({ view: "hosts", agent: a?.name, tab: route.tab })}" data-nav class="${v === "hosts" ? "on" : ""}">Hosts</a>
      <a href="${href({ view: "chat", agent: a?.name ?? B.agents[0]?.name, tab: route.tab })}" data-nav class="${v === "chat" ? "on" : ""}">Chat</a>
    </div>
    <form class="search" id="searchform"><input id="q" type="search" placeholder="Search chats, messages and logs  ( / )" value="${esc(route.view === "search" ? route.q ?? "" : "")}"></form>
    <div class="spacer"></div>
    <span data-region="signing"></span>
    <a href="${href({ view: "usage" })}" data-nav class="btn ${route.view === "usage" ? "on" : ""}">Usage</a>
    <a href="/memory" data-nav class="btn ${route.view === "memory" ? "on" : ""}">Memory</a>
    <a href="/networks" data-nav class="btn ${route.view === "networks" ? "on" : ""}">Networks</a>
    <a href="/audit" data-nav class="btn ${route.view === "audit" ? "on" : ""}">Audit</a>
    <div class="clock" title="Simulated time: speed it up to watch long flows">🕒 <span data-region="clock"></span>
      <select id="speed">${[0, 1, 5, 20].map((s) => `<option value="${s}" ${B.speed === s ? "selected" : ""}>${s === 0 ? "paused" : s + "×"}</option>`).join("")}</select></div>
    <div class="menu"><button id="scen">Scenarios ▾</button><div class="drop" id="scenmenu" hidden>
      ${B.scenarios.map((x) => `<button data-scen="${x.name}">${esc(x.label)}</button>`).join("")}<div class="h">Demo</div><button data-scen="reset">Start over</button></div></div>
  </header>`;
}
function paneShell() {
  const a = cur();
  if (!a) return `<aside class="pane empty"><div class="muted">Choose an agent to see its chat, log and usage.</div></aside>`;
  const tabs = TABS.map((t) => `<a href="${href({ view: route.view, agent: a.name, tab: t })}" data-nav class="${route.tab === t ? "on" : ""}">${t[0].toUpperCase() + t.slice(1)}</a>`).join("");
  const body = route.tab === "chat" ? `<div class="chat-slot" id="chat-slot"></div>` : route.tab === "settings" ? settingsForm(a) : `<div class="tabbody ${route.tab === "log" ? "follow log" : ""}" data-region="tabbody"></div>`;
  return `<aside class="pane"><div class="panehead" data-region="panehead"></div><div data-region="banner"></div><nav class="tabs">${tabs}</nav>${body}</aside>`;
}
function hostsView() {
  return `<div class="fleetwrap ${cur() ? "with-pane" : ""}"><main class="fleet">
    <section class="col left">
      <div class="sechead"><h2>Hosts</h2><button class="small primary" id="pair">+ Pair a host</button></div><div data-region="hosts"></div>
      <div class="sechead"><h2>Subscriptions</h2></div><div data-region="pools"></div>
      <div class="sechead"><h2>Today</h2></div><div class="card" data-region="today"></div>
    </section>
    <div class="split" data-split="left" title="Drag to resize"></div>
    <section class="col main">
      <div class="sechead"><h2>Needs you <span data-region="needsCount"></span></h2></div><div data-region="needs"></div>
      <div class="sechead"><h2>Agents</h2><label class="muted"><input type="checkbox" id="arch" ${showArchived ? "checked" : ""}> show archived</label><button class="small primary" id="new">+ Start an agent</button></div>
      <table class="agents clickable"><thead><tr><th>Agent</th><th>Status</th><th class="num">Last 24 hours</th><th></th></tr></thead><tbody data-region="agents"></tbody></table>
      <div data-region="teams"></div>
      <div class="sechead"><h2>Messages between agents</h2></div><div data-region="msgs"></div>
    </section></main>${cur() ? `<div class="split" data-split="pane" title="Drag to resize"></div>${paneShell()}` : ""}</div>`;
}
function chatView() {
  return `<main class="chatlayout"><nav class="side"><button class="primary wide" id="new">+ Start an agent</button><div data-region="side"></div><button class="wide" id="pair">+ Pair a host</button></nav><div class="split" data-split="left" title="Drag to resize"></div>${paneShell()}</main>`;
}
function searchView() {
  const q = (route.q ?? "").trim(), ql = q.toLowerCase();
  type Hit = { agent: Agent; t: number; where: string; text: string; go: string };
  const hits: Hit[] = [];
  const snip = (s: string) => { const i = s.toLowerCase().indexOf(ql); const a = Math.max(0, i - 60); return (a ? "…" : "") + s.slice(a, i + q.length + 100) + (i + q.length + 100 < s.length ? "…" : ""); };
  if (q.length >= 2) for (const a of B.agents) {
    for (const e of a.thread.entries) {
      if (e.kind === "user") { if (e.text.toLowerCase().includes(ql)) hits.push({ agent: a, t: e.time, where: "you wrote", text: snip(e.text), go: href({ view: "chat", agent: a.name }) }); continue; }
      for (const p of e.parts) if (p.kind === "message" && p.text.toLowerCase().includes(ql)) hits.push({ agent: a, t: e.started, where: "agent wrote", text: snip(p.text), go: href({ view: "chat", agent: a.name }) });
      for (const tool of Object.values(e.tools)) { const s = `${tool.name ?? tool.tool} ${tool.summary ?? ""}\n${tool.output}`; if (s.toLowerCase().includes(ql)) hits.push({ agent: a, t: e.started, where: `tool ${tool.name ?? tool.tool}`, text: snip(s), go: href({ view: "chat", agent: a.name, tab: "log", t: e.started }) }); }
    }
    for (const l of a.log) if (l.line.toLowerCase().includes(ql)) hits.push({ agent: a, t: l.t, where: "log", text: snip(l.line), go: href({ view: "chat", agent: a.name, tab: "log" }) });
  }
  for (const m of B.messages) if (q.length >= 2 && m.text.toLowerCase().includes(ql)) { const a = agentByName(m.to) ?? agentByName(m.from); if (a) hits.push({ agent: a, t: m.t, where: `message ${m.from} → ${m.to}`, text: snip(m.text), go: href({ view: "chat", agent: a.name }) }); }
  hits.sort((x, y) => y.t - x.t);
  const hl = (s: string) => esc(s).replace(new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/&/g, "&amp;").replace(/</g, "&lt;"), "gi"), (m) => `<mark>${m}</mark>`);
  return `<main class="page"><h1>Search</h1><p class="muted">Searched on this computer only: chats are encrypted on the servers, so the page keeps its own index (planned: SQLite full-text, in the browser). ${q.length < 2 ? "Type at least 2 characters." : `${hits.length} result${hits.length === 1 ? "" : "s"} for “${esc(q)}”.`}</p>
    ${hits.slice(0, 200).map((h) => `<a class="hit" href="${h.go}" data-nav><div class="row"><b>${esc(h.agent.name)}</b><span class="muted">${esc(h.where)}</span><span class="spacer"></span>${ta(h.t)}</div><div class="snip">${hl(h.text)}</div></a>`).join("")}</main>`;
}
// ---- usage (usage.ts): tokens by agent, model, host or subscription over time; the subscriptions' weekly limits
const DAY = 86_400_000, HOUR = 3_600_000;
const RANGE: Record<Range, { ms: number; bucket: number; label: string; per: string }> = {
  "24h": { ms: DAY, bucket: HOUR, label: "24 hours", per: "per hour" }, "7d": { ms: 7 * DAY, bucket: 6 * HOUR, label: "7 days", per: "per 6 hours" }, "30d": { ms: 30 * DAY, bucket: DAY, label: "30 days", per: "per day" } };
const BY: Record<By, string> = { agent: "Agent", model: "Model", host: "Host", subscription: "Subscription" };
const COLORS = ["#2f5d50", "#c9772e", "#5b7fb8", "#a4508b", "#7a9a3a", "#b9b2a4"];
const when = (t: number) => `<span title="${new Date(t).toLocaleString()}">${new Date(t).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}</span>`;
const kpi = (v: string | number, label: string) => `<div class="kpi"><b>${v}</b><span>${label}</span></div>`;
const rowName = (r: UsageRow) => (B.isGone(r.agent) ? r.name : B.nameOf(r.agent));
const groupOf = (by: By) => (r: UsageRow) => by === "agent" ? rowName(r) : by === "model" ? r.model : by === "host" ? r.host : `${r.provider}: ${B.pool(r.sub)?.plan ?? r.sub}`;
/** stacked bars: the busiest 5 groups and the rest, one bar per bucket (each part's title has its number) */
function stackChart(rows: UsageRow[], ms: number, bucket: number, group: (r: UsageRow) => string, m: Metric, h = 140) {
  const n = Math.round(ms / bucket), t0 = B.now - ms, tot = new Map<string, number>();
  for (const r of rows) tot.set(group(r), (tot.get(group(r)) ?? 0) + (m === "turns" ? 1 : r[m]));
  const ranked = [...tot.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k), top = ranked.slice(0, 5), key = (g: string) => (top.includes(g) ? g : "others");
  const keys = ranked.length > 5 ? [...top, "others"] : top, cells = Array.from({ length: n }, () => new Map<string, number>());
  for (const r of rows) { const i = Math.floor((r.t - t0) / bucket); if (i >= 0 && i < n) { const c = cells[i]; c.set(key(group(r)), (c.get(key(group(r))) ?? 0) + (m === "turns" ? 1 : r[m])); } }
  const max = Math.max(1, ...cells.map((c) => [...c.values()].reduce((s, x) => s + x, 0))), W = 1000, bw = W / n;
  const span = (i: number) => { const a = new Date(t0 + i * bucket), b = new Date(t0 + (i + 1) * bucket); const f = (d: Date) => bucket >= DAY ? d.toLocaleDateString([], { month: "short", day: "numeric" }) : d.toLocaleString([], { weekday: "short", hour: "numeric" }); return bucket >= DAY ? f(a) : `${f(a)} to ${f(b)}`; };
  const bars = cells.map((c, i) => { let y = h; return keys.map((k, j) => { const v = c.get(k) ?? 0; if (!v) return ""; const bh = (v / max) * (h - 4); y -= bh; return `<rect x="${(i * bw + bw * 0.12).toFixed(1)}" y="${y.toFixed(1)}" width="${(bw * 0.76).toFixed(1)}" height="${bh.toFixed(1)}" fill="${COLORS[j]}"><title>${esc(k)}, ${span(i)}: ${fmt(v)} ${METRIC[m].toLowerCase()}</title></rect>`; }).join(""); }).join("");
  const ticks = [0, Math.floor(n / 2), n - 1].map((i) => `<span>${span(i).split(" to ")[0]}</span>`).join("");
  return `<div class="chart"><div class="ymax muted small">${fmt(max)}</div><svg viewBox="0 0 ${W} ${h}" preserveAspectRatio="none" role="img" aria-label="${METRIC[m]} over time">${bars}<line x1="0" x2="${W}" y1="${h - 0.5}" y2="${h - 0.5}" stroke="#e2dfd6"/></svg>
    <div class="xt muted small">${ticks}</div>${keys.length > 1 ? `<div class="legend">${keys.map((k, j) => `<span><i style="background:${COLORS[j]}"></i>${esc(k)}</span>`).join("")}</div>` : ""}</div>`;
}
function usageView() {
  const seg = <T extends string>(cur: T, opts: Record<T, string>, at: (v: T) => Partial<Route>) => `<div class="seg">${(Object.keys(opts) as T[]).map((v) => `<a href="${href({ view: "usage", range: route.range, by: route.by, m: route.m, ...at(v) })}" data-nav class="${cur === v ? "on" : ""}">${opts[v]}</a>`).join("")}</div>`;
  return `<main class="page wide"><h1>Usage</h1>
    <div class="row controls">${seg(route.range!, { "24h": "24 hours", "7d": "7 days", "30d": "30 days" }, (v) => ({ range: v }))}<span class="muted">by</span>${seg(route.by!, BY, (v) => ({ by: v }))}<span class="muted">showing</span>${seg(route.m!, METRIC, (v) => ({ m: v }))}</div>
    <div data-region="usagebody"></div></main>`;
}
function usageBody() {
  const U = B.usageNow(), R = RANGE[route.range!], rows = U.rowsIn(B.now, R.ms), by = route.by!, m = route.m!, g = groupOf(by);
  const line = (label: string, t: ReturnType<typeof Usage.total>, cls = "") => `<tr class="${cls}"><td>${label}</td><td class="num">${t.turns.toLocaleString()}</td><td class="num">${fmt(t.output)}</td><td class="num">${fmt(t.input)}</td><td class="num">${fmt(t.cacheRead)}</td><td class="num">${fmt(t.cacheWrite)}</td></tr>`;
  const head = (first: string, extra = "") => `<tr><th>${first}</th>${extra}${(["turns", "output", "input", "cacheRead", "cacheWrite"] as Metric[]).map((k) => `<th class="num ${k === m ? "on" : ""}"><a href="${href({ view: "usage", range: route.range, by, m: k })}" data-nav title="Sort and chart by ${METRIC[k].toLowerCase()}">${METRIC[k]}</a></th>`).join("")}</tr>`;
  const providers = (["Claude", "Codex"] as Provider[]).filter((p) => rows.some((r) => r.provider === p));
  const groups = new Map<string, UsageRow[]>(); for (const r of rows) { const k = g(r); groups.set(k, [...(groups.get(k) ?? []), r]); }
  const ranked = [...groups.entries()].sort((a, b) => Usage.value(b[1], m) - Usage.value(a[1], m));
  const models = (rs: UsageRow[]) => [...new Set(rs.map((r) => r.model))].join(", ");
  const grow = ([k, rs]: [string, UsageRow[]]) => {
    const t = Usage.total(rs), ag = by === "agent" ? agentByName(k) : undefined, gone = by === "agent" && !ag;
    return `<tr ${ag ? `data-go="${href({ view: "hosts", agent: ag.name, tab: "usage" })}" title="Open ${esc(k)}'s usage"` : ""}><td>${by === "agent" ? `<span class="dot ${ag?.status ?? "archived"}"></span>` : ""}${esc(k)}${gone ? ` <span class="muted">(archived)</span>` : ""}</td>${by === "agent" ? `<td class="muted">${esc(models(rs))}</td>` : ""}<td class="num">${t.turns.toLocaleString()}</td><td class="num">${fmt(t.output)}</td><td class="num">${fmt(t.input)}</td><td class="num">${fmt(t.cacheRead)}</td><td class="num">${fmt(t.cacheWrite)}</td></tr>`;
  };
  return `<section class="card"><table class="sum"><thead>${head("")}</thead><tbody>${providers.map((p) => line(p, Usage.total(rows.filter((r) => r.provider === p)))).join("")}${providers.length > 1 ? line("All", Usage.total(rows), "all") : ""}</tbody></table>
      <div class="muted small">The last ${R.label}: tokens from each turn's own report, for the agents of this account. Tokens aren't shares of a subscription's limit: cache reads cost far less than new input or output, and the limits also count use elsewhere (claude.ai, other apps).</div></section>
    <section class="card"><div class="row"><b>${METRIC[m]} by ${BY[by].toLowerCase()}, ${R.per}</b></div>${stackChart(rows, R.ms, R.bucket, g, m)}</section>
    <table class="agents ${by === "agent" ? "clickable" : ""}"><thead>${head(BY[by], by === "agent" ? "<th>Model</th>" : "")}</thead><tbody>${ranked.map(grow).join("") || `<tr><td colspan=7 class="muted">No turns in the last ${R.label}.</td></tr>`}</tbody></table>
    <div class="sechead" id="subs"><h2>Subscriptions: weekly limits</h2></div>
    ${(["Claude", "Codex"] as Provider[]).map(outlookCard).join("")}`;
}
function outlookCard(p: Provider) {
  const U = B.usageNow(), o = U.outlook(p, B.now); if (!o) return "";
  const n1 = (x: number) => x.toFixed(x < 1 ? 2 : 1), fits = o.rate <= o.sustainable;
  const W = 1000, Hh = 110, t0 = B.now, span = 7 * DAY, X = (t: number) => (((t - t0) / span) * W).toFixed(1), Y = (v: number) => (Hh - 4 - (v / o.n) * (Hh - 10)).toFixed(1);
  const path = (s: [number, number][]) => s.map(([t, v], i) => `${i ? "L" : "M"}${X(t)},${Y(v)}`).join("");
  const resets = U.logins.filter((l) => l.provider === p).flatMap((l) => [0, 1].map((k) => l.week.resetsAt + k * span)).filter((t) => t < t0 + span);
  const days = Array.from({ length: 8 }, (_, i) => `<span>${new Date(t0 + i * DAY).toLocaleDateString([], { weekday: "short" })}</span>`).join("");
  const logins = U.logins.filter((l) => l.provider === p);
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const meter = (x: number) => `<div class="bar ${x >= 0.95 ? "full" : ""}"><span style="width:${pct(x)}"></span></div>`;
  const day = (l: (typeof logins)[number]) => { let s = 0; const pts = l.samples.filter(([t]) => t >= t0 - DAY); for (let i = 1; i < pts.length; i++) s += Math.max(0, pts[i][1] - pts[i - 1][1]); return s; };
  return `<section class="card outlook"><div class="row"><b>${p}</b><span class="muted">${o.n} login${o.n === 1 ? "" : "s"} · ${o.withRoom} with room now</span></div>
    <div class="usage">${kpi(`${n1(o.left)} <small>of ${o.n}</small>`, "weekly limits left")}${kpi(n1(o.rate), "used a day (last 24 h)")}${kpi(n1(o.renew), "renewed a day")}${kpi(n1(o.sustainable), "a day lasts the week")}
      ${kpi(o.out ? `<span class="warn">${new Date(o.out).toLocaleString([], { weekday: "short", hour: "numeric" })}</span>` : "the week", o.out ? "every limit reached, at this rate" : "lasts, at this rate")}${kpi(o.needed, `logins this rate needs; you have ${o.n}`)}</div>
    <div class="chart"><svg viewBox="0 0 ${W} ${Hh}" preserveAspectRatio="none" role="img" aria-label="Weekly limits left over the coming week">
      ${resets.map((t) => `<line x1="${X(t)}" x2="${X(t)}" y1="0" y2="${Hh}" stroke="#e2dfd6" stroke-dasharray="3 3"><title>a login resets ${new Date(t).toLocaleString()}</title></line>`).join("")}
      <path d="${path(o.seriesSustainable)}" fill="none" stroke="#b9b2a4" stroke-width="2" stroke-dasharray="6 4" vector-effect="non-scaling-stroke"/>
      <path d="${path(o.series)}" fill="none" stroke="${fits ? "#2f5d50" : "#b3261e"}" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>
      <div class="xt muted small">${days}</div>
      <div class="legend"><span><i style="background:${fits ? "#2f5d50" : "#b3261e"}"></i>weekly limits left at the last day's rate (${n1(o.rate)} a day)</span><span><i style="background:#b9b2a4"></i>at ${n1(o.sustainable)} a day, the most that lasts the week</span><span class="muted">dashed lines: a login resets</span></div></div>
    <div class="muted small">Next reset: ${esc(o.next.label)} ${ta(o.next.at)}, with ${pct(o.next.left)} left${o.next.left > 0.005 ? ", which is lost unused" : ""}. Work goes to the login that resets soonest first.</div>
    <table class="agents"><thead><tr><th>Login</th><th>Weekly limit</th><th>Resets</th><th>5-hour limit</th><th>Resets</th><th class="num">Used, last 24 h</th></tr></thead><tbody>
      ${logins.map((l) => `<tr><td><b>${esc(l.label)}</b><div class="muted">${esc(l.plan)}</div></td><td>${pct(l.week.used)}${meter(l.week.used)}</td><td>${ta(l.week.resetsAt)}</td><td>${pct(l.five.used)}${meter(l.five.used)}</td><td>${ta(l.five.resetsAt)}</td><td class="num">${pct(day(l))}</td></tr>`).join("")}</tbody></table>
    <div class="muted small">Limits are what ${p === "Claude" ? "Anthropic" : "OpenAI"} reports for each login after every turn. They count use outside these agents too, so they can't be split into turns or agents; the outlook uses only them.</div></section>`;
}

function auditView() {
  return `<main class="page"><h1>Audit trail</h1><input id="af" placeholder="Filter (agent, host, action…)"><div id="al"></div></main>`;
}
function fillAudit() {
  const q = ((document.getElementById("af") as HTMLInputElement)?.value ?? "").toLowerCase(), el = document.getElementById("al"); if (!el) return;
  el.innerHTML = `<table class="agents"><thead><tr><th>When</th><th>Who</th><th>Action</th><th>On</th><th>Detail</th></tr></thead><tbody>${B.audit.filter((x) => !q || JSON.stringify(x).toLowerCase().includes(q)).slice(0, 300).map((x) => `<tr><td>${ta(x.t)}</td><td>${esc(x.actor)}</td><td>${esc(x.action)}</td><td>${esc(x.target)}</td><td class="muted">${esc(x.detail ?? "")}</td></tr>`).join("")}</tbody></table>`;
}
function memoryView() {
  const m = B.memory, total = m.notes.reduce((s, n) => s + n.size, 0);
  const byNs = (ns: string) => m.notes.filter((n) => n.namespace === ns);
  return `<main class="page"><h1>Agent memory</h1>
    <p class="muted">Agent memory lets Claude and Codex keep short notes across sessions. Global notes are seen by every agent; notes in a namespace only on the hosts you attach it to; each agent also has its own notes.</p>
    <div class="row"><span class="st ${m.on ? "idle" : ""}">${m.on ? "On" : "Off"}</span><span class="muted">${m.notes.length} notes · ${kb(total)}</span>
      <button class="small" data-mem="toggle">${m.on ? "Turn off" : "Turn on"}</button><button class="small" data-mem="export">Export</button><button class="small danger" data-mem="delete-all">Delete all notes</button></div>
    ${m.namespaces.map((ns) => `<details class="ns" open><summary><b>${esc(ns.name)}</b> <span class="muted">${byNs(ns.name).length} note${byNs(ns.name).length === 1 ? "" : "s"} · attached to ${esc(ns.attached.join(", "))}</span></summary>
      ${byNs(ns.name).map((n) => `<div class="note row"><div><b>${esc(n.name)}</b><div class="muted">${esc(n.description)}</div></div><span class="spacer"></span><span class="muted small">${kb(n.size)} · ${ta(n.updated)} by ${esc(n.by)}</span><button class="small" data-note-del="${esc(n.name)}">Delete</button></div>`).join("") || `<div class="muted pad">No notes.</div>`}</details>`).join("")}
  </main>`;
}
function networksView() {
  const name = (id: string) => B.agent(id)?.name ?? id;
  return `<main class="page"><h1>Agent networks</h1>
    <p class="muted">A network is who may message whom. Agents in a network can reach each other directly (on one host over its local bus, across hosts through the relay); "through its coordinator" means members talk to the coordinator, who passes work on.</p>
    ${B.networks.map((n) => `<div class="card"><div class="row"><b>${esc(n.name)}</b><span class="muted">${n.members.length} agents · ${n.rule === "all" ? "everyone may message everyone" : `through its coordinator, ${esc(name(n.coordinator ?? ""))}`}</span><span class="spacer"></span>${n.name === "default" ? "" : `<button class="small" data-net-del="${n.id}">Remove</button>`}</div>
      <div class="links">${n.members.map((id) => `<a href="${href({ view: "hosts", agent: name(id) })}" data-nav><span class="dot ${B.agent(id)?.status ?? ""}"></span>${esc(name(id))}</a>`).join("")}</div></div>`).join("")}
    <button class="small primary" id="net-new">+ New network</button></main>`;
}
function policyView() {
  return `<main class="page"><h1>Team policy</h1><p class="muted">The rules the host enforces for every agent of the team (design). A rule marked fixed can't be waived from the page.</p>
    <table class="agents"><thead><tr><th>Scope</th><th>Rule</th><th>Effect</th></tr></thead><tbody>${B.policy.map((p) => `<tr><td>${p.scope}</td><td>${esc(p.rule)}${p.why ? `<div class="muted">${esc(p.why)}</div>` : ""}</td><td><span class="st ${p.effect === "deny" ? "blocked" : p.effect === "ask" ? "needs-approval" : "idle"}">${p.effect}${p.waivable === false ? " · fixed" : ""}</span></td></tr>`).join("")}</tbody></table></main>`;
}

// ---- the chat pane (chat/): mounted once per agent and kept while that agent is open, on any tab and in either
// layout (B3: no second render of a long thread); a redraw detaches it and puts it back where it was scrolled (B5)
let mounted: { id: string; pane: { dispose(): void }; host: HTMLElement; top: number; bottom: boolean } | null = null;
function detachChat() {
  if (!mounted || !mounted.host.isConnected) return;
  const s = mounted.host.querySelector<HTMLElement>(".pc-stream");
  if (s) { mounted.top = s.scrollTop; mounted.bottom = s.scrollHeight - s.scrollTop - s.clientHeight < 40; }
  mounted.host.remove();
}
function placeChat() {
  const slot = document.getElementById("chat-slot"), a = cur();
  if (!a || (mounted && mounted.id !== a.id)) { mounted?.pane.dispose(); mounted = null; }
  if (!slot || !a) return;
  if (!mounted) {
    const host = document.createElement("div");
    host.className = "chat-host";
    slot.append(host);
    mounted = { id: a.id, host, pane: mountChat(host, a.id, B as unknown as Mock), top: 0, bottom: true };
    return;
  }
  slot.append(mounted.host);
  const s = mounted.host.querySelector<HTMLElement>(".pc-stream");
  if (s) s.scrollTop = mounted.bottom ? s.scrollHeight : mounted.top;
}

// ---- draw: the layout for the route, then every region
let drawnKey = "";
function draw() {
  const a = cur();
  if ((route.view === "chat" || (route.view === "hosts" && route.agent)) && !a && B.agents.length && route.agent) return go({ view: route.view, agent: B.agents[0].name }, true);
  if (route.view === "chat" && !route.agent && B.agents.length) return go({ view: "chat", agent: B.agents[0].name }, true);
  // (an earlier name, or an id: the URL is replaced by the agent's current name)
  if (a && route.agent && route.agent !== a.name) return go({ view: route.view, agent: a.name, tab: route.tab, t: route.t }, true);
  const key = `${route.view}|${route.agent ?? ""}|${route.tab}|${route.q ?? ""}|${route.t ?? ""}`;
  detachChat(); // (not disposed: re-placed below with its scroll position)
  document.title = `${a ? a.name + " · " : ""}${{ hosts: "Hosts", chat: "Chat", search: "Search", usage: "Usage", audit: "Audit", memory: "Memory", networks: "Networks", policy: "Policy" }[route.view]} · Sagebrush Agents`;
  const body = route.view === "hosts" ? hostsView() : route.view === "chat" ? chatView() : route.view === "search" ? searchView() : route.view === "usage" ? usageView() : route.view === "audit" ? auditView() : route.view === "memory" ? memoryView() : route.view === "networks" ? networksView() : policyView();
  $("#app").innerHTML = top() + body + `<div id="toast" class="toast" hidden></div>`;
  cache.clear();
  drawnKey = key;
  placeChat();
  if (route.view === "audit") fillAudit();
  refresh();
  refreshTimes();
  if (route.view === "usage" && location.hash === "#subs") requestAnimationFrame(() => document.getElementById("subs")?.scrollIntoView());
  if (route.tab === "log" && route.t) requestAnimationFrame(() => document.querySelector(".logl.hit")?.scrollIntoView({ block: "center" }));
}
// (a tick: regions only; the memory, networks and search pages and the audit redraw when not being typed into)
let pending = false;
B.on(() => {
  if (pending) return; pending = true;
  requestAnimationFrame(() => {
    pending = false;
    refresh();
    if (route.view === "audit" && document.activeElement?.id !== "af") fillAudit();
    if ((route.view === "memory" || route.view === "networks") && !document.querySelector("dialog[open]")) { const html = route.view === "memory" ? memoryView() : networksView(); const m = $("main.page"); if (m && m.outerHTML.length !== html.length) { m.outerHTML = html; refreshTimes(); } }
  });
});
// ---- B2: the dividers drag (the left column, and the agent pane on the hosts page); widths kept in this browser
const SPLIT = { left: { key: "pilot-split-left", min: 180, max: 520 }, pane: { key: "pilot-split-pane", min: 360, max: 1400 } } as const;
for (const [k, v] of Object.entries(SPLIT)) { const w = localStorage.getItem(v.key); if (w) document.documentElement.style.setProperty(`--${k}`, `${w}px`); }
document.addEventListener("pointerdown", (ev) => {
  const h = (ev.target as HTMLElement).closest<HTMLElement>("[data-split]"); if (!h) return;
  ev.preventDefault();
  const k = h.dataset.split as keyof typeof SPLIT, box = h.parentElement!.getBoundingClientRect();
  h.setPointerCapture(ev.pointerId); h.classList.add("drag"); document.body.classList.add("dragging");
  const move = (e: PointerEvent) => {
    const raw = k === "left" ? e.clientX - box.left : box.right - e.clientX;
    const w = Math.round(Math.max(SPLIT[k].min, Math.min(SPLIT[k].max, raw, box.width - 360)));
    document.documentElement.style.setProperty(`--${k}`, `${w}px`); localStorage.setItem(SPLIT[k].key, String(w));
  };
  const up = () => { h.removeEventListener("pointermove", move); h.classList.remove("drag"); document.body.classList.remove("dragging"); };
  h.addEventListener("pointermove", move); h.addEventListener("pointerup", up, { once: true }); h.addEventListener("pointercancel", up, { once: true });
});
let toastTimer: ReturnType<typeof setTimeout> | undefined;
function toast(s: string) { const t = document.getElementById("toast"); if (!t) return; t.textContent = s; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 3500); }

// ---- dialogs
function dialog(title: string, inner: string, onMount: (box: HTMLElement, close: () => void) => void) {
  const d = document.createElement("dialog");
  d.className = "dlg";
  d.innerHTML = `<div class="dlg-head"><h3>${title}</h3><button class="x" aria-label="Close">✕</button></div>${inner}`;
  document.body.append(d);
  const close = () => { d.close(); d.remove(); };
  d.addEventListener("close", () => d.remove());
  $(".x", d).onclick = close;
  onMount(d, close);
  d.showModal();
}
const copyBtn = (text: string, label = "Copy") => `<button type="button" class="small copy" data-copy="${esc(text)}">${label}</button>`;
function pairDialog() {
  // (A11: this computer, once paired, isn't offered again)
  const hasComputer = B.hosts.some((h) => h.kind === "computer");
  let kind: "computer" | "vm" = hasComputer ? "vm" : "computer";
  dialog("Pair a host", `<div class="seg choice"><button type="button" data-kind="computer" ${hasComputer ? "disabled title=\"This computer is already paired\"" : ""}>This computer${hasComputer ? " (paired)" : ""}</button><button type="button" data-kind="vm">A VM or server</button></div><div id="pairbody"></div>`, (box, close) => {
    let code = "";
    const show = async () => {
      box.querySelectorAll<HTMLElement>("[data-kind]").forEach((b) => b.classList.toggle("on", b.dataset.kind === kind));
      if (code) B.cancelPair(code);
      const p = await B.newPairCode(kind);
      code = p.code;
      $("#pairbody", box).innerHTML = `<div class="step"><div class="muted">1. Run this on the ${kind === "vm" ? "VM or server" : "computer"}:</div>
          <div class="cmdrow"><pre class="cmd">${esc(p.command)}</pre>${copyBtn(p.command)}</div>
          <div class="muted">Code <b class="code">${esc(p.code)}</b> ${copyBtn(p.code, "Copy code")} · valid 10 minutes</div></div>
        <div class="step"><label>Name <input id="hname" value="${kind === "vm" ? "gpu-vm-2" : "Studio iMac"}"></label></div>
        <div class="row"><button class="primary" id="ran">I ran it</button><button id="cancel">Cancel</button></div>
        <p class="demo-note">Demo: "I ran it" stands in for running the command on the host.</p>`;
      $("#cancel", box).onclick = () => { B.cancelPair(code); close(); };
      $("#ran", box).onclick = async () => {
        const r = await B.ranPairCommand(code, ($("#hname", box) as HTMLInputElement).value);
        $("#pairbody", box).innerHTML = `<div class="step"><div class="muted">2. The host asked to join. Check that it shows this fingerprint, then approve:</div>
          <div class="card"><b>${esc(r.subject?.name ?? "")}</b> <span class="muted">${esc(r.subject?.os ?? "")}</span><div class="fp">${esc(r.subject?.fingerprint ?? "")}</div></div></div>
          <div class="row"><button class="primary" id="approve">Approve (signed)</button><button id="cancel2">Cancel</button></div>`;
        $("#cancel2", box).onclick = () => { B.cancelPair(code); close(); };
        $("#approve", box).onclick = async () => { close(); toast("Approving: confirm on your device…"); await B.approvePair(code).catch(() => {}); };
      };
    };
    box.querySelectorAll<HTMLButtonElement>("[data-kind]").forEach((b) => b.addEventListener("click", () => { if (b.disabled) return; kind = b.dataset.kind as "computer" | "vm"; void show(); }));
    void show();
  });
}
function newAgentDialog() {
  const hosts = B.hosts;
  dialog("Start an agent", `<form id="na">
    <label>Agent <select name="provider"><option>Claude</option><option>Codex</option></select></label>
    <label>Name <input name="name" placeholder="e.g. release-notes" spellcheck="false" autocomplete="off"><span class="muted small">Unique in your account; lowercase letters, digits and hyphens. It's the agent's URL.</span></label>
    <label>Host <select name="host">${hosts.map((h) => `<option value="${h.id}">${esc(h.name)}${h.status === "offline" ? " (offline)" : ""}</option>`).join("")}</select></label>
    <label>Subscription <select name="pool">${B.pools.map((p) => `<option value="${p.id}" data-provider="${p.provider}">${p.provider}: ${esc(p.plan)} (${B.seatsUsed(p.id)}/${p.seats} logins in use${p.state !== "ok" ? ", " + (p.state === "exhausted" ? "limit reached" : "sign-in expired") : ""})</option>`).join("")}</select></label>
    <label>Task <textarea name="task" rows="3" placeholder="What should it do? e.g. Fix the failing parser tests"></textarea></label>
    <label>Permissions <select name="perm"><option value="ask">Ask before every change</option><option value="edits" selected>May edit files, asks before commands</option><option value="trusted">Trusted: may edit and run</option></select></label>
    <div class="err" id="naerr"></div><div class="row"><button class="primary">Start</button><button type="button" id="nacancel">Cancel</button></div></form>`, (box, close) => {
    const f = $("#na", box) as HTMLFormElement;
    const sel = (n: string) => f.elements.namedItem(n) as HTMLSelectElement;
    const sync = () => { for (const o of Array.from(sel("pool").options)) if (o.dataset.provider === sel("provider").value) { sel("pool").value = o.value; break; } };
    sel("provider").onchange = sync; sync();
    $("#nacancel", box).onclick = close;
    f.onsubmit = async (e) => {
      e.preventDefault();
      const v = (n: string) => (f.elements.namedItem(n) as HTMLInputElement).value;
      const r = await B.startAgent({ name: v("name").trim(), provider: v("provider") as "Claude" | "Codex", hostId: v("host"), poolId: v("pool"), task: v("task").trim(), permissions: v("perm") as Permissions });
      if (typeof r === "string") { $("#naerr", box).textContent = r; return; }
      close(); go({ view: route.view === "chat" ? "chat" : "hosts", agent: r.name });
    };
  });
}
function sensorDialog(agentId: string) {
  const others = B.agents.filter((x) => x.id !== agentId);
  dialog("Add a sensor", `<form id="sf">
    <label>Wake the agent when <select name="kind"><option value="ci">CI finishes on a pull request</option><option value="file">a file exists (optionally containing text)</option><option value="at">it's a given time</option><option value="agent-turn">another agent ends a turn</option><option value="exit">a command exits</option></select></label>
    <label id="sf-a">Pull request, file, time or command <input name="a" placeholder="#2470"></label>
    <label id="sf-b" hidden>Agent <select name="b">${others.map((x) => `<option>${esc(x.name)}</option>`).join("")}</select></label>
    <div class="row"><button class="primary">Add</button><button type="button" id="sfc">Cancel</button></div></form>`, (box, close) => {
    const f = $("#sf", box) as HTMLFormElement, kindSel = f.elements.namedItem("kind") as HTMLSelectElement;
    const ph: Record<string, string> = { ci: "#2470", file: "build/report.json", at: "tomorrow 9:00", exit: "npm run e2e" };
    kindSel.onchange = () => { const k = kindSel.value; $("#sf-b", box).hidden = k !== "agent-turn"; $("#sf-a", box).hidden = k === "agent-turn"; (f.elements.namedItem("a") as HTMLInputElement).placeholder = ph[k] ?? ""; };
    $("#sfc", box).onclick = close;
    f.onsubmit = (e) => {
      e.preventDefault();
      const k = kindSel.value as Sensor["kind"], a = (f.elements.namedItem("a") as HTMLInputElement).value || ph[k], b = (f.elements.namedItem("b") as HTMLSelectElement).value;
      const title = k === "ci" ? `CI on PR ${a}` : k === "file" ? `${a} exists` : k === "at" ? `At ${a}` : k === "agent-turn" ? `When ${b} ends a turn` : `\`${a}\` exits`;
      B.addSensor({ agent: agentId, kind: k, title, detail: k === "ci" ? "when every check has finished" : k === "exit" ? "in the project directory" : "" });
      close();
    };
  });
}
function networkDialog() {
  dialog("New agent network", `<form id="nf"><label>Name <input name="name" value="reviewers" required></label>
    <fieldset><legend>Members</legend>${B.agents.map((a) => `<label class="inline"><input type="checkbox" name="m" value="${a.id}"> ${esc(a.name)}</label>`).join("")}</fieldset>
    <label>Who may message whom <select name="rule"><option value="all">Everyone may message everyone</option><option value="via-coordinator">Through a coordinator</option></select></label>
    <div class="row"><button class="primary">Create</button><button type="button" id="nfc">Cancel</button></div></form>`, (box, close) => {
    const f = $("#nf", box) as HTMLFormElement;
    $("#nfc", box).onclick = close;
    f.onsubmit = (e) => { e.preventDefault(); const ms = Array.from(f.querySelectorAll<HTMLInputElement>("input[name=m]:checked")).map((x) => x.value); B.addNetwork((f.elements.namedItem("name") as HTMLInputElement).value, ms, (f.elements.namedItem("rule") as HTMLSelectElement).value as "all", ms[0]); close(); };
  });
}

// ---- events (delegated: they survive every redraw)
document.addEventListener("click", (ev) => {
  const t = ev.target as HTMLElement;
  if (t.closest(".chat-host")) return;
  const nav = t.closest("a[data-nav]") as HTMLAnchorElement | null;
  if (nav && !ev.metaKey && !ev.ctrlKey) { ev.preventDefault(); history.pushState(null, "", nav.getAttribute("href")!); route = parse(); return draw(); }
  const rowGo = t.closest("[data-go]") as HTMLElement | null;
  const la = t.closest<HTMLElement>("[data-logall]");
  if (la) { logAll = la.dataset.logall!; const el = document.querySelector<HTMLElement>(".tabbody"), h0 = el?.scrollHeight ?? 0; refresh(); if (el) el.scrollTop += el.scrollHeight - h0; return; }
  if (rowGo && !t.closest("button")) { ev.preventDefault(); history.pushState(null, "", rowGo.dataset.go!); route = parse(); return draw(); }
  const el = t.closest("[data-act],[data-answer],[data-login],[data-scen],[data-rec],[data-copy],[data-sensor-add],[data-sensor-del],[data-mem],[data-note-del],[data-net-del],#pair,#new,#scen,#net-new") as HTMLElement | null;
  if (!el) { if (!t.closest(".menu")) { const m = document.getElementById("scenmenu"); if (m) m.hidden = true; } return; }
  const d = el.dataset;
  if (d.copy !== undefined) { void navigator.clipboard?.writeText(d.copy).then(() => { el.textContent = "Copied"; setTimeout(() => (el.textContent = "Copy"), 1200); }, () => toast("Copy failed: select and copy instead")); return; }
  if (el.closest("dialog")) return;
  ev.preventDefault();
  if (d.act) { const [op, id] = d.act.split(":"); if (op === "stop") B.stop(id); else if (op === "restart") B.restart(id); else B.archive(id); }
  else if (d.answer) { const [id, att, ok] = d.answer.split(":"); B.answer(id, att, ok === "1"); }
  else if (d.login) { B.renewLogin(d.login); toast("Signed in again: the subscription's agents go on."); }
  else if (d.scen) {
    $("#scenmenu").hidden = true;
    if (d.scen === "reset") return location.assign("/hosts");
    B.scenario(d.scen);
    if (d.scen === "team") setTimeout(() => { const tm = B.teams[0]; if (tm) go({ view: "hosts", agent: B.agent(tm.coordinator)?.name }); }, 300);
  }
  else if (d.rec) { const [id, action] = d.rec.split(":"); B.resolve(id, action as "restart" | "dismiss"); if (action === "restart") toast("Restarting dev-server (signed)…"); }
  else if (d.sensorAdd) sensorDialog(d.sensorAdd);
  else if (d.sensorDel) B.removeSensor(d.sensorDel);
  else if (d.mem === "toggle") B.setMemoryOn(!B.memory.on);
  else if (d.mem === "export") { const blob = new Blob([JSON.stringify(B.memory.notes, null, 2)], { type: "application/json" }); const u = URL.createObjectURL(blob); const a = Object.assign(document.createElement("a"), { href: u, download: "agent-memory.json" }); a.click(); URL.revokeObjectURL(u); }
  else if (d.mem === "delete-all") { if (confirm(`Delete all ${B.memory.notes.length} notes? This can't be undone.`)) B.deleteAllNotes(); }
  else if (d.noteDel) B.deleteNote(d.noteDel);
  else if (d.netDel) B.removeNetwork(d.netDel);
  else if (el.id === "pair") pairDialog();
  else if (el.id === "new") newAgentDialog();
  else if (el.id === "net-new") networkDialog();
  else if (el.id === "scen") $("#scenmenu").hidden = !$("#scenmenu").hidden;
});
document.addEventListener("change", (ev) => {
  const t = ev.target as HTMLInputElement;
  if (t.id === "speed") B.speed = Number(t.value);
  else if (t.id === "arch") { showArchived = t.checked; refresh(); }
  else if (t.dataset.perm) B.setPermissions(t.dataset.perm, t.value as Permissions);
  else if (t.dataset.net) { const [nid, aid] = t.dataset.net.split(":"); const n = B.networks.find((x) => x.id === nid); if (n) B.setNetworkMembers(nid, t.checked ? [...n.members, aid] : n.members.filter((m) => m !== aid)); }
});
document.addEventListener("input", (ev) => { if ((ev.target as HTMLElement).id === "af") fillAudit(); });
document.addEventListener("submit", (ev) => {
  const rf = (ev.target as HTMLElement).closest("form[data-rename]") as HTMLFormElement | null;
  if (rf) {
    ev.preventDefault();
    const id = rf.dataset.rename!, n = (rf.elements.namedItem("n") as HTMLInputElement).value.trim();
    const err = B.rename(id, n);
    if (err) { (rf.querySelector("[data-rename-err]") as HTMLElement).textContent = err; return; }
    toast(`Renamed to ${n}`);
    return go({ view: route.view, agent: n, tab: "settings" }, true);
  }
  if ((ev.target as HTMLElement).id !== "searchform") return;
  ev.preventDefault();
  go({ view: "search", q: ($("#q") as HTMLInputElement).value });
});
document.addEventListener("keydown", (ev) => {
  const typing = /INPUT|TEXTAREA|SELECT/.test((ev.target as HTMLElement).tagName);
  if (ev.key === "/" && !typing) { ev.preventDefault(); ($("#q") as HTMLInputElement)?.focus(); }
});
if (location.pathname === "/" || location.pathname === "/index.html") history.replaceState(null, "", "/hosts");
route = parse();
draw();
(window as unknown as { pilot: FleetBackend; pilotGo: typeof go }).pilot = B;
(window as unknown as { pilotGo: typeof go }).pilotGo = go;
void drawnKey;
