// The agent-hosts pilot (ux/agents-pilot): the page shell, on the contract-shaped mock fleet (mock/, through
// fleet-adapter.ts). Every screen has its own URL (A2):
// Every path is under /agents/ (C6: the pages are part of the Sagebrush site); a path without it is redirected.
//   /agents/hosts                hosts, agents, subscriptions, Needs you, messages between agents
//   /agents/all                  every agent in one filterable table, with bulk changes (C9)
//   /hosts/<agent>[/<tab>]       the same, with that agent's pane open (tabs: chat, log, usage, sensors, memory, settings)
//   /chat/<agent>[/<tab>]        agents in a sidebar, the agent filling the page
//   /search?q=...                search across every agent's chat, messages and logs (client side: A10)
//   /usage?range=&by=&m=          usage over time and by agent, model, host or subscription; the subscriptions' outlook
//   /audit  /memory  /networks  /policy
// The layout is drawn once per route; the clock's ticks only refresh the regions whose content changed, so scroll
// positions, open menus, focus and the chat pane are never disturbed (A3, A6, A8).
import type { Mock, Agent, Host, Permissions } from "./stub";
import { FleetBackend, MODELS, EFFORTS, type AgentConfig, type ExtraHost, type ExtraPool, type Sensor } from "./fleet-adapter";
import { mountChat } from "./chat/index";
import { enterSends, setEnterSends, md as richMd } from "./editor";
import { openArtifactViewer, ARTIFACT_CSS, artifactBody } from "./artifacts";
import { initSelectionTools, SELECTION_CSS } from "./selection";
import { artifactIcon, artifactLabel } from "../../workspace/agent-chat/view";
import { initTimeago, timeagoHtml, refreshTimes } from "./timeago";
import { Usage, METRIC, fmt, type Metric, type Provider, type UsageRow } from "./usage";

