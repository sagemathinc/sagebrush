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
// The pages with their own state live in views/ (usage, all agents, storage, artifacts, memory, networks); what they
// share is shell.ts, loaded first.
import type { Mock, Agent, Host, Permissions } from "./stub";
import { FleetBackend, MODELS, EFFORTS, type AgentConfig, type ExtraHost, type ExtraPool, type Sensor } from "./fleet-adapter";
import { mountChat } from "./chat/index";
import { enterSends, setEnterSends } from "./editor";
import { initSelectionTools } from "./selection";
import { refreshTimes } from "./timeago";
import { Usage, fmt } from "./usage";
import { B, $, esc, md, clock, kb, ta, DAY, TABS, ROOT, route, setRoute, parse, agentByName, href, go, setDraw, cache, setRegion, regions, refresh, STATUS_WORD, showArchived, setShowArchived, cur, turnsOf, toast, dialog, confirmDialog, copyBtn } from "./shell";
import { usageView, stackChart, kpi, outlookLine } from "./views/usage";
import * as all from "./views/all";
import * as storage from "./views/storage";
import * as artifacts from "./views/artifacts";
import * as memory from "./views/memory";
import * as networks from "./views/networks";

setDraw(draw);
window.addEventListener("popstate", () => { setRoute(parse()); draw(); });
// (the chat pane asks to open another agent: a name or id; A4)
window.addEventListener("pilot:open-agent", (e) => { const d = (e as CustomEvent).detail ?? {}; const a = agentByName(d.name) ?? (d.id ? B.agent(d.id) : undefined); if (a) go({ view: route.view === "chat" ? "chat" : "hosts", agent: a.name }); });