const B = new FleetBackend();
document.head.append(Object.assign(document.createElement("style"), { textContent: ARTIFACT_CSS + SELECTION_CSS }));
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
type Tab = "chat" | "log" | "usage" | "artifacts" | "sensors" | "memory" | "settings";
const TABS: Tab[] = ["chat", "log", "usage", "artifacts", "sensors", "memory", "settings"];
type Range = "24h" | "7d" | "30d";
type By = "agent" | "model" | "host" | "subscription";
type Route = { view: "hosts" | "all" | "chat" | "search" | "artifacts" | "usage" | "storage" | "audit" | "memory" | "networks" | "policy"; agent?: string; tab: Tab; q?: string; t?: number; range?: Range; by?: By; m?: Metric };
const VIEWS = ["hosts", "all", "chat", "search", "artifacts", "usage", "storage", "audit", "memory", "networks", "policy"];
const ROOT = "/agents";
let route: Route = parse();
function parse(): Route {
  const parts = location.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  if (parts[0] === "agents") parts.shift();
  const q = new URLSearchParams(location.search), hash = new URLSearchParams(location.hash.slice(1));
  const view = (VIEWS.includes(parts[0]) ? parts[0] : "hosts") as Route["view"];
  const tab = (TABS.includes(parts[2] as Tab) ? parts[2] : "chat") as Tab;
  const pick = <T extends string>(v: string | null, ok: readonly T[], d: T) => (ok.includes(v as T) ? (v as T) : d);
  return { view, agent: parts[1], tab, q: q.get("q") ?? undefined, t: hash.get("t") ? Number(hash.get("t")) : undefined,
    range: pick(q.get("range"), ["24h", "7d", "30d"] as const, "24h"), by: pick(q.get("by"), ["agent", "model", "host", "subscription"] as const, "agent"), m: pick(q.get("m"), Object.keys(METRIC) as Metric[], "output") };
}
const agentByName = (n?: string) => { if (!n) return undefined; const r = B.resolveName(n); return r ? B.agent(r.id) : undefined; };
function href(r: Partial<Route>) {
  const v = r.view ?? "hosts";
  if (v === "search") return `${ROOT}/search?q=${encodeURIComponent(r.q ?? "")}`;
  if (v === "all" && r.q) return `${ROOT}/all?q=${encodeURIComponent(r.q)}`;
  if (v === "usage") return `${ROOT}/usage?range=${r.range ?? "24h"}&by=${r.by ?? "agent"}&m=${r.m ?? "output"}`;
  if ((v === "hosts" || v === "chat") && r.agent) return `${ROOT}/${v}/${encodeURIComponent(r.agent)}${r.tab && r.tab !== "chat" ? `/${r.tab}` : ""}${r.t ? `#t=${r.t}` : ""}`;
  return `${ROOT}/${v}`;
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
  memstate: () => memState(),
  arts: () => artList(B.allArtifacts().filter((r) => !artQ || `${r.a.title} ${r.agentName} ${r.a.path ?? ""} ${r.a.kind}`.toLowerCase().includes(artQ.toLowerCase())), true),
  stor: () => storageBody(),
  allbulk: () => allBulk(),
  alllist: () => allList(),
  memlimits: () => memLimits(),
  memlist: () => memList(),
  nets: () => netCards(),
  // (C12: at most 15 here, every agent on /agents/all: the ones that need you, then pinned ones, then by name; rows
  //  don't move as agents start and finish turns)
  agents: () => {
    const all = B.agents.filter((a) => showArchived || a.status !== "archived");
    const rank = (a: Agent) => (a.status === "needs-approval" || a.status === "blocked" ? 0 : B.config(a.id).pinned ? 1 : 2);
    const shown = all.slice().sort((x, y) => rank(x) - rank(y) || x.name.localeCompare(y.name)).slice(0, 15);
    return shown.map(agentRow).join("") + (all.length > shown.length ? `<tr><td colspan=4><a href="${href({ view: "all" })}" data-nav>All ${all.length} agents</a> <span class="muted">· here: the ones that need you, then pinned ones, then by name</span></td></tr>` : "") || `<tr><td colspan=4 class="muted">No agents yet. Start one.</td></tr>`;
  },
  needsCount: () => { const n = needsCount(); return n ? `<span class="badge">${n}</span>` : ""; },
  needs: () => needs(),
  // (F1: on every page, a mark when agents wait for the person; it leads to Needs you)
  needsTop: () => {
    const n = needsCount(); if (!n) return "";
    const who = [...new Set([...B.questions.open().map((q) => B.agent(q.agent)?.name ?? ""), ...B.agents.filter((a) => a.status === "needs-approval" || a.status === "blocked").map((a) => a.name)])];
    return `<a class="needs-pill" href="${href({ view: "hosts" })}#needs" data-nav title="${esc(who.length ? `Waiting for you: ${who.join(", ")}` : "Things to look at")}">● ${n} need${n === 1 ? "s" : ""} you</a>`;
  },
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
    <div class="links">${agents.slice(0, 8).map((a) => `<a href="${href({ view: "hosts", agent: a.name })}" data-nav><span class="dot ${a.status}"></span>${esc(a.name)}</a>`).join("")}${agents.length > 8 ? `<a href="${href({ view: "all", q: h.name })}" data-nav class="muted">all ${agents.length}…</a>` : ""}</div>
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
  let n = B.records.filter((r) => r.state === "open").length + B.questions.open().length;
  for (const a of B.agents) if (a.status === "needs-approval" || a.status === "blocked") n++;
  return n;
}
function needs() {
  const out: string[] = [];
  // (questions first: an agent that asked is waiting on the person's words, not a click)
  for (const q of B.questions.open()) {
    const a = B.agent(q.agent), changed = q.revision > (B.questions.seen.get(q.id) ?? 1);
    out.push(`<div class="appr q"><b>❓ ${esc(a?.name ?? "")}</b> asks: ${esc(q.title)}${changed ? ` <span class="qtag">revised${q.note ? `: ${esc(q.note)}` : ""}</span>` : ""}<ol class="qlist">${q.questions.map((x) => `<li>${esc(x.header)}</li>`).join("")}</ol>
      <div class="row"><a class="btn small primary" href="${href({ view: "chat", agent: a?.name })}" data-nav>Answer</a><span class="muted small">asked ${ta(q.created)}${q.revision > 1 ? ` · revision ${q.revision}, ${ta(q.updated)}` : ""}</span></div></div>`);
  }
  for (const r of B.records.filter((x) => x.state === "open"))
    out.push(`<div class="appr ${r.kind}"><b>${r.kind === "job-died" ? "⚠ Job died" : "⛔ Blocked by policy"}</b> · ${ta(r.t)}<div>${esc(r.title)}</div><div class="muted">${esc(r.detail)}</div>
      <div class="row">${r.kind === "job-died" ? `<button class="small primary" data-rec="${r.id}:restart">Restart job (signed)</button>` : `<a href="${href({ view: "policy" })}" data-nav>See the team policy</a>`}<button class="small" data-rec="${r.id}:dismiss">Dismiss</button>${r.agentId ? `<a href="${href({ view: "hosts", agent: B.agent(r.agentId)?.name })}" data-nav>open ${esc(B.agent(r.agentId)?.name ?? "agent")}</a>` : ""}</div></div>`);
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
// (C12: with dozens of agents the sidebar filters and folds by host; the open agent's host stays open)
let sideQ = "";
const sideShut = new Set<string>();
function sidebar() {
  const q = sideQ.trim().toLowerCase();
  return B.hosts.map((h) => { const all = B.agents.filter((a) => a.hostId === h.id && (showArchived || a.status !== "archived")), as = q ? all.filter((a) => a.name.includes(q)) : all, shut = !q && sideShut.has(h.id) && !as.some((a) => a.name === route.agent);
    return as.length ? `<button type="button" class="side-h" data-side-host="${h.id}"><span class="caret">${shut ? "▸" : "▾"}</span><span class="dot ${h.status}"></span>${esc(h.name)}<span class="muted">${as.length}</span></button>${shut ? "" : as.map((a) => `<a href="${href({ view: "chat", agent: a.name, tab: route.tab })}" data-nav class="side-a ${route.agent === a.name ? "sel" : ""}"><span class="dot ${a.status}"></span>${esc(a.name)}<span class="muted">${STATUS_WORD[a.status]}</span></a>`).join("")}` : ""; }).join("") || `<div class="muted pad">No agent matches.</div>`;
}

// ---- an agent's pane
const cur = () => agentByName(route.agent);
/** a turn is running (William: Stop only then, on every tab, in the header whose height never changes) */
const running = (a: Agent) => a.status === "working" || a.status === "needs-approval" || a.status === "starting";
function paneHead() {
  const a = cur(); if (!a) return "";
  const h = B.host(a.hostId), dead = a.status === "stopped" || a.status === "archived";
  return `<span class="dot ${a.status}"></span><b>${esc(a.name)}</b><span class="st ${a.status}">${STATUS_WORD[a.status]}</span><span class="muted">${a.provider} on ${esc(h?.name ?? "")}</span><span class="spacer"></span>
    ${a.status === "stopped" ? `<button class="small" data-act="restart:${a.id}">Restart</button><button class="small" data-act="archive:${a.id}">Archive</button>` : !dead && running(a) ? `<button class="small pc-danger" data-act="stop:${a.id}" title="Interrupt the running turn">Stop</button>` : ""}
    ${route.view === "hosts" ? `<a class="btn small" href="${href({ view: "hosts" })}" data-nav title="Close">✕</a>` : ""}`;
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
  if (route.tab === "artifacts") return `<div class="pad"><p class="muted small">What ${esc(a.name)} made in its turns, newest change first; each keeps its versions.</p>${artList(B.artifactsOf(a.id), false)}</div>`;
  if (route.tab === "sensors") {
    const mine = B.sensors.filter((s) => s.agent === a.id);
    return `<p class="muted small pad">Sensors wake ${esc(a.name)} when something happens, so it waits without polling.</p>
      <div class="pad">${mine.map((s) => `<div class="card sensor ${s.state}"><div class="row"><span class="st ${s.state === "active" ? "idle" : s.state === "fired" ? "working" : ""}">${s.state}</span><b>${esc(s.title)}</b><span class="spacer"></span><button class="small" data-sensor-del="${s.id}">Remove</button></div><div class="muted">${esc(s.detail)} · added ${ta(s.created)}${s.lastFired ? ` · last fired ${ta(s.lastFired)}` : ""}</div></div>`).join("") || `<div class="muted">No sensors.</div>`}
      <button class="small primary" data-sensor-add="${a.id}">+ Add a sensor</button></div>`;
  }
  if (route.tab === "memory") {
    const own = B.notesFor(a.id).sort((x, y) => y.accessed - x.accessed);
    return `<div class="pad"><div class="row"><span class="st ${B.memory.on ? "idle" : ""}">${B.memory.on ? "On" : "Off"}</span><span class="muted">${esc(a.name)} sees ${own.length} notes: global, its host's namespaces and its own (agent/${esc(a.name)}/), most recently used first.</span><a href="${href({ view: "memory" })}" data-nav>All memory</a></div>
      ${own.slice(0, 100).map((n) => `<div class="note"><b>${esc(n.name)}</b> <span class="muted">${esc(n.description)} · used ${ta(n.accessed)} by ${esc(n.accessedBy)} · ${kb(n.size)}</span></div>`).join("")}</div>`;
  }
  return "";
}
function cfgFields(a: Agent) {
  const c = B.config(a.id);
  return `<label>Model <select data-cfg="model:${a.id}">${MODELS[a.provider].map((m) => `<option ${c.model === m ? "selected" : ""}>${m}</option>`).join("")}</select></label>
    <label>Reasoning effort <select data-cfg="effort:${a.id}">${EFFORTS.map((e) => `<option ${c.effort === e ? "selected" : ""}>${e}</option>`).join("")}</select></label>
    <label>Fast mode <select data-cfg="fast:${a.id}"><option value="0">off</option><option value="1" ${c.fast ? "selected" : ""}>on</option></select></label>
    <label>Subscription <select data-cfg="sub:${a.id}"><option value="auto">Auto: any ${a.provider} login with room</option>${B.loginsFor(a.provider).map((l) => `<option value="${esc(l.id)}" ${c.sub === l.id ? "selected" : ""}>${esc(l.label)}</option>`).join("")}</select></label>`;
}
function settingsForm(a: Agent) {
  const h = B.host(a.hostId);
  const nets = B.networks;
  const earlier = B.earlierNames(a.id);
  return `<div class="settings">
    <form class="rename" data-rename="${a.id}"><label>Name <span class="row"><input name="n" value="${esc(a.name)}" spellcheck="false" autocomplete="off"><button class="small">Rename</button></span></label>
      <div class="muted small">Unique in your account; 3 to 40 lowercase letters, digits and hyphens. It's the agent's URL: ${ROOT}/chat/${esc(a.name)}.${earlier.length ? ` Earlier names still lead here until another agent takes them: ${earlier.map(esc).join(", ")}.` : ""}</div><div class="err" data-rename-err></div></form>
    <div class="grid2">${cfgFields(a)}</div>
    <label class="inline"><input type="checkbox" data-entersends ${enterSends() ? "checked" : ""}> Enter sends, Shift+Enter for a new line (as in claude.ai). Off: Shift+Enter sends, as in Sagebrush's notebooks. This browser, every agent.</label>
    <label>Permissions <select data-perm="${a.id}">${(["ask", "edits", "trusted"] as Permissions[]).map((p) => `<option value="${p}" ${a.permissions === p ? "selected" : ""}>${p === "ask" ? "Ask before every change" : p === "edits" ? "May edit files, asks before commands" : "Trusted: may edit and run"}</option>`).join("")}</select></label>
    <fieldset><legend>Agent networks</legend>${nets.map((n) => `<label class="inline"><input type="checkbox" data-net="${n.id}:${a.id}" ${n.members.includes(a.id) ? "checked" : ""}> ${esc(n.name)} <span class="muted">(${n.members.length} agents${n.rule === "via-coordinator" ? `, a star through ${esc(B.agent(n.coordinator ?? "")?.name ?? "its hub")}` : ", everyone with everyone"})</span></label>`).join("")}<a href="${href({ view: "networks" })}" data-nav class="small">Manage networks</a></fieldset>
    <div class="muted">Host: ${esc(h?.name ?? "")} · Pool: ${B.pool(a.poolId)?.provider} · Started ${ta(a.created)}</div></div>`;
}

// ---- layouts (drawn per route)
function top() {
  const v = route.view === "chat" ? "chat" : route.view === "hosts" ? "hosts" : "", a = cur();
  return `<header class="top">
    <a class="brand" href="${href({ view: "hosts" })}" data-nav><img src="/favicon.svg" alt="" width="20" height="20"> Sagebrush <b>Agents</b></a><span class="pill">pilot · simulated</span>
    <div class="seg" role="tablist" aria-label="Layout">
      <a href="${href({ view: "hosts", agent: a?.name, tab: route.tab })}" data-nav class="${v === "hosts" ? "on" : ""}">Hosts</a>
      <a href="${href({ view: "chat", agent: a?.name ?? B.agents[0]?.name, tab: route.tab })}" data-nav class="${v === "chat" ? "on" : ""}">Chat</a>
    </div>
    <form class="search" id="searchform"><input id="q" type="search" placeholder="Search chats, messages and logs  ( / )" value="${esc(route.view === "search" ? route.q ?? "" : "")}"></form>
    <div class="spacer"></div>
    <span data-region="needsTop"></span>
    <span data-region="signing"></span>
    <a href="${href({ view: "all" })}" data-nav class="btn ${route.view === "all" ? "on" : ""}">All agents</a>
    <a href="${href({ view: "artifacts" })}" data-nav class="btn ${route.view === "artifacts" ? "on" : ""}">Artifacts</a>
    <a href="${href({ view: "usage" })}" data-nav class="btn ${route.view === "usage" ? "on" : ""}">Usage</a>
    <a href="${href({ view: "storage" })}" data-nav class="btn ${route.view === "storage" ? "on" : ""}">Storage</a>
    <a href="${href({ view: "memory" })}" data-nav class="btn ${route.view === "memory" ? "on" : ""}">Memory</a>
    <a href="${href({ view: "networks" })}" data-nav class="btn ${route.view === "networks" ? "on" : ""}">Networks</a>
    <a href="${href({ view: "audit" })}" data-nav class="btn ${route.view === "audit" ? "on" : ""}">Audit</a>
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
      <div class="sechead" id="needs"><h2>Needs you <span data-region="needsCount"></span></h2></div><div data-region="needs"></div>
      <div class="sechead"><h2>Agents</h2><label class="muted check"><input type="checkbox" id="arch" ${showArchived ? "checked" : ""}> show archived</label><button class="small primary" id="new">+ Start an agent</button></div>
      <table class="agents clickable fixed"><colgroup><col style="width:38%"><col>${cur() ? "" : `<col style="width:130px">`}<col style="width:150px"></colgroup><thead><tr><th>Agent</th><th>Status</th><th class="num">Last 24 hours</th><th></th></tr></thead><tbody data-region="agents"></tbody></table>
      <div data-region="teams"></div>
      <div class="sechead"><h2>Messages between agents</h2></div><div data-region="msgs"></div>
    </section></main>${cur() ? `<div class="split" data-split="pane" title="Drag to resize"></div>${paneShell()}` : ""}</div>`;
}
function chatView() {
  return `<main class="chatlayout"><nav class="side"><button class="primary wide" id="new">+ Start an agent</button><input id="sideq" type="search" placeholder="Filter agents" value="${esc(sideQ)}" autocomplete="off"><div data-region="side"></div><button class="wide" id="pair">+ Pair a host</button></nav><div class="split" data-split="left" title="Drag to resize"></div>${paneShell()}</main>`;
}
function searchView() {
  const q = (route.q ?? "").trim(), ql = q.toLowerCase();
  type Hit = { agent: Agent; t: number; where: string; text: string; go: string };
  const hits: Hit[] = [], archHits: { x: import("./fleet-adapter").ChatArchive; t: number; text: string }[] = [];
  const snip = (s: string) => { const i = s.toLowerCase().indexOf(ql); const a = Math.max(0, i - 60); return (a ? "…" : "") + s.slice(a, i + q.length + 100) + (i + q.length + 100 < s.length ? "…" : ""); };
  if (q.length >= 2) for (const a of B.agents) {
    for (const e of a.thread.entries) {
      if (e.kind === "user") { if (e.text.toLowerCase().includes(ql)) hits.push({ agent: a, t: e.time, where: "you wrote", text: snip(e.text), go: href({ view: "chat", agent: a.name }) }); continue; }
      for (const p of e.parts) if (p.kind === "message" && p.text.toLowerCase().includes(ql)) hits.push({ agent: a, t: e.started, where: "agent wrote", text: snip(p.text), go: href({ view: "chat", agent: a.name }) });
      for (const tool of Object.values(e.tools)) { const s = `${tool.name ?? tool.tool} ${tool.summary ?? ""}\n${tool.output}`; if (s.toLowerCase().includes(ql)) hits.push({ agent: a, t: e.started, where: `tool ${tool.name ?? tool.tool}`, text: snip(s), go: href({ view: "chat", agent: a.name, tab: "log", t: e.started }) }); }
    }
    for (const l of a.log) if (l.line.toLowerCase().includes(ql)) hits.push({ agent: a, t: l.t, where: "log", text: snip(l.line), go: href({ view: "chat", agent: a.name, tab: "log" }) });
  }
  // (imported archives are searched too: their hits open the archive)
  if (q.length >= 2) for (const x of B.chatStore.archives) for (const e of x.entries) {
    const txt = e.kind === "user" ? e.text : e.parts.filter((p) => p.kind === "message").map((p) => (p as { text: string }).text).join("\n");
    if (txt.toLowerCase().includes(ql)) archHits.push({ x, t: e.kind === "user" ? e.time : e.started, text: snip(txt) });
  }
  if (q.length >= 2) for (const x of B.chatStore.archives) for (const m of x.messages) if (m.text.toLowerCase().includes(ql)) archHits.push({ x, t: m.t, text: snip(`${m.from} → ${m.to}: ${m.text}`) });
  for (const m of B.messages) if (q.length >= 2 && m.text.toLowerCase().includes(ql)) { const a = agentByName(m.to) ?? agentByName(m.from); if (a) hits.push({ agent: a, t: m.t, where: `message ${m.from} → ${m.to}`, text: snip(m.text), go: href({ view: "chat", agent: a.name }) }); }
  hits.sort((x, y) => y.t - x.t);
  archHits.sort((x, y) => y.t - x.t);
  const hl = (s: string) => esc(s).replace(new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/&/g, "&amp;").replace(/</g, "&lt;"), "gi"), (m) => `<mark>${m}</mark>`);
  return `<main class="page"><h1>Search</h1><p class="muted">Searched on this computer only: chats are encrypted on the servers, so the page keeps its own index (planned: SQLite full-text, in the browser). ${q.length < 2 ? "Type at least 2 characters." : `${hits.length} result${hits.length === 1 ? "" : "s"} for “${esc(q)}”.`}</p>
    ${hits.slice(0, 200).map((h) => `<a class="hit" href="${h.go}" data-nav><div class="row"><b>${esc(h.agent.name)}</b><span class="muted">${esc(h.where)}</span><span class="spacer"></span>${ta(h.t)}</div><div class="snip">${hl(h.text)}</div></a>`).join("")}
    ${archHits.length ? `<div class="sechead"><h2>In imported archives</h2></div>${archHits.slice(0, 100).map((h) => `<button type="button" class="hit linkish" data-arch-open="${h.x.id}"><div class="row"><b>${esc(h.x.agent)}</b><span class="muted">archive</span><span class="spacer"></span>${ta(h.t)}</div><div class="snip">${hl(h.text)}</div></button>`).join("")}` : ""}</main>`;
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
// (30 days of 70 agents is ~50,000 turns: the page is computed again at most every 2 seconds)
let usageMemo = { key: "", html: "" };
function usageBody() {
  const key = `${route.range}|${route.by}|${route.m}|${Math.floor(Date.now() / 2000)}`;
  if (usageMemo.key !== key) usageMemo = { key, html: usageBodyNow() };
  return usageMemo.html;
}
function usageBodyNow() {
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
  auditShown = 200; auditHtml = "";
  return `<main class="page"><h1>Audit trail</h1><input id="af" placeholder="Filter (agent, host, action…)"><div id="al"></div></main>`;
}
// (E4: the newest 200 entries, and 200 more on asking; the filter searches every entry)
let auditShown = 200, auditHtml = "";
function fillAudit() {
  const q = ((document.getElementById("af") as HTMLInputElement)?.value ?? "").toLowerCase(), el = document.getElementById("al"); if (!el) return;
  const all = B.audit.filter((x) => !q || JSON.stringify(x).toLowerCase().includes(q));
  const html = `<div class="muted small pad">${all.length.toLocaleString()} entr${all.length === 1 ? "y" : "ies"}${q ? " match" : ""}; showing the newest ${Math.min(auditShown, all.length).toLocaleString()}</div><table class="agents"><thead><tr><th>When</th><th>Who</th><th>Action</th><th>On</th><th>Detail</th></tr></thead><tbody>${all.slice(0, auditShown).map((x) => `<tr><td>${ta(x.t)}</td><td>${esc(x.actor)}</td><td>${esc(x.action)}</td><td>${esc(x.target)}</td><td class="muted">${esc(x.detail ?? "")}</td></tr>`).join("")}</tbody></table>${all.length > auditShown ? `<button class="small" data-audit-more>Show ${Math.min(200, all.length - auditShown)} more</button>` : ""}`;
  if (html !== auditHtml) { el.innerHTML = html; auditHtml = html; refreshTimes(el); }
}
// ---- every agent (C9): one table (or cards) with what you'd otherwise open each agent to see, filtered, grouped,
// sorted, and changed several at a time
let allQ = "", allGroup: "none" | "host" | "model" | "subscription" | "status" | "network" = "none", allSort: "recent" | "name" | "output" | "status" = "name", allCards = false;
const allSel = new Set<string>();
let allLast: string | null = null;
function allView() {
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

// ---- chat history storage (E5): keep everything if you like (it's billed per GB), or trim and delete old parts, with
// export before and import after
const storSel = new Set<string>();
let storLast: string | null = null;
function storageView() {
  return `<main class="page wide"><h1>Chat history storage</h1>
    <p class="muted">Every agent's chat, with its tool calls and output and its thinking, is kept encrypted in your storage, billed per GB. Keep all of it if you like: this page loads the recent part of a chat and fetches older parts only when you scroll back or search. Or trim what has no lasting value (tool output and thinking are most of it), and delete old history, after exporting it if you want a copy.</p>
    <div data-region="stor"></div></main>`;
}
type StorRow = { id: string; name: string; status: string; s: ReturnType<FleetBackend["storageOf"]> };
function storRows(): StorRow[] {
  const ids = new Set(B.usage.rows.map((r) => r.agent));
  for (const a of B.agents) ids.add(a.id);
  return [...ids].map((id) => { const a = B.agent(id); return { id, name: a?.name ?? B.usage.rows.find((r) => r.agent === id)?.name ?? id, status: a?.status ?? "archived", s: B.storageOf(id) }; }).sort((x, y) => y.s.total - x.s.total);
}
let storMemo = { key: "", html: "" };
function storageBody() {
  const key = `${Math.floor(Date.now() / 2000)}|${[...storSel].join(",")}|${B.chatStore.archives.length}|${JSON.stringify(B.chatStore.policy)}|${[...B.chatStore.cut.values()].map((c) => c.tools + c.thinking + c.deleted).join(",")}`;
  if (storMemo.key === key) return storMemo.html;
  const rows = storRows(), tot = rows.reduce((t, r) => ({ messages: t.messages + r.s.messages, tools: t.tools + r.s.tools, thinking: t.thinking + r.s.thinking }), { messages: 0, tools: 0, thinking: 0 });
  const all = tot.messages + tot.tools + tot.thinking || 1, P = B.chatStore.policy;
  const seg = (v: number, c: string, l: string) => `<span style="width:${((v / all) * 100).toFixed(2)}%;background:${c}" title="${l}: ${bytes(v)}"></span>`;
  const sel = rows.filter((r) => storSel.has(r.id)), allOn = rows.length > 0 && rows.every((r) => storSel.has(r.id));
  const html = `<section class="card"><div class="row"><b>${bytes(all)}</b><span class="muted">of chat history across ${rows.length} agents</span></div>
      <div class="stack">${seg(tot.tools, "#c9772e", "Tool calls and output")}${seg(tot.thinking, "#5b7fb8", "Thinking")}${seg(tot.messages, "#2f5d50", "Messages")}</div>
      <div class="legend"><span><i style="background:#c9772e"></i>tool calls and output ${bytes(tot.tools)}</span><span><i style="background:#5b7fb8"></i>thinking ${bytes(tot.thinking)}</span><span><i style="background:#2f5d50"></i>messages ${bytes(tot.messages)}</span></div></section>
    <section class="card"><div class="row"><b>Automatic trimming</b><span class="st ${P.on ? "idle" : ""}">${P.on ? "on" : "off: everything is kept"}</span><span class="spacer"></span><button class="small" data-stor="policy">${P.on ? "Change…" : "Turn on…"}</button></div>
      <div class="muted small">${P.on ? `Turns older than ${P.days} days lose their ${[P.tools && "tool output", P.thinking && "thinking"].filter(Boolean).join(" and ")}; messages are kept.` : "Off by default: nothing is removed unless you choose to."}</div></section>
    <div class="row controls"><b>${sel.length ? `${sel.length} selected` : "Select agents, or act on all"}</b><span class="spacer"></span>
      <button class="small" data-stor="export">Export${sel.length ? "" : " all"}…</button><button class="small" data-stor="trim">Trim${sel.length ? "" : " all"}…</button><button class="small" data-stor="delete">Delete old history…</button><button class="small" data-stor="import">Import…</button></div>
    <table class="agents fixed stor"><colgroup><col style="width:34px"><col style="width:22%"><col><col><col><col><col><col></colgroup>
      <thead><tr><th class="ck"><input type="checkbox" data-storsel="*" ${allOn ? "checked" : ""}></th><th>Agent</th><th class="num">Turns kept</th><th>Oldest</th><th class="num">Messages</th><th class="num">Tool output</th><th class="num">Thinking</th><th class="num">Total</th></tr></thead>
      <tbody>${rows.map((r) => `<tr class="${storSel.has(r.id) ? "sel" : ""}"><td class="ck"><input type="checkbox" data-storsel="${esc(r.id)}" ${storSel.has(r.id) ? "checked" : ""}></td><td><span class="dot ${r.status}"></span> ${esc(r.name)}${r.status === "archived" ? ` <span class="muted">(archived)</span>` : ""}</td>
        <td class="num">${r.s.turns.toLocaleString()}</td><td>${r.s.oldest ? ta(r.s.oldest) : `<span class="muted">none</span>`}</td><td class="num">${bytes(r.s.messages)}</td><td class="num">${bytes(r.s.tools)}</td><td class="num">${bytes(r.s.thinking)}</td><td class="num"><b>${bytes(r.s.total)}</b></td></tr>`).join("")}</tbody></table>
    <div class="sechead"><h2>Imported archives</h2></div>
    ${B.chatStore.archives.map((x) => `<div class="card row"><b>${esc(x.agent)}</b><span class="muted">exported ${esc(x.exported.slice(0, 10))} · ${x.entries.length} entries · ${bytes(x.bytes)} · imported ${ta(x.imported)}</span><span class="spacer"></span><button class="small" data-arch-open="${x.id}">Open</button><button class="small quiet" data-arch-del="${x.id}">Remove…</button></div>`).join("") || `<div class="muted pad">None. Import an export to read and search it here again; it stays read-only.</div>`}`;
  storMemo = { key, html };
  return html;
}
function storTargets() { const sel = [...storSel]; return sel.length ? sel : storRows().map((r) => r.id); }
const nameFor = (id: string) => B.agent(id)?.name ?? B.usage.rows.find((r) => r.agent === id)?.name ?? id;
function storExport(ids = storTargets()) {
  for (const id of ids) { const blob = new Blob([JSON.stringify(B.exportChat(id), null, 1)], { type: "application/json" }), u = URL.createObjectURL(blob);
    Object.assign(document.createElement("a"), { href: u, download: `chat-${nameFor(id)}-${new Date(B.now).toISOString().slice(0, 10)}.json` }).click(); setTimeout(() => URL.revokeObjectURL(u), 1000); }
  toast(`Exported ${ids.length} chat${ids.length === 1 ? "" : "s"}`);
}
function trimDialog(mode: "trim" | "delete") {
  const ids = storTargets(), del = mode === "delete";
  dialog(del ? "Delete old chat history" : "Trim chat history", `<form id="tr"><p class="muted">${ids.length === storRows().length ? "Every agent" : `${ids.length} selected agent${ids.length === 1 ? "" : "s"}`}. ${del ? "Turns older than this are deleted for good: messages, tool output and thinking. Usage counts are kept." : "Turns older than this keep their messages and lose what you choose."}</p>
    <label>Older than <span class="row"><input name="d" type="number" min="0" value="${del ? 21 : 14}" style="width:90px"> days</span></label>
    ${del ? "" : `<label class="inline"><input type="checkbox" name="tools" checked> tool calls' output</label><label class="inline"><input type="checkbox" name="thinking" checked> thinking</label>`}
    <p id="tr-prev"></p><div class="row"><button class="danger" id="tr-go">${del ? "Delete" : "Trim"}</button><button type="button" id="tr-exp">Export them first</button><button type="button" id="tr-no">Cancel</button></div></form>`, (box, close) => {
    const f = $("#tr", box) as HTMLFormElement, val = () => { const d = Math.max(0, Number((f.elements.namedItem("d") as HTMLInputElement).value) || 0); return { before: B.now - d * 86_400_000, what: del ? { tools: true, thinking: true, all: true } : { tools: (f.elements.namedItem("tools") as HTMLInputElement).checked, thinking: (f.elements.namedItem("thinking") as HTMLInputElement).checked } }; };
    const show = () => { const v = val(), n = B.trimSavings(ids, v.before, v.what); $("#tr-prev", box).innerHTML = `Frees <b>${bytes(n)}</b>.`; ($("#tr-go", box) as HTMLButtonElement).disabled = !n; };
    f.addEventListener("input", show); show();
    $("#tr-exp", box).onclick = () => storExport(ids);
    $("#tr-no", box).onclick = close;
    f.onsubmit = (e) => {
      e.preventDefault(); const v = val(), n = B.trimSavings(ids, v.before, v.what); close();
      const go = () => { B.trimChat(ids, v.before, v.what); toast(`${del ? "Deleted" : "Trimmed"}: ${bytes(n)} freed`); };
      if (del) confirmDialog("Delete this history for good?", `<p>${bytes(n)} of chat history from ${ids.length} agent${ids.length === 1 ? "" : "s"}, older than ${new Date(v.before).toLocaleDateString()}. It can't be recovered unless you exported it.</p>`, "Delete", go, { typeToConfirm: "delete" }); else go();
    };
  });
}
function policyDialog() {
  const P = B.chatStore.policy;
  dialog("Automatic trimming", `<form id="po"><label class="inline"><input type="checkbox" name="on" ${P.on ? "checked" : ""}> Trim automatically</label>
    <label>Turns older than <span class="row"><input name="days" type="number" min="1" value="${P.days}" style="width:90px"> days lose their</span></label>
    <label class="inline"><input type="checkbox" name="tools" ${P.tools ? "checked" : ""}> tool output</label><label class="inline"><input type="checkbox" name="thinking" ${P.thinking ? "checked" : ""}> thinking</label>
    <p class="muted small">Messages are always kept. Export first if you may want the rest.</p><div class="row"><button class="primary">Save</button><button type="button" id="po-no">Cancel</button></div></form>`, (box, close) => {
    const f = $("#po", box) as HTMLFormElement, c = (n: string) => (f.elements.namedItem(n) as HTMLInputElement).checked;
    $("#po-no", box).onclick = close;
    f.onsubmit = (e) => { e.preventDefault(); B.setChatPolicy({ on: c("on"), tools: c("tools"), thinking: c("thinking"), days: Math.max(1, Number((f.elements.namedItem("days") as HTMLInputElement).value) || 90) }); close(); };
  });
}
function chatImportDialog() {
  dialog("Import chat history", `<form id="ci"><label>Exported chat files (JSON) <input type="file" name="f" accept=".json,application/json" multiple></label><p class="muted small">They become read-only archives here: open them, and search them from the search box. Nothing is sent to any agent.</p><div id="ci-res" class="muted"></div><div class="row"><button type="button" id="ci-no">Close</button></div></form>`, (box, close) => {
    $("#ci-no", box).onclick = close;
    (($("#ci", box) as HTMLFormElement).elements.namedItem("f") as HTMLInputElement).onchange = async (e) => {
      const out: string[] = [];
      for (const file of Array.from((e.target as HTMLInputElement).files ?? [])) { let err: string | null; try { err = B.importChat(JSON.parse(await file.text()), file.size); } catch { err = "not JSON"; } out.push(`${esc(file.name)}: ${err ? esc(err) : "imported"}`); }
      $("#ci-res", box).innerHTML = out.join("<br>");
    };
  });
}
function archiveDialog(id: string) {
  const x = B.chatStore.archives.find((y) => y.id === id); if (!x) return;
  const text = (e: (typeof x.entries)[number]) => e.kind === "user" ? `<div class="bubble">${md(e.text)}</div>` : `<div class="arc-turn"><div class="muted small">${new Date(e.started).toLocaleString()}</div>${e.parts.filter((p) => p.kind === "message").map((p) => md((p as { text: string }).text)).join("")}${Object.values(e.tools).map((t) => `<div class="small"><code>${esc(t.name ?? t.tool)}</code> ${esc(t.summary ?? "")}</div>`).join("")}</div>`;
  dialog(`${esc(x.agent)} (archive)`, `<div class="arc">${x.entries.slice(-300).map(text).join("") || `<div class="muted">No entries.</div>`}${x.messages.map((m) => `<div class="small"><b>${esc(m.from)} → ${esc(m.to)}</b> ${esc(m.text)}</div>`).join("")}</div>`, () => {});
}

// ---- artifacts: a list (an agent's, or every agent's) and the viewer, opened from a turn's card or a row
let artQ = "", artViewer: { refresh(): void } | null = null;
function artList(rows: import("./artifacts").ArtRef[], withAgent: boolean) {
  return `<div class="artlist">${rows.map((r) => `<div class="art-row" data-artopen="${esc(r.agent)}:${esc(r.a.id)}"><span class="ai">${artifactIcon(r.a)}</span><div class="grow"><b>${esc(r.a.title)}</b><div class="muted small">${artifactLabel(r.a)}${r.a.path ? ` · <code>${esc(r.a.path)}</code>` : ""}${withAgent ? ` · ${esc(r.agentName)}` : ""}${r.versions.length > 1 ? ` · ${r.versions.length} versions` : ""}</div></div><span class="muted small">${r.updated ? ta(r.updated) : ""}</span></div>`).join("") || `<div class="muted pad">No artifacts yet: agents make them as they work (a plan, a report, changes).</div>`}</div>`;
}
function artifactsView() {
  return `<main class="page wide"><h1>Artifacts</h1><p class="muted">Documents, code and changes your agents made in their turns, newest change first. Open one to read it, see its versions and what changed, copy or download it.</p>
    <div class="row controls"><input id="artq" type="search" placeholder="Filter: title, agent, path, kind" value="${esc(artQ)}" autocomplete="off"></div><div data-region="arts"></div></main>`;
}
function openArtifact(agent: string, id: string) {
  artViewer = openArtifactViewer({ agent, list: () => B.artifactsOf(agent), open: id, md: richMd, timeago: ta, onClose: () => { artViewer = null; } });
}
// (selected Markdown: Reply and Quote go to the composer of the agent it came from, opening its chat if needed)
initSelectionTools({
  agentOf: (zone) => (zone.closest("dialog.artv") as HTMLElement | null)?.dataset.agent ?? cur()?.id,
  quote: (agent, text, reply) => {
    const id = agent ?? cur()?.id; if (!id) return;
    const a = B.agent(id); if (!a) return;
    const send = () => window.dispatchEvent(new CustomEvent("pilot:quote", { detail: { agent: id, text, reply } }));
    document.querySelector<HTMLDialogElement>("dialog.artv")?.close();
    if (mounted?.id === id && route.tab === "chat") send();
    else { go({ view: route.view === "hosts" ? "hosts" : "chat", agent: a.name, tab: "chat" }); requestAnimationFrame(send); }
  },
});
window.addEventListener("pilot:open-artifact", (e) => { const d = (e as CustomEvent).detail ?? {}; if (d.agent && d.id) openArtifact(d.agent, d.id); });
void artifactBody;