// ---- this file's regions (the pages in views/ add their own)
regions({
  signing: () => B.signing.map((x) => `<span class="signing" title="A signed operation: the page asks your device to sign it">🔐 Confirm on your device: ${esc(x.summary)}</span>`).join(""),
  clock: () => clock(B.now),
  hosts: () => B.hosts.map(hostCard).join(""),
  pools: () => B.pools.map(poolCard).join(""),
  today: () => { const u = Usage.total(B.usageNow().rowsIn(B.now, DAY)); return `<div><b>${u.turns}</b> turns · <b>${fmt(u.output)}</b> output · <b>${fmt(u.input + u.cacheRead + u.cacheWrite)}</b> input</div><div class="muted">by ${B.agents.filter((a) => a.status !== "archived").length} agents, the last 24 hours · <a href="${href({ view: "usage" })}" data-nav>Usage</a></div>`; },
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
});
let logAll = "";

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
function agentRow(a: Agent) {
  const h = B.host(a.hostId), sel = route.agent === a.name, u = Usage.total(B.usageNow().rowsIn(B.now, DAY, a.id));
  return `<tr class="${sel ? "sel" : ""}" data-go="${href({ view: "hosts", agent: a.name })}">
    <td><span class="dot ${a.status}"></span> <b>${esc(a.name)}</b><div class="muted">${a.provider} on ${esc(h?.name ?? "?")}</div></td>
    <td><span class="st ${a.status}">${STATUS_WORD[a.status]}</span><div class="muted act">${esc(a.activity)}</div></td>
    <td class="num">${fmt(u.output)} output<div class="muted">${u.turns} turn${u.turns === 1 ? "" : "s"}</div></td>
    <td class="acts">${a.status === "stopped" ? `<button class="small" data-act="restart:${a.id}">Restart</button><button class="small" data-act="archive:${a.id}">Archive</button>` : running(a) ? `<button class="small" data-act="stop:${a.id}" title="Interrupt the running turn">Stop</button>` : ""}</td>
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
    // (an approval is answered here, with one click)
    if (q.approval) { out.push(`<div class="appr q"><b>✅ ${esc(a?.name ?? "")}</b> asks you to approve: ${esc(q.title)}<div>${esc(q.questions[0]?.text ?? "")}</div>
      <div class="row"><button class="small primary" data-appr="${q.id}:Approve">Approve (signed)</button><button class="small" data-appr="${q.id}:Not now">Not now</button><span class="muted small">asked ${ta(q.created)}</span></div></div>`); continue; }
    out.push(`<div class="appr q"><b>❓ ${esc(a?.name ?? "")}</b> asks: ${esc(q.title)}${changed ? ` <span class="qtag">revised${q.note ? `: ${esc(q.note)}` : ""}</span>` : ""}<ol class="qlist">${q.questions.map((x) => `<li>${esc(x.header)}</li>`).join("")}</ol>
      <div class="row"><a class="btn small primary" href="${href({ view: "chat", agent: a?.name })}" data-nav>Answer</a><span class="muted small">asked ${ta(q.created)}${q.revision > 1 ? ` · revision ${q.revision}, ${ta(q.updated)}` : ""}</span></div></div>`);
  }
  for (const r of B.records.filter((x) => x.state === "open"))
    out.push(`<div class="appr ${r.kind}"><b>${r.kind === "service" ? "⚠ Service died" : "⛔ Blocked by policy"}</b> · ${ta(r.created)}<div>${esc(r.title)}</div><div class="muted">${esc(r.detail ?? "")}</div>
      <div class="row">${r.kind === "service" ? `<button class="small primary" data-rec="${r.id}:restart">Restart (signed)</button>` : `<a href="${href({ view: "policy" })}" data-nav>See the team policy</a>`}<button class="small" data-rec="${r.id}:dismiss">Dismiss</button>${r.agent ? `<a href="${href({ view: "hosts", agent: B.agent(r.agent)?.name })}" data-nav>open ${esc(B.agent(r.agent)?.name ?? "agent")}</a>` : ""}</div></div>`);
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
/** a turn is running (William: Stop only then, on every tab, in the header whose height never changes) */
const running = (a: Agent) => a.status === "working" || a.status === "needs-approval" || a.status === "starting";
function paneHead() {
  const a = cur(); if (!a) return "";
  const h = B.host(a.hostId), dead = a.status === "stopped" || a.status === "archived";
  return `<span class="dot ${a.status}"></span><b>${esc(a.name)}</b><span class="st ${a.status}">${STATUS_WORD[a.status]}</span><span class="muted">${a.provider} on ${esc(h?.name ?? "")}</span><span class="spacer"></span>
    ${a.status === "stopped" ? `<button class="small" data-act="restart:${a.id}">Restart</button><button class="small" data-act="archive:${a.id}">Archive</button>` : !dead && running(a) ? `<button class="small pc-danger" data-act="stop:${a.id}" title="Interrupt the running turn">Stop</button>` : ""}
    ${a.status !== "archived" ? `<button class="small" data-act="clone:${a.id}" title="Make new agents like this one">Clone…</button>` : ""}
    ${route.view === "hosts" ? `<a class="btn small" href="${href({ view: "hosts" })}" data-nav title="Close">✕</a>` : ""}`;
}
function banner() {
  const a = cur(); if (!a) return "";
  if (a.status === "blocked") return `<div class="banner bad">Blocked: ${esc(a.blocked ?? "")}. ${a.blocked === "sign-in expired" ? `<button class="small primary" data-login="${a.poolId}">Sign in again</button>` : a.blocked === "host offline" ? "It goes on when the host is back." : "It goes on when the pool resets."}</div>`;
  if (a.status === "archived") return `<div class="banner">Archived: read-only.</div>`;
  if (a.status === "stopped") return `<div class="banner">Stopped.</div>`;
  return "";
}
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
  if (route.tab === "artifacts") return `<div class="pad"><p class="muted small">What ${esc(a.name)} made in its turns, newest change first; each keeps its versions.</p>${artifacts.artList(B.artifactsOf(a.id), false)}</div>`;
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
function lineageLine(a: Agent) {
  const l = B.lineage(a.id), parts: string[] = [];
  if (l.from) parts.push(`Cloned from <a href="${href({ view: route.view, agent: l.from.name, tab: "settings" })}" data-nav>${esc(l.from.name)}</a>${l.from.turn ? ` (as of its turn ${esc(l.from.turn)})` : " (before its first turn)"}.`);
  if (l.shares) parts.push(`Reads ${esc(l.shares)}'s notes (read-only).`);
  if (l.clones.length) parts.push(`Clones: ${l.clones.map((n) => `<a href="${href({ view: route.view, agent: n, tab: "settings" })}" data-nav>${esc(n)}</a>`).join(", ")}.`);
  return parts.length ? `<div class="muted" id="lineage">${parts.join(" ")}</div>` : "";
}
function cloneDialog(a: Agent) {
  const base = a.name.replace(/-\d+$/, ""), used = new Set(B.agents.map((x) => x.name));
  const suggest = (k: number) => { const out: string[] = []; for (let i = 2; out.length < k; i++) if (!used.has(`${base}-${i}`)) out.push(`${base}-${i}`); return out; };
  dialog(`Clone ${a.name}`, `<form id="cl">
    <p class="muted small">Each clone is a new agent with ${esc(a.name)}'s instructions, settings and skills, as of its last completed turn. A running turn isn't touched or waited for. Keys and grants are never copied: you approve the new agents once, together. Clones get copies of this agent's instructions and skills.</p>
    <label>How many <input name="count" type="number" min="1" max="20" value="1"></label>
    <label>Names, one per line <textarea name="names" rows="3" spellcheck="false">${esc(suggest(1).join("\n"))}</textarea></label>
    <label>Mission (optional) <textarea name="mission" rows="2" placeholder="Sent as each clone's first message"></textarea></label>
    <label class="inline"><input type="checkbox" name="each"> One mission per clone, one per line</label>
    <fieldset><legend>Copied settings (edit for the clones)</legend>
      <label>Model <select name="model">${MODELS[a.provider].map((m) => `<option ${B.config(a.id).model === m ? "selected" : ""}>${m}</option>`).join("")}</select></label>
      <label>Reasoning effort <select name="effort">${EFFORTS.map((e) => `<option ${B.config(a.id).effort === e ? "selected" : ""}>${e}</option>`).join("")}</select></label>
      <label>Permissions <select name="perm">${(["ask", "edits", "trusted"] as Permissions[]).map((p) => `<option value="${p}" ${a.permissions === p ? "selected" : ""}>${p === "ask" ? "Ask before every change" : p === "edits" ? "May edit files, asks before commands" : "Trusted: may edit and run"}</option>`).join("")}</select></label>
      <div class="muted small">Agent networks: ${esc(B.networks.filter((n) => n.members.includes(a.id)).map((n) => n.name).join(", ") || "none")}. Connectors are granted again to each clone, with the same scope. Sensors are copied turned off.</div></fieldset>
    <fieldset><legend>Memory</legend>
      <label class="inline"><input type="radio" name="memory" value="copy"> Copy ${esc(a.name)}'s notes as they are now, including anything secret in them</label>
      <label class="inline"><input type="radio" name="memory" value="empty" checked> Start empty</label></fieldset>
    <label class="inline"><input type="checkbox" name="history"> Give each clone its latest context (as of its last completed turn). That includes anything secret in it, such as tokens or tool output.</label>
    <label>Host <select name="host">${B.hosts.map((h) => `<option value="${h.id}" ${h.id === a.hostId ? "selected" : ""}>${esc(h.name)}${h.status === "offline" ? " (offline)" : ""}</option>`).join("")}</select></label>
    <div class="err" id="clerr"></div><div class="row"><button class="primary" id="clgo">Clone</button><button type="button" id="clcancel">Cancel</button></div></form>`, (box, close) => {
    const f = $("#cl", box) as HTMLFormElement, el = (n: string) => f.elements.namedItem(n) as HTMLInputElement;
    const lines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);
    el("count").oninput = () => { const k = Math.max(1, Math.min(20, Number(el("count").value) || 1)), cur = lines(el("names").value); el("names").value = (cur.length >= k ? cur.slice(0, k) : [...cur, ...suggest(k).filter((n) => !cur.includes(n))].slice(0, k)).join("\n"); };
    $("#clcancel", box).onclick = close;
    f.onsubmit = async (e) => {
      e.preventDefault();
      const names = lines(el("names").value), m = el("mission").value.trim(), each = el("each").checked;
      const mission = !m ? undefined : each ? lines(m) : m;
      if (each && mission && (mission as string[]).length !== names.length) { $("#clerr", box).textContent = `Give one mission per clone (${names.length}).`; return; }
      const memory = (f.querySelector("input[name=memory]:checked") as HTMLInputElement).value as "copy" | "empty";
      ($("#clgo", box) as HTMLButtonElement).disabled = true;
      toast(`Cloning ${names.length === 1 ? names[0] : `${names.length} agents`}: confirm on your device…`);
      const r = await B.cloneAgent({ source: a.id, names, mission, memory, history: el("history").checked ? "context" : "none", hostId: el("host").value,
        config: { model: (f.elements.namedItem("model") as HTMLSelectElement).value, effort: (f.elements.namedItem("effort") as HTMLSelectElement).value as AgentConfig["effort"] }, permissions: (f.elements.namedItem("perm") as HTMLSelectElement).value as Permissions });
      if (typeof r === "string") { $("#clerr", box).textContent = r; ($("#clgo", box) as HTMLButtonElement).disabled = false; return; }
      close(); toast(`Cloned: ${r.join(", ")}.`); go({ view: route.view === "chat" ? "chat" : "hosts", agent: r[0] });
    };
  });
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
    <div class="muted">Host: ${esc(h?.name ?? "")} · Pool: ${B.pool(a.poolId)?.provider} · Started ${ta(a.created)}</div>${lineageLine(a)}</div>`;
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
  const body = route.view === "hosts" ? hostsView() : route.view === "chat" ? chatView() : route.view === "search" ? searchView() : route.view === "all" ? all.allView() : route.view === "usage" ? usageView() : route.view === "storage" ? storage.storageView() : route.view === "artifacts" ? artifacts.artifactsView() : route.view === "audit" ? auditView() : route.view === "memory" ? memory.memoryView() : route.view === "networks" ? networks.networksView() : policyView();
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
  artifacts.refreshViewer();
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

// ---- dialogs (shell.ts has dialog() and confirmDialog(); the pages' own are in views/)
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
  if (nav && !ev.metaKey && !ev.ctrlKey) { ev.preventDefault(); history.pushState(null, "", nav.getAttribute("href")!); setRoute(parse()); return draw(); }
  if (all.click(t, ev)) return;
  const sh = t.closest<HTMLElement>("[data-side-host]");
  if (sh) { const id = sh.dataset.sideHost!; if (sideShut.has(id)) sideShut.delete(id); else sideShut.add(id); setRegion("side", sidebar()); return; }
  const rowGo = t.closest("[data-go]") as HTMLElement | null;
  if (t.closest("[data-audit-more]")) { auditShown += 200; fillAudit(); return; }
  if (storage.click(t, ev) || artifacts.click(t)) return;
  const la = t.closest<HTMLElement>("[data-logall]");
  if (la) { logAll = la.dataset.logall!; const el = document.querySelector<HTMLElement>(".tabbody"), h0 = el?.scrollHeight ?? 0; refresh(); if (el) el.scrollTop += el.scrollHeight - h0; return; }
  if (rowGo && !t.closest("button,input,select,label")) { ev.preventDefault(); history.pushState(null, "", rowGo.dataset.go!); setRoute(parse()); return draw(); }
  const el = t.closest(`[data-act],[data-answer],[data-login],[data-scen],[data-rec],[data-appr],[data-copy],[data-sensor-add],[data-sensor-del],${memory.ACTS},${networks.ACTS},#pair,#new,#scen`) as HTMLElement | null;
  if (!el) { if (!t.closest(".menu")) { const m = document.getElementById("scenmenu"); if (m) m.hidden = true; } return; }
  const d = el.dataset;
  if (d.copy !== undefined) { void navigator.clipboard?.writeText(d.copy).then(() => { el.textContent = "Copied"; setTimeout(() => (el.textContent = "Copy"), 1200); }, () => toast("Copy failed: select and copy instead")); return; }
  if (el.closest("dialog")) return;
  ev.preventDefault();
  if (d.act) {
    const [op, id] = d.act.split(":"), a = B.agent(id), n = esc(a?.name ?? "the agent");
    if (op === "restart") B.restart(id);
    else if (op === "clone") { if (a) cloneDialog(a); }
    else if (op === "stop") confirmDialog(`Interrupt ${a?.name}'s turn?`, `<p>The running turn stops where it is. Messages already queued for ${n} still start its next turn. Nothing is deleted.</p>`, "Interrupt", () => B.stop(id));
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
  else if (d.appr) { const i = d.appr.indexOf(":"), id = d.appr.slice(0, i), choice = d.appr.slice(i + 1); el.setAttribute("disabled", ""); void B.approve(id, choice).then((r) => { if (r === true) toast(choice === "Approve" ? "Approved (signed)." : "Told the agent: not now."); else if (r) { toast(`Not sent: ${r}`); el.removeAttribute("disabled"); } }); }
  else if (d.rec) { const [id, action] = d.rec.split(":"); B.resolve(id, action as "restart" | "dismiss"); if (action === "restart") toast("Restarting dev-server (signed)…"); }
  else if (d.sensorAdd) sensorDialog(d.sensorAdd);
  else if (d.sensorDel) { const x = B.sensors.find((y) => y.id === d.sensorDel); confirmDialog("Remove this sensor?", `<p><b>${esc(x?.title ?? "")}</b>: ${esc(B.agent(x?.agent ?? "")?.name ?? "its agent")} won't be woken by it any more.</p>`, "Remove", () => B.removeSensor(d.sensorDel!)); }
  else if (memory.act(el) || networks.act(el)) return;
  else if (el.id === "pair") pairDialog();
  else if (el.id === "new") newAgentDialog();
  else if (el.id === "scen") $("#scenmenu").hidden = !$("#scenmenu").hidden;
});
document.addEventListener("change", (ev) => {
  const t = ev.target as HTMLInputElement;
  if (t.id === "speed") B.speed = Number(t.value);
  else if (t.id === "arch") { setShowArchived(t.checked); refresh(); }
  else if (t.dataset.entersends !== undefined) { setEnterSends(t.checked); toast(t.checked ? "Enter sends now; Shift+Enter makes a new line" : "Shift+Enter sends now; Enter makes a new line"); }
  else if (all.change(t)) return;
  else if (t.dataset.cfg) { const [k, id] = t.dataset.cfg.split(":"); B.configure([id], k === "fast" ? { fast: t.value === "1" } : { [k]: t.value } as Partial<AgentConfig>); toast(`${B.agent(id)?.name}: ${k === "sub" ? "subscription" : k} set`); }
  else if (memory.change(t)) return;
  else if (t.dataset.perm) B.setPermissions(t.dataset.perm, t.value as Permissions);
  else if (t.dataset.net) { const [nid, aid] = t.dataset.net.split(":"); const n = B.networks.find((x) => x.id === nid); if (n) B.setNetworkMembers(nid, t.checked ? [...n.members, aid] : n.members.filter((m) => m !== aid)); }
});
document.addEventListener("input", (ev) => {
  const id = (ev.target as HTMLElement).id;
  if (id === "af") fillAudit();
  else if (all.input(ev.target as HTMLInputElement) || artifacts.input(ev.target as HTMLInputElement)) return;
  else if (id === "sideq") { sideQ = (ev.target as HTMLInputElement).value; setRegion("side", sidebar()); }
  else memory.input(ev.target as HTMLInputElement);
});
document.addEventListener("toggle", (ev) => memory.toggle(ev.target as HTMLElement), true);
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
setRoute(parse());
draw();
(window as unknown as { pilot: FleetBackend; pilotGo: typeof go }).pilot = B;
(window as unknown as { pilotGo: typeof go }).pilotGo = go;
void drawnKey;