// ---- memory (C1-C5): searchable, sorted by use, cleaned up by age or by an agent, imported and exported, with its limits
let memQ = "", memSort: "name" | "used" | "unused" | "size" = "name";
const memClosed = new Set<string>(), memAll = new Set<string>(), memOpen = new Set<string>();
const bytes = (n: number) => (n >= 2 ** 30 ? `${(n / 2 ** 30).toFixed(n >= 10 * 2 ** 30 ? 0 : 1)} GB` : n >= 2 ** 20 ? `${(n / 2 ** 20).toFixed(1)} MB` : kb(n));
function memoryView() {
  return `<main class="page wide"><h1>Agent memory</h1>
    <p class="muted">Agents keep short notes across sessions. Global notes are seen by every agent; a namespace's notes on the hosts you attach it to; each agent also has its own. Each turn an agent sees an index of note names and descriptions, and reads a note in full only when it needs it.</p>
    <div class="row controls"><span data-region="memstate"></span><span class="spacer"></span>
      <button class="small" data-mem="consolidate" title="An agent that can read the notes merges duplicates and prunes stale ones">Ask an agent to tidy up…</button>
      <button class="small" data-mem="cleanup">Delete unused notes…</button>
      <button class="small" data-mem="import">Import…</button><button class="small" data-mem="export">Export</button></div>
    <div data-region="memlimits"></div>
    <div class="row controls"><input id="memq" type="search" placeholder="Search names, descriptions and text" value="${esc(memQ)}" autocomplete="off">
      <label class="muted check">sort <select id="memsort">${Object.entries({ name: "by name", used: "most recently used", unused: "least recently used", size: "largest" }).map(([k, v]) => `<option value="${k}" ${memSort === k ? "selected" : ""}>${v}</option>`).join("")}</select></label></div>
    <div data-region="memlist"></div></main>`;
}
function memState() {
  const m = B.memory, total = m.notes.reduce((x, n) => x + n.size, 0);
  return `<span class="st ${m.on ? "idle" : ""}">${m.on ? "On" : "Off"}</span> <button class="small" data-mem="toggle">${m.on ? "Turn off" : "Turn on"}</button> <span class="muted">${m.notes.length.toLocaleString()} notes · ${bytes(total)}</span>`;
}
function memLimits() {
  const m = B.memory, L = m.limits, total = m.notes.reduce((x, n) => x + n.size, 0);
  const meter = (used: number, cap: number) => `<div class="bar ${used / cap > 0.9 ? "full" : ""}"><span style="width:${Math.min(100, (used / cap) * 100).toFixed(1)}%"></span></div>`;
  const perAgent = new Map<string, number>(); for (const n of m.notes) if (n.namespace === "agent") { const a = n.name.split("/")[1]; perAgent.set(a, (perAgent.get(a) ?? 0) + 1); }
  const biggest = [...perAgent.entries()].sort((a, b) => b[1] - a[1])[0];
  const rows = m.namespaces.filter((ns) => ns.name !== "agent").map((ns) => { const c = m.notes.filter((n) => n.namespace === ns.name).length; return `<tr><td>${esc(ns.name)} <span class="muted">(${esc(ns.attached.join(", "))})</span></td><td class="num">${c.toLocaleString()} of ${L.perNamespaceNotes.toLocaleString()}</td><td>${meter(c, L.perNamespaceNotes)}</td></tr>`; }).join("");
  return `<section class="card"><div class="row"><b>Limits</b><span class="muted">set for this account; storage is part of the membership, billed per GB</span><span class="spacer"></span><button class="small" data-mem="limits">Change…</button></div>
    <table class="sum"><tbody>
      <tr><td>All notes</td><td class="num">${bytes(total)} of ${bytes(L.totalBytes)}</td><td>${meter(total, L.totalBytes)}</td></tr>
      ${rows}
      <tr><td>Each agent's own notes <span class="muted">(most: ${biggest ? `${esc(biggest[0])}, ${biggest[1]}` : "none"})</span></td><td class="num">up to ${L.perAgentNotes.toLocaleString()}</td><td>${meter(biggest?.[1] ?? 0, L.perAgentNotes)}</td></tr>
      <tr><td>One note</td><td class="num">up to ${bytes(L.noteBytes)}</td><td></td></tr>
      <tr><td>Index in each turn</td><td class="num">${L.titlesPerTurn} names and descriptions</td><td class="muted small">about ${(L.titlesPerTurn * 40).toLocaleString()} tokens a turn, however many notes there are</td></tr>
    </tbody></table></section>`;
}
function noteRow(n: import("./fleet-adapter").MemoryNote, q = "") {
  const hl = (x: string) => (q ? esc(x).replace(new RegExp(esc(q).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), (k) => `<mark>${k}</mark>`) : esc(x));
  const open = memOpen.has(n.name), hit = q && !n.name.toLowerCase().includes(q) && !n.description.toLowerCase().includes(q) ? n.body : "";
  const snip = hit ? (() => { const i = hit.toLowerCase().indexOf(q); return (i > 40 ? "…" : "") + hit.slice(Math.max(0, i - 40), i + q.length + 80) + "…"; })() : "";
  return `<div class="note"><div class="row"><div class="grow"><button type="button" class="linkish" data-note-open="${esc(n.name)}"><b>${hl(n.name)}</b></button><div class="muted">${hl(n.description)}</div>${snip ? `<div class="snip small">${hl(snip)}</div>` : ""}</div>
      <div class="muted small meta" title="Made ${new Date(n.created).toLocaleString()}">used ${ta(n.accessed)} by ${esc(n.accessedBy)} · ${n.reads} reads<br>changed ${ta(n.updated)} by ${esc(n.by)} · ${kb(n.size)}</div>
      <button class="small quiet" data-note-del="${esc(n.name)}" title="Delete this note">Delete…</button></div>
    ${open ? `<pre class="notebody">${hl(n.body)}</pre>` : ""}</div>`;
}
function memList() {
  const m = B.memory, q = memQ.trim().toLowerCase();
  const sort = (xs: typeof m.notes) => xs.slice().sort((a, b) => memSort === "used" ? b.accessed - a.accessed : memSort === "unused" ? a.accessed - b.accessed : memSort === "size" ? b.size - a.size : a.name.localeCompare(b.name));
  if (q) {
    const hits = sort(m.notes.filter((n) => `${n.name}\n${n.description}\n${n.body}`.toLowerCase().includes(q)));
    return `<div class="muted pad">${hits.length} note${hits.length === 1 ? "" : "s"} match “${esc(memQ)}”</div>${hits.slice(0, 200).map((n) => noteRow(n, q)).join("")}`;
  }
  return m.namespaces.map((ns) => {
    const xs = sort(m.notes.filter((n) => n.namespace === ns.name)), all = memAll.has(ns.name), shown = all ? xs : xs.slice(0, 40);
    return `<details class="ns" data-ns="${esc(ns.name)}" ${memClosed.has(ns.name) ? "" : "open"}><summary><b>${esc(ns.name)}</b> <span class="muted">${xs.length} note${xs.length === 1 ? "" : "s"} · ${esc(ns.attached.join(", "))}</span></summary>
      ${shown.map((n) => noteRow(n)).join("") || `<div class="muted pad">No notes.</div>`}${xs.length > shown.length ? `<button class="small" data-mem-all="${esc(ns.name)}">Show all ${xs.length}</button>` : ""}</details>`;
  }).join("");
}
function memExport(notes = B.memory.notes, file = "agent-memory.json") {
  const blob = new Blob([JSON.stringify(notes, null, 2)], { type: "application/json" }); const u = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: u, download: file }); a.click(); URL.revokeObjectURL(u);
}
function noteDeleteDialog(name: string) {
  const n = B.memory.notes.find((x) => x.name === name); if (!n) return;
  dialog("Delete this note?", `<p><b>${esc(n.name)}</b><br><span class="muted">${esc(n.description)}</span></p>
    <p class="muted">Last used ${ta(n.accessed)} by ${esc(n.accessedBy)} (${n.reads} reads). Deleting it can't be undone; agents that relied on it lose it.</p>
    <div class="row"><button class="danger" id="nd-yes">Delete</button><button id="nd-exp">Export it first</button><button id="nd-no">Cancel</button></div>`, (box, close) => {
    $("#nd-yes", box).onclick = () => { B.deleteNote(name); close(); toast(`Deleted ${name}`); };
    $("#nd-exp", box).onclick = () => memExport([n], `${name.replace(/\//g, "_")}.json`);
    $("#nd-no", box).onclick = close;
  });
}
function cleanupDialog() {
  dialog("Delete unused notes", `<form id="cu"><label>Notes not used in the last <span class="row"><input name="w" type="number" min="1" value="8" style="width:80px"> weeks</span></label>
    <label>In <select name="ns"><option value="">every namespace</option>${B.memory.namespaces.map((ns) => `<option>${esc(ns.name)}</option>`).join("")}</select></label>
    <div id="cu-prev"></div><div class="row"><button class="danger" id="cu-go">Delete</button><button type="button" id="cu-exp">Export them first</button><button type="button" id="cu-no">Cancel</button></div></form>`, (box, close) => {
    const f = $("#cu", box) as HTMLFormElement;
    const pick = () => { const w = Math.max(1, Number((f.elements.namedItem("w") as HTMLInputElement).value) || 1), ns = (f.elements.namedItem("ns") as HTMLSelectElement).value; return B.memory.notes.filter((n) => n.accessed < B.now - w * 7 * 86_400_000 && (!ns || n.namespace === ns)).sort((a, b) => a.accessed - b.accessed); };
    const show = () => { const xs = pick(); $("#cu-prev", box).innerHTML = `<p class="muted">${xs.length} note${xs.length === 1 ? "" : "s"}, ${kb(xs.reduce((x, n) => x + n.size, 0))}:</p><div class="cu-list">${xs.slice(0, 50).map((n) => `<div class="small"><b>${esc(n.name)}</b> <span class="muted">used ${ta(n.accessed)}</span></div>`).join("")}${xs.length > 50 ? `<div class="muted small">and ${xs.length - 50} more</div>` : ""}</div>`; ($("#cu-go", box) as HTMLButtonElement).disabled = !xs.length; $("#cu-go", box).textContent = `Delete ${xs.length} note${xs.length === 1 ? "" : "s"}`; };
    f.addEventListener("input", show); show();
    $("#cu-exp", box).onclick = () => memExport(pick(), "unused-notes.json");
    $("#cu-no", box).onclick = close;
    f.onsubmit = (e) => { e.preventDefault(); const xs = pick(); if (!xs.length) return; B.deleteNotes(xs.map((n) => n.name)); close(); toast(`Deleted ${xs.length} unused notes`); };
  });
}
function consolidateDialog() {
  const nss = B.memory.namespaces.filter((ns) => ns.name !== "agent");
  dialog("Ask an agent to tidy up", `<form id="co"><p class="muted">An agent that can read the notes is better placed than a person to tell what's still worth keeping: it merges notes on one topic, updates stale ones and deletes wrong ones, then says what it changed.</p>
    <label>Notes in <select name="ns">${nss.map((ns) => `<option>${esc(ns.name)}</option>`).join("")}</select></label>
    <label>Agent <select name="a"></select></label><div class="row"><button class="primary">Ask</button><button type="button" id="co-no">Cancel</button></div></form>`, (box, close) => {
    const f = $("#co", box) as HTMLFormElement, ns = f.elements.namedItem("ns") as HTMLSelectElement, ag = f.elements.namedItem("a") as HTMLSelectElement;
    const fill = () => { const can = B.agents.filter((a) => a.status !== "archived" && B.notesFor(a.id).some((n) => n.namespace === ns.value)); ag.innerHTML = can.map((a) => `<option value="${a.id}">${esc(a.name)}</option>`).join("") || `<option value="">no agent can read these</option>`; };
    ns.onchange = fill; fill();
    $("#co-no", box).onclick = close;
    f.onsubmit = (e) => { e.preventDefault(); if (!ag.value) return; B.askToConsolidate(ag.value, ns.value); close(); const a = B.agent(ag.value); toast(`Asked ${a?.name}: its reply will be in its chat`); };
  });
}
function importDialog() {
  dialog("Import notes", `<form id="im"><label>A file exported from here (JSON) <input type="file" name="f" accept=".json,application/json"></label><div id="im-prev" class="muted"></div>
    <fieldset><legend>A note with the same name</legend>${(["skip", "replace", "copy"] as const).map((k, i) => `<label class="inline"><input type="radio" name="clash" value="${k}" ${i ? "" : "checked"}> ${k === "skip" ? "keep the one here" : k === "replace" ? "replace it" : "keep both (the import gets a new name)"}</label>`).join("")}</fieldset>
    <div class="row"><button class="primary" id="im-go" disabled>Import</button><button type="button" id="im-no">Cancel</button></div></form>`, (box, close) => {
    const f = $("#im", box) as HTMLFormElement; let notes: Partial<import("./fleet-adapter").MemoryNote>[] = [];
    (f.elements.namedItem("f") as HTMLInputElement).onchange = async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0]; if (!file) return;
      try { const x = JSON.parse(await file.text()); notes = Array.isArray(x) ? x : []; } catch { notes = []; }
      const clash = notes.filter((n) => B.memory.notes.some((y) => y.name === n?.name)).length;
      $("#im-prev", box).textContent = notes.length ? `${notes.length} notes: ${notes.length - clash} new, ${clash} with a name already here.` : "That file has no notes in it.";
      ($("#im-go", box) as HTMLButtonElement).disabled = !notes.length;
    };
    $("#im-no", box).onclick = close;
    f.onsubmit = (e) => { e.preventDefault(); const r = B.importNotes(notes, (f.querySelector("input[name=clash]:checked") as HTMLInputElement).value as "skip"); close(); toast(`Imported: ${r.added} added, ${r.replaced} replaced, ${r.skipped} skipped`); };
  });
}
function limitsDialog() {
  const L = B.memory.limits;
  dialog("Memory limits", `<form id="ml"><p class="muted">Storage is billed per GB, so these can be large. What costs an agent context is the index it sees each turn, not how many notes there are.</p>
    <label>All notes, GB <input name="totalBytes" type="number" min="1" value="${L.totalBytes / 2 ** 30}"></label>
    <label>Notes per namespace <input name="perNamespaceNotes" type="number" min="1" value="${L.perNamespaceNotes}"></label>
    <label>Notes per agent (its own) <input name="perAgentNotes" type="number" min="1" value="${L.perAgentNotes}"></label>
    <label>One note, KB <input name="noteBytes" type="number" min="1" value="${L.noteBytes / 1024}"></label>
    <label>Index each turn, note names <input name="titlesPerTurn" type="number" min="0" value="${L.titlesPerTurn}"></label>
    <div class="row"><button class="primary">Save</button><button type="button" id="ml-no">Cancel</button></div></form>`, (box, close) => {
    const f = $("#ml", box) as HTMLFormElement, v = (n: string) => Math.max(0, Number((f.elements.namedItem(n) as HTMLInputElement).value) || 0);
    $("#ml-no", box).onclick = close;
    f.onsubmit = (e) => { e.preventDefault(); B.setMemoryLimits({ totalBytes: v("totalBytes") * 2 ** 30, perNamespaceNotes: v("perNamespaceNotes"), perAgentNotes: v("perAgentNotes"), noteBytes: v("noteBytes") * 1024, titlesPerTurn: v("titlesPerTurn") }); close(); };
  });
}

// ---- networks (C7, C8): a picture of each network, its edges weighted by the messages they carried; a pause per network
let netRange: "15m" | "1h" | "24h" | "7d" | "all" = "24h";
const NET_RANGE = { "15m": ["15 minutes", 15 * 60_000], "1h": ["1 hour", 3_600_000], "24h": ["24 hours", 86_400_000], "7d": ["7 days", 7 * 86_400_000], all: ["all time", Infinity] } as const;
function networksView() {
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
    mounted = { id: a.id, host, pane: mountChat(host, a.id, B as unknown as Mock, { actions: false }), top: 0, bottom: true };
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
  document.title = `${a ? a.name + " · " : ""}${{ hosts: "Hosts", chat: "Chat", search: "Search", artifacts: "Artifacts", all: "All agents", usage: "Usage", storage: "Storage", audit: "Audit", memory: "Memory", networks: "Networks", policy: "Policy" }[route.view]} · Sagebrush Agents`;
  const body = route.view === "hosts" ? hostsView() : route.view === "chat" ? chatView() : route.view === "search" ? searchView() : route.view === "all" ? allView() : route.view === "usage" ? usageView() : route.view === "storage" ? storageView() : route.view === "artifacts" ? artifactsView() : route.view === "audit" ? auditView() : route.view === "memory" ? memoryView() : route.view === "networks" ? networksView() : policyView();
  $("#app").innerHTML = top() + body + `<div id="toast" class="toast" hidden></div>`;
  cache.clear();
  drawnKey = key;
  placeChat();
  if (route.view === "audit") fillAudit();
  refresh();
  refreshTimes();
  if (route.view === "hosts" && location.hash === "#needs") requestAnimationFrame(() => document.getElementById("needs")?.scrollIntoView({ block: "start" }));
  if (route.view === "usage" && location.hash === "#subs") requestAnimationFrame(() => document.getElementById("subs")?.scrollIntoView());
  if (route.tab === "log" && route.t) requestAnimationFrame(() => document.querySelector(".logl.hit")?.scrollIntoView({ block: "center" }));
}
// (a tick: regions only; the memory, networks and search pages and the audit redraw when not being typed into)
let pending = false;
B.on(() => {
  artViewer?.refresh();
  if (pending) return; pending = true;
  requestAnimationFrame(() => {
    pending = false;
    refresh();
    if (route.view === "audit" && document.activeElement?.id !== "af") fillAudit();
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
/** E1: every remove, stop and archive asks first, saying what is lost; the button says the action */
function confirmDialog(title: string, body: string, ok: string, onOk: () => void, opts: { typeToConfirm?: string } = {}) {
  dialog(title, `<div class="confirm">${body}${opts.typeToConfirm ? `<div class="cf-type"><label for="cf-type">Type <b>${esc(opts.typeToConfirm)}</b> to confirm</label><input id="cf-type" autocomplete="off" spellcheck="false"></div>` : ""}
    <div class="row"><button class="danger" id="cf-ok" ${opts.typeToConfirm ? "disabled" : ""}>${esc(ok)}</button><button id="cf-no">Cancel</button></div></div>`, (box, close) => {
    const okBtn = $("#cf-ok", box) as HTMLButtonElement;
    if (opts.typeToConfirm) ($("#cf-type", box) as HTMLInputElement).oninput = (e) => { okBtn.disabled = (e.target as HTMLInputElement).value.trim() !== opts.typeToConfirm; };
    okBtn.onclick = () => { close(); onOk(); };
    $("#cf-no", box).onclick = close;
    (opts.typeToConfirm ? $("#cf-type", box) : $("#cf-no", box)).focus();
  });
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

// ---- events (delegated: they survive every redraw)
// (E2: in a list of checkboxes (a dialog's fieldset), shift-click sets the whole range to the clicked box's state)
let lastBox: HTMLInputElement | null = null;
document.addEventListener("click", (ev) => {
  const b = (ev.target as HTMLElement).closest?.("fieldset input[type=checkbox]") as HTMLInputElement | null; if (!b) return;
  const fs = b.closest("fieldset")!;
  if (ev.shiftKey && lastBox && lastBox !== b && lastBox.closest("fieldset") === fs) {
    const boxes = Array.from(fs.querySelectorAll<HTMLInputElement>("input[type=checkbox]")), i = boxes.indexOf(lastBox), j = boxes.indexOf(b);
    for (const x of boxes.slice(Math.min(i, j), Math.max(i, j) + 1)) x.checked = b.checked;
  }
  lastBox = b;
}, true);
document.addEventListener("click", (ev) => {
  const t = ev.target as HTMLElement;
  if (t.closest(".chat-host")) return;
  const nav = t.closest("a[data-nav]") as HTMLAnchorElement | null;
  if (nav && !ev.metaKey && !ev.ctrlKey) { ev.preventDefault(); history.pushState(null, "", nav.getAttribute("href")!); route = parse(); return draw(); }
  const sel = t.closest<HTMLInputElement>("input[data-allsel]");
  if (sel) {
    // (E2: shift-click selects the range from the last box clicked)
    const order = allRows().map((r) => r.a.id), at = order.indexOf(sel.dataset.allsel!), from = allLast ? order.indexOf(allLast) : -1;
    const ids = sel.dataset.allsel === "*" ? order : ev.shiftKey && at >= 0 && from >= 0 ? order.slice(Math.min(at, from), Math.max(at, from) + 1) : [sel.dataset.allsel!];
    if (sel.dataset.allsel !== "*") allLast = sel.dataset.allsel!;
    for (const id of ids) if (sel.checked) allSel.add(id); else allSel.delete(id);
    setRegion("alllist", allList()); setRegion("allbulk", allBulk()); return;
  }
  const pin = t.closest<HTMLElement>("[data-pin]");
  if (pin) { B.configure([pin.dataset.pin!], { pinned: !B.config(pin.dataset.pin!).pinned }); return; }
  const av = t.closest<HTMLElement>("[data-allview]");
  if (av) { allCards = av.dataset.allview === "cards"; document.querySelectorAll<HTMLElement>("[data-allview]").forEach((b) => b.classList.toggle("on", b === av)); setRegion("alllist", allList()); return; }
  const bk = t.closest<HTMLElement>("[data-bulk]");
  if (bk) {
    const ids = [...allSel].filter((id) => B.agent(id)), op = bk.dataset.bulk;
    if (op === "clear") allSel.clear();
    else if (op === "pin" || op === "unpin") B.configure(ids, { pinned: op === "pin" });
    else if (op === "stop") return confirmDialog(`Stop ${ids.length} agents?`, `<p>Their running turns are interrupted and they take no new ones. You can restart them; nothing is deleted.</p>`, `Stop ${ids.length}`, () => { for (const id of ids) B.stop(id); setRegion("alllist", allList()); });
    else if (op === "restart") for (const id of ids) B.restart(id);
    setRegion("alllist", allList()); setRegion("allbulk", allBulk()); return;
  }
  const sh = t.closest<HTMLElement>("[data-side-host]");
  if (sh) { const id = sh.dataset.sideHost!; if (sideShut.has(id)) sideShut.delete(id); else sideShut.add(id); setRegion("side", sidebar()); return; }
  const rowGo = t.closest("[data-go]") as HTMLElement | null;
  if (t.closest("[data-audit-more]")) { auditShown += 200; fillAudit(); return; }
  const ss = t.closest<HTMLInputElement>("input[data-storsel]");
  if (ss) {
    const order = storRows().map((r) => r.id), at = order.indexOf(ss.dataset.storsel!), from = storLast ? order.indexOf(storLast) : -1;
    const ids = ss.dataset.storsel === "*" ? order : ev.shiftKey && at >= 0 && from >= 0 ? order.slice(Math.min(at, from), Math.max(at, from) + 1) : [ss.dataset.storsel!];
    if (ss.dataset.storsel !== "*") storLast = ss.dataset.storsel!;
    for (const id of ids) if (ss.checked) storSel.add(id); else storSel.delete(id);
    setRegion("stor", storageBody()); return;
  }
  const sb = t.closest<HTMLElement>("[data-stor],[data-arch-open],[data-arch-del]");
  if (sb && !sb.closest("dialog")) {
    const op = sb.dataset.stor;
    if (op === "export") storExport(); else if (op === "trim") trimDialog("trim"); else if (op === "delete") trimDialog("delete"); else if (op === "import") chatImportDialog(); else if (op === "policy") policyDialog();
    else if (sb.dataset.archOpen) archiveDialog(sb.dataset.archOpen);
    else if (sb.dataset.archDel) { const x = B.chatStore.archives.find((y) => y.id === sb.dataset.archDel); if (x) confirmDialog("Remove this archive?", `<p>The imported copy of ${esc(x.agent)}'s chat leaves this page. Your exported file isn't touched.</p>`, "Remove", () => B.removeArchive(x.id)); }
    return;
  }
  const ao = t.closest<HTMLElement>("[data-artopen]");
  if (ao) { const [agent, ...rest] = ao.dataset.artopen!.split(":"); openArtifact(agent, rest.join(":")); return; }
  const la = t.closest<HTMLElement>("[data-logall]");
  if (la) { logAll = la.dataset.logall!; const el = document.querySelector<HTMLElement>(".tabbody"), h0 = el?.scrollHeight ?? 0; refresh(); if (el) el.scrollTop += el.scrollHeight - h0; return; }
  if (rowGo && !t.closest("button,input,select,label")) { ev.preventDefault(); history.pushState(null, "", rowGo.dataset.go!); route = parse(); return draw(); }
  const el = t.closest("[data-act],[data-answer],[data-login],[data-scen],[data-rec],[data-copy],[data-sensor-add],[data-sensor-del],[data-mem],[data-mem-all],[data-note-del],[data-note-open],[data-net-del],[data-net-pause],[data-netrange],#pair,#new,#scen,#net-new") as HTMLElement | null;
  if (!el) { if (!t.closest(".menu")) { const m = document.getElementById("scenmenu"); if (m) m.hidden = true; } return; }
  const d = el.dataset;
  if (d.copy !== undefined) { void navigator.clipboard?.writeText(d.copy).then(() => { el.textContent = "Copied"; setTimeout(() => (el.textContent = "Copy"), 1200); }, () => toast("Copy failed: select and copy instead")); return; }
  if (el.closest("dialog")) return;
  ev.preventDefault();
  if (d.act) {
    const [op, id] = d.act.split(":"), a = B.agent(id), n = esc(a?.name ?? "the agent");
    if (op === "restart") B.restart(id);
    else if (op === "stop") confirmDialog(`Stop ${a?.name}?`, `<p>${n}'s running turn is interrupted and it takes no new ones until you write to it or restart it. Nothing is deleted.</p>`, "Stop", () => B.stop(id));
    else confirmDialog(`Archive ${a?.name}?`, `<p>${n} is stopped for good and its chat becomes read-only. Its history and usage stay; it's hidden unless you show archived agents.</p>`, "Archive", () => B.archive(id));
  }
  else if (d.answer) { const [id, att, ok] = d.answer.split(":"); B.answer(id, att, ok === "1"); }
  else if (d.login) { B.renewLogin(d.login); toast("Signed in again: the subscription's agents go on."); }
  else if (d.scen) {
    $("#scenmenu").hidden = true;
    if (d.scen === "reset") return location.assign(href({ view: "hosts" }));
    B.scenario(d.scen);
    if (d.scen === "team") setTimeout(() => { const tm = B.teams[0]; if (tm) go({ view: "hosts", agent: B.agent(tm.coordinator)?.name }); }, 300);
  }
  else if (d.rec) { const [id, action] = d.rec.split(":"); B.resolve(id, action as "restart" | "dismiss"); if (action === "restart") toast("Restarting dev-server (signed)…"); }
  else if (d.sensorAdd) sensorDialog(d.sensorAdd);
  else if (d.sensorDel) { const x = B.sensors.find((y) => y.id === d.sensorDel); confirmDialog("Remove this sensor?", `<p><b>${esc(x?.title ?? "")}</b>: ${esc(B.agent(x?.agent ?? "")?.name ?? "its agent")} won't be woken by it any more.</p>`, "Remove", () => B.removeSensor(d.sensorDel!)); }
  else if (d.mem === "toggle") B.setMemoryOn(!B.memory.on);
  else if (d.mem === "export") memExport();
  else if (d.mem === "cleanup") cleanupDialog();
  else if (d.mem === "consolidate") consolidateDialog();
  else if (d.mem === "import") importDialog();
  else if (d.mem === "limits") limitsDialog();
  else if (d.memAll) { memAll.add(d.memAll); setRegion("memlist", memList()); }
  else if (d.noteOpen) { if (memOpen.has(d.noteOpen)) memOpen.delete(d.noteOpen); else memOpen.add(d.noteOpen); setRegion("memlist", memList()); }
  else if (d.noteDel) noteDeleteDialog(d.noteDel);
  else if (d.netPause) { const n = B.networks.find((x) => x.id === d.netPause); if (n) { B.setNetworkPaused(n.id, !n.paused); toast(n.paused ? `Paused ${n.name}: its members stop, and messages wait` : `Resumed ${n.name}`); } }
  else if (d.netrange) { netRange = d.netrange as typeof netRange; document.querySelectorAll<HTMLElement>("[data-netrange]").forEach((b) => b.classList.toggle("on", b.dataset.netrange === netRange)); setRegion("nets", netCards()); }
  else if (d.netDel) { const n = B.networks.find((x) => x.id === d.netDel); if (n) confirmDialog(`Remove the network ${n.name}?`, `<p>Its ${n.members.length} agents can no longer message each other through it (agents stay, and so do other networks they're in). Making it again means choosing every member${n.coordinator ? " and its hub" : ""} again.</p>`, "Remove network", () => B.removeNetwork(n.id), { typeToConfirm: n.name }); }
  else if (el.id === "pair") pairDialog();
  else if (el.id === "new") newAgentDialog();
  else if (el.id === "net-new") networkDialog();
  else if (el.id === "scen") $("#scenmenu").hidden = !$("#scenmenu").hidden;
});
document.addEventListener("change", (ev) => {
  const t = ev.target as HTMLInputElement;
  if (t.id === "speed") B.speed = Number(t.value);
  else if (t.id === "arch") { showArchived = t.checked; refresh(); }
  else if (t.dataset.entersends !== undefined) { setEnterSends(t.checked); toast(t.checked ? "Enter sends now; Shift+Enter makes a new line" : "Shift+Enter sends now; Enter makes a new line"); }
  else if (t.dataset.bulkset) { bulkSet(t.dataset.bulkset, t.value); t.value = ""; }
  else if (t.dataset.cfg) { const [k, id] = t.dataset.cfg.split(":"); B.configure([id], k === "fast" ? { fast: t.value === "1" } : { [k]: t.value } as Partial<AgentConfig>); toast(`${B.agent(id)?.name}: ${k === "sub" ? "subscription" : k} set`); }
  else if (t.id === "allgroup" || t.id === "allsort") { if (t.id === "allgroup") allGroup = t.value as typeof allGroup; else allSort = t.value as typeof allSort; setRegion("alllist", allList()); }
  else if (t.id === "memsort") { memSort = t.value as typeof memSort; setRegion("memlist", memList()); }
  else if (t.dataset.perm) B.setPermissions(t.dataset.perm, t.value as Permissions);
  else if (t.dataset.net) { const [nid, aid] = t.dataset.net.split(":"); const n = B.networks.find((x) => x.id === nid); if (n) B.setNetworkMembers(nid, t.checked ? [...n.members, aid] : n.members.filter((m) => m !== aid)); }
});
document.addEventListener("input", (ev) => {
  const id = (ev.target as HTMLElement).id;
  if (id === "af") fillAudit();
  else if (id === "allq") { allQ = (ev.target as HTMLInputElement).value; history.replaceState(null, "", href({ view: "all", q: allQ || undefined })); setRegion("alllist", allList()); }
  else if (id === "artq") { artQ = (ev.target as HTMLInputElement).value; setRegion("arts", REGIONS.arts()); }
  else if (id === "sideq") { sideQ = (ev.target as HTMLInputElement).value; setRegion("side", sidebar()); }
  else if (id === "memq") { memQ = (ev.target as HTMLInputElement).value; setRegion("memlist", memList()); }
});
// (C2: a namespace closed stays closed: its state is kept here, not in the redrawn list)
document.addEventListener("toggle", (ev) => { const d = ev.target as HTMLElement; if (d.matches?.("details.ns[data-ns]")) { if ((d as HTMLDetailsElement).open) memClosed.delete(d.dataset.ns!); else memClosed.add(d.dataset.ns!); cache.set("memlist", memList()); } }, true);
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
// (the old paths, before /agents/: the same screen under it)
if (!location.pathname.startsWith(ROOT + "/")) history.replaceState(null, "", location.pathname === "/" || location.pathname === "/index.html" || location.pathname === ROOT ? href({ view: "hosts" }) : ROOT + location.pathname + location.search + location.hash);
route = parse();
draw();
(window as unknown as { pilot: FleetBackend; pilotGo: typeof go }).pilot = B;
(window as unknown as { pilotGo: typeof go }).pilotGo = go;
void drawnKey;
