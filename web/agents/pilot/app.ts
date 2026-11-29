// The agent-hosts pilot (ux/agents-pilot): the page shell, on the in-page backend (stub.ts until mock/ lands). Two
// layouts behind a toggle: the fleet dashboard (hosts, agents, pools, approvals, messages) with an agent's pane beside
// it, and a sidebar of agents with the chat filling the page. Everything is played on a fake clock: the top bar's
// speed control and the Scenarios menu drive it, so every flow (and every error) can be tried in a minute.
import { Mock, type Agent, type Host, type Pool, type Permissions } from "./stub";
import { turnNode, userNode } from "../../workspace/agent-chat/view";

const B = new Mock();
const $ = (sel: string, el: ParentNode = document) => el.querySelector(sel) as HTMLElement;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const md = (s: string) => esc(s).replace(/`([^`]+)`/g, "<code>$1</code>").split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, "<br>")}</p>`).join("");
const ago = (t: number) => { const s = Math.max(0, Math.round((B.now - t) / 1000)); return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} h ago`; };
const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" });
const usd = (x: number) => `$${x.toFixed(2)}`;

type View = "fleet" | "chat";
const state = { view: (localStorage.getItem("pilot-view") as View) || "fleet", selected: "" as string, tab: "chat" as "chat" | "log" | "usage" | "settings", showArchived: false, toast: "" };

// ---- top bar
function topbar() {
  return `<header class="top">
    <div class="brand">Sagebrush <b>Agents</b> <span class="pill">pilot · simulated</span></div>
    <div class="seg" role="tablist" aria-label="Layout">
      <button data-view="fleet" class="${state.view === "fleet" ? "on" : ""}">Fleet</button>
      <button data-view="chat" class="${state.view === "chat" ? "on" : ""}">Chats</button>
    </div>
    <div class="spacer"></div>
    <div class="clock" title="Simulated time: speed it up to watch long flows">🕒 <span id="clk">${clock(B.now)}</span>
      <select id="speed">${[0, 1, 5, 20].map((s) => `<option value="${s}" ${B.speed === s ? "selected" : ""}>${s === 0 ? "paused" : s + "×"}</option>`).join("")}</select></div>
    <div class="menu"><button id="scen">Scenarios ▾</button><div class="drop" id="scenmenu" hidden>
      <div class="h">Try an error</div>
      ${B.hosts.filter((h) => h.status !== "pairing").map((h) => `<button data-scen="host:${h.id}">${h.status === "offline" ? "Bring back" : "Take offline"}: ${esc(h.name)}</button>`).join("")}
      ${B.pools.map((p) => `<button data-scen="login:${p.id}">${p.state === "login-expired" ? "Restore" : "Expire"} ${p.provider} sign-in</button><button data-scen="exhaust:${p.id}">${p.state === "exhausted" ? "Reset" : "Exhaust"} ${p.provider} usage</button>`).join("")}
      ${B.agents.filter((a) => !["stopped", "archived"].includes(a.status)).map((a) => `<button data-scen="limit:${a.id}">Hit turn limit: ${esc(a.name)}</button>`).join("")}
      <div class="h">Team mode</div>${B.hosts.filter((h) => h.status === "online").map((h) => `<button data-scen="team:${h.id}">Start a 3-agent team on ${esc(h.name)}</button>`).join("")}
      <div class="h">Demo</div><button data-scen="reset">Start over</button></div></div>
    <button id="audit-btn">Audit</button>
  </header>`;
}

// ---- fleet dashboard
function hostCard(h: Host) {
  const agents = B.agents.filter((a) => a.hostId === h.id && a.status !== "archived");
  return `<div class="card host ${h.status}" data-host="${h.id}">
    <div class="row"><span class="dot ${h.status}"></span><b>${esc(h.name)}</b><span class="muted">${h.kind === "vm" ? "VM" : "computer"}</span></div>
    <div class="muted">${h.status === "pairing" ? "waiting for the pair command…" : h.status === "offline" ? `offline · last seen ${ago(h.lastSeen)}` : `${h.os} · ${h.cpus} CPUs · ${h.memGiB} GiB · load ${(h.load * 100).toFixed(0)}%`}</div>
    <div class="bar"><span style="width:${(h.load * 100).toFixed(0)}%"></span></div>
    <div class="muted">${agents.length ? agents.map((a) => `<a href="#" data-open="${a.id}">${esc(a.name)}</a>`).join(", ") : "no agents"}</div>
  </div>`;
}
function poolCard(p: Pool) {
  const used = B.seatsUsed(p.id), cls = p.state === "ok" ? (used >= p.seats ? "full" : "ok") : "bad";
  return `<div class="card pool ${cls}">
    <div class="row"><b>${p.provider}</b><span class="muted">${esc(p.plan)}</span><span class="spacer"></span>${p.state === "login-expired" ? `<button class="small primary" data-login="${p.id}">Sign in again</button>` : ""}</div>
    <div>${used} of ${p.seats} seats in use${p.state === "exhausted" ? ` · <b class="warn">usage limit reached</b>, resets ${clock(p.resetAt)}` : p.state === "login-expired" ? ` · <b class="warn">sign-in expired</b>` : ` · resets ${clock(p.resetAt)}`}</div>
    <div class="bar"><span style="width:${Math.min(100, (p.spentUsd / p.capUsd) * 100).toFixed(0)}%"></span></div>
    <div class="muted">${usd(p.spentUsd)} of ${usd(p.capUsd)} this month</div>
  </div>`;
}
const STATUS_WORD: Record<string, string> = { starting: "starting", working: "working", idle: "idle", "needs-approval": "needs you", blocked: "blocked", stopped: "stopped", archived: "archived" };
function agentRow(a: Agent) {
  const h = B.host(a.hostId), p = B.pool(a.poolId);
  return `<tr data-open="${a.id}" class="${state.selected === a.id ? "sel" : ""}">
    <td><span class="dot ${a.status}"></span> <b>${esc(a.name)}</b><div class="muted">${a.provider} · ${esc(a.model)}</div></td>
    <td><span class="st ${a.status}">${STATUS_WORD[a.status]}</span><div class="muted act">${esc(a.activity)}</div></td>
    <td>${esc(h?.name ?? "?")}<div class="muted">${p?.provider} pool</div></td>
    <td>${a.turns}/${a.turnLimit}</td><td>${usd(a.costUsd)}</td>
    <td class="acts">${a.status === "stopped" ? `<button class="small" data-act="restart:${a.id}">Restart</button><button class="small" data-act="archive:${a.id}">Archive</button>` : a.status === "archived" ? "" : `<button class="small" data-act="stop:${a.id}">Stop</button>`}</td>
  </tr>`;
}
function teamCard(t: import("./stub").Team) {
  const h = B.host(t.hostId), members = t.members.map((id) => B.agent(id)!).filter(Boolean);
  const files = B.files.filter((f) => f.team === t.id).slice(0, 6), local = B.messages.filter((m) => m.via === "local" && members.some((a) => a.name === m.from)).length;
  return `<div class="sechead"><h2>Team · ${esc(t.name)}</h2><span class="muted">${esc(h?.name ?? "")} · ${esc(t.dir)}</span></div>
  <div class="card team"><div class="banner info">Team mode: these agents share <code>${esc(t.dir)}</code> and talk on the host's local bus; turns, tools and messages never wait on the cloud. This page only watches and controls.</div>
    <div class="members">${members.map((a) => `<a href="#" data-open="${a.id}" class="member"><span class="dot ${a.status}"></span><b>${esc(a.name)}</b>${a.id === t.coordinator ? ` <span class="pill">coordinator</span>` : ""}<div class="muted act">${esc(a.activity)}</div></a>`).join("")}</div>
    <div class="row muted">${local} local messages · ${files.length ? "shared files:" : "no file changes yet"}</div>
    ${files.map((f) => `<div class="msgrow"><span class="muted">${clock(f.t)}</span> <code>${esc(f.path)}</code> by <b>${esc(f.by)}</b> <span class="muted">(${f.lines} lines)</span></div>`).join("")}
  </div>`;
}
function approvals() {
  const open: { a: Agent; id: string; title: string; turn: string }[] = [];
  for (const a of B.agents) for (const e of a.thread.entries) if (e.kind === "turn" && !e.outcome) for (const k of Object.keys(e.attention)) { const x = e.attention[k]; if (x.state === "open") open.push({ a, id: x.id, title: x.title, turn: e.turn_id }); }
  if (!open.length) return `<div class="muted">Nothing waiting for you.</div>`;
  return open.map((o) => `<div class="appr"><b>${esc(o.a.name)}</b>: ${md(o.title)}<div class="row"><button class="small primary" data-answer="${o.a.id}:${o.id}:1">Allow</button><button class="small" data-answer="${o.a.id}:${o.id}:0">Deny</button><a href="#" data-open="${o.a.id}">open chat</a></div></div>`).join("");
}
function messages(limit = 6) {
  if (!B.messages.length) return `<div class="muted">No messages between agents yet.</div>`;
  return B.messages.slice(0, limit).map((m) => `<div class="msgrow"><span class="muted">${clock(m.t)}</span> <b>${esc(m.from)}</b> → <b>${esc(m.to)}</b> <span class="via ${m.via}" title="${m.via === "local" ? "on the host's own message bus: no cloud round trip" : "across hosts, through the relay"}">${m.via === "local" ? "local" : "relay"}</span>: ${esc(m.text)}</div>`).join("");
}
function fleet() {
  const shown = B.agents.filter((a) => state.showArchived || a.status !== "archived");
  const needs = B.agents.filter((a) => a.status === "needs-approval").length;
  return `<main class="fleet">
    <section class="col hosts"><div class="sechead"><h2>Hosts</h2><button class="small primary" id="pair">+ Pair a host</button></div>${B.hosts.map(hostCard).join("")}</section>
    <section class="col agents">
      <div class="sechead"><h2>Agents</h2><label class="muted"><input type="checkbox" id="arch" ${state.showArchived ? "checked" : ""}> show archived</label><button class="small primary" id="new">+ Start an agent</button></div>
      <table class="agents"><thead><tr><th>Agent</th><th>Status</th><th>Host</th><th>Turns</th><th>Cost</th><th></th></tr></thead><tbody>${shown.map(agentRow).join("") || `<tr><td colspan=6 class="muted">No agents. Start one.</td></tr>`}</tbody></table>
      ${B.teams.map(teamCard).join("")}
      <div class="sechead"><h2>Needs you ${needs ? `<span class="badge">${needs}</span>` : ""}</h2></div>${approvals()}
      <div class="sechead"><h2>Messages between agents</h2></div>${messages()}
    </section>
    <section class="col pools"><div class="sechead"><h2>Subscription pools</h2></div>${B.pools.map(poolCard).join("")}
      <div class="sechead"><h2>Today</h2></div><div class="card">${B.agents.length} agents · ${B.agents.reduce((s, a) => s + a.turns, 0)} turns · ${usd(B.agents.reduce((s, a) => s + a.costUsd, 0))}</div>
    </section>
  </main>`;
}

// ---- an agent's pane: chat, log, usage, settings
function pane(a: Agent | undefined) {
  if (!a) return `<aside class="pane empty"><div class="muted">Choose an agent to see its chat, log and cost.</div></aside>`;
  const h = B.host(a.hostId), dead = a.status === "stopped" || a.status === "archived";
  const banner = a.status === "blocked" ? `<div class="banner bad">Blocked: ${esc(a.blocked ?? "")}. ${a.blocked === "turn limit" ? `<button class="small primary" data-raise="${a.id}">Allow 10 more turns</button>` : a.blocked === "sign-in expired" ? `<button class="small primary" data-login="${a.poolId}">Sign in again</button>` : a.blocked === "host offline" ? "It goes on when the host is back." : "It goes on when the pool resets."}</div>`
    : a.status === "needs-approval" ? `<div class="banner warn">Waiting for you: see the request below.</div>` : dead ? `<div class="banner">${a.status === "archived" ? "Archived: read-only." : "Stopped."}</div>` : "";
  const tabs = (["chat", "log", "usage", "settings"] as const).map((t) => `<button data-tab="${t}" class="${state.tab === t ? "on" : ""}">${t[0].toUpperCase() + t.slice(1)}</button>`).join("");
  let body = "";
  if (state.tab === "chat") body = `<div class="chat" id="chat"></div>${dead ? "" : `<form class="composer" id="compose"><textarea id="text" rows="2" placeholder="Message ${esc(a.name)}… (Enter to send)"></textarea><button class="primary">Send</button></form>`}`;
  else if (state.tab === "log") body = `<pre class="log">${a.log.map((l) => `${clock(l.t)}  ${esc(l.line)}`).join("\n")}</pre>`;
  else if (state.tab === "usage") body = `<div class="usage"><div class="kpi"><b>${usd(a.costUsd)}</b><span>cost</span></div><div class="kpi"><b>${a.turns}/${a.turnLimit}</b><span>turns</span></div><div class="kpi"><b>${(a.tokensIn / 1000).toFixed(1)}k</b><span>tokens in</span></div><div class="kpi"><b>${(a.tokensOut / 1000).toFixed(1)}k</b><span>tokens out</span></div></div>
    <table class="agents"><thead><tr><th>Turn</th><th>Started</th><th>Tokens in/out</th><th>Outcome</th></tr></thead><tbody>${a.thread.entries.filter((e) => e.kind === "turn").map((e, i) => e.kind === "turn" ? `<tr><td>${i + 1}</td><td>${clock(e.started)}</td><td>${e.usage ? `${e.usage.input_tokens} / ${e.usage.output_tokens}` : "…"}</td><td>${e.outcome ?? "running"}</td></tr>` : "").join("")}</tbody></table>`;
  else body = `<div class="settings">
    <label>Permissions <select data-perm="${a.id}">${(["ask", "edits", "trusted"] as Permissions[]).map((p) => `<option value="${p}" ${a.permissions === p ? "selected" : ""}>${p === "ask" ? "Ask before every change" : p === "edits" ? "May edit files, asks before commands" : "Trusted: may edit and run"}</option>`).join("")}</select></label>
    <label>Turn limit <input type="number" min="1" value="${a.turnLimit}" data-limit="${a.id}"></label>
    <div class="muted">Host: ${esc(h?.name ?? "")} · Pool: ${B.pool(a.poolId)?.provider} · Started ${clock(a.created)}</div></div>`;
  return `<aside class="pane">
    <div class="panehead"><span class="dot ${a.status}"></span><b>${esc(a.name)}</b><span class="st ${a.status}">${STATUS_WORD[a.status]}</span><span class="muted">${a.provider} on ${esc(h?.name ?? "")}</span><span class="spacer"></span>
      ${a.status === "stopped" ? `<button class="small" data-act="restart:${a.id}">Restart</button><button class="small" data-act="archive:${a.id}">Archive</button>` : dead ? "" : `<button class="small" data-act="stop:${a.id}">Stop</button>`}
      ${state.view === "fleet" ? `<button class="small" id="close-pane" title="Close">✕</button>` : ""}</div>
    ${banner}<div class="tabs">${tabs}</div>${body}</aside>`;
}
function chatView() {
  const groups = B.hosts.map((h) => { const as = B.agents.filter((a) => a.hostId === h.id && (state.showArchived || a.status !== "archived")); return as.length ? `<div class="side-h"><span class="dot ${h.status}"></span>${esc(h.name)}</div>${as.map((a) => `<a href="#" class="side-a ${state.selected === a.id ? "sel" : ""}" data-open="${a.id}"><span class="dot ${a.status}"></span>${esc(a.name)}<span class="muted">${STATUS_WORD[a.status]}</span></a>`).join("")}` : ""; }).join("");
  return `<main class="chatlayout"><nav class="side"><button class="primary wide" id="new">+ Start an agent</button>${groups}<button class="wide" id="pair">+ Pair a host</button></nav>${pane(B.agent(state.selected))}</main>`;
}

// ---- dialogs
function dialog(title: string, inner: string, onMount: (box: HTMLElement, close: () => void) => void) {
  const d = document.createElement("dialog");
  d.className = "dlg";
  d.innerHTML = `<h3>${title}</h3>${inner}`;
  document.body.append(d);
  const close = () => { d.close(); d.remove(); };
  d.addEventListener("close", () => d.remove());
  onMount(d, close);
  d.showModal();
}
function pairDialog() {
  dialog("Pair a host", `<div class="choice"><button data-kind="computer" class="primary">This computer</button><button data-kind="vm">A VM or server</button></div><div id="pairbody" class="muted">A host runs your agents. Pair this computer, or a VM you control.</div>`, (box, close) => {
    box.querySelectorAll("[data-kind]").forEach((b) => b.addEventListener("click", () => {
      const kind = (b as HTMLElement).dataset.kind as "computer" | "vm";
      const { code, command } = B.newPairCode(kind);
      $("#pairbody", box).innerHTML = `<p>Run this on the ${kind === "vm" ? "VM" : "computer"}:</p><pre class="cmd">${esc(command)}</pre><p class="muted">Code <b>${code}</b> · valid 10 minutes. The host appears here as soon as it runs.</p>
        <label>Name <input id="hname" value="${kind === "vm" ? "gpu-vm-2" : "Studio iMac"}"></label><div class="row"><button class="primary" id="ran">I ran it</button><button id="cancel">Cancel</button></div><div class="muted small">(Demo: "I ran it" stands in for running the command.)</div>`;
      $("#ran", box).onclick = () => { B.ranPairCommand(code, ($("#hname", box) as HTMLInputElement).value); close(); toast("Pairing… the host comes online in a few seconds."); };
      $("#cancel", box).onclick = close;
    }));
  });
}
function newAgentDialog() {
  const hosts = B.hosts.filter((h) => h.status !== "pairing");
  dialog("Start an agent", `<form id="na">
    <label>Agent <select name="provider"><option>Claude</option><option>Codex</option></select></label>
    <label>Name <input name="name" placeholder="e.g. release-notes"></label>
    <label>Host <select name="host">${hosts.map((h) => `<option value="${h.id}">${esc(h.name)}${h.status === "offline" ? " (offline)" : ""}</option>`).join("")}</select></label>
    <label>Subscription pool <select name="pool">${B.pools.map((p) => `<option value="${p.id}" data-provider="${p.provider}">${p.provider}: ${esc(p.plan)} (${B.seatsUsed(p.id)}/${p.seats} in use${p.state !== "ok" ? ", " + (p.state === "exhausted" ? "limit reached" : "sign-in expired") : ""})</option>`).join("")}</select></label>
    <label>Task <textarea name="task" rows="3" placeholder="What should it do? e.g. Fix the failing parser tests"></textarea></label>
    <label>Permissions <select name="perm"><option value="ask">Ask before every change</option><option value="edits" selected>May edit files, asks before commands</option><option value="trusted">Trusted: may edit and run</option></select></label>
    <label>Turn limit <input name="limit" type="number" value="20" min="1"></label>
    <div class="err" id="naerr"></div><div class="row"><button class="primary">Start</button><button type="button" id="nacancel">Cancel</button></div></form>`, (box, close) => {
    const f = $("#na", box) as HTMLFormElement;
    const sync = () => { const prov = (f.provider as unknown as HTMLSelectElement).value; for (const o of Array.from((f.pool as unknown as HTMLSelectElement).options)) if (o.dataset.provider === prov) { (f.pool as unknown as HTMLSelectElement).value = o.value; break; } };
    (f.provider as unknown as HTMLSelectElement).onchange = sync; sync();
    $("#nacancel", box).onclick = close;
    f.onsubmit = (e) => {
      e.preventDefault();
      const v = (n: string) => (f.elements.namedItem(n) as HTMLInputElement).value;
      const r = B.startAgent({ name: v("name").trim(), provider: v("provider") as "Claude" | "Codex", hostId: v("host"), poolId: v("pool"), task: v("task").trim(), permissions: v("perm") as Permissions, turnLimit: Math.max(1, Number(v("limit")) || 20) });
      if (typeof r === "string") { $("#naerr", box).textContent = r; return; }
      close(); state.selected = r.id; state.tab = "chat"; render();
    };
  });
}
function auditDialog() {
  dialog("Audit trail", `<input id="af" placeholder="Filter (agent, host, action…)"><div class="audit" id="al"></div><div class="row"><button id="aclose">Close</button></div>`, (box, close) => {
    const fill = () => { const q = ($("#af", box) as HTMLInputElement).value.toLowerCase(); $("#al", box).innerHTML = `<table class="agents"><thead><tr><th>Time</th><th>Who</th><th>Action</th><th>On</th><th>Detail</th></tr></thead><tbody>${B.audit.filter((x) => !q || JSON.stringify(x).toLowerCase().includes(q)).slice(0, 200).map((x) => `<tr><td>${clock(x.t)}</td><td>${esc(x.actor)}</td><td>${esc(x.action)}</td><td>${esc(x.target)}</td><td class="muted">${esc(x.detail ?? "")}</td></tr>`).join("")}</tbody></table>`; };
    ($("#af", box) as HTMLInputElement).oninput = fill; fill(); $("#aclose", box).onclick = close;
  });
}
function toast(s: string) { state.toast = s; render(); setTimeout(() => { if (state.toast === s) { state.toast = ""; render(); } }, 3500); }

// ---- render: the page from the backend's state (the chat keeps its scroll; an open dialog is left alone)
let lastChatKey = "";
function render() {
  const root = $("#app");
  const scroll = (document.getElementById("chat")?.scrollTop ?? 0), atBottom = (() => { const c = document.getElementById("chat"); return !c || c.scrollTop + c.clientHeight >= c.scrollHeight - 30; })();
  const focusText = document.activeElement?.id === "text" ? (document.getElementById("text") as HTMLTextAreaElement).value : null;
  const menuEl = document.getElementById("scenmenu"), menuOpen = !!menuEl && !menuEl.hidden;
  root.innerHTML = topbar() + (state.view === "fleet" ? `<div class="fleetwrap ${state.selected ? "with-pane" : ""}">${fleet()}${state.selected ? pane(B.agent(state.selected)) : ""}</div>` : chatView()) + (state.toast ? `<div class="toast">${esc(state.toast)}</div>` : "");
  if (menuOpen) $("#scenmenu").hidden = false;
  const a = B.agent(state.selected), chat = document.getElementById("chat");
  if (a && chat) {
    const hooks = { answer: (att: string, ok: boolean | "turn") => B.answer(a.id, att, ok !== false), openArtifact() {}, md };
    const where = `on ${B.host(a.hostId)?.name ?? "its host"}`;
    for (const e of a.thread.entries) {
      const node = e.kind === "user" ? userNode(e, md) : turnNode(a.thread, e, hooks);
      // (the view says "on your computer" for a live turn: here, the agent's own host)
      const tag = node.querySelector(".demo");
      if (tag) tag.textContent = where;
      chat.append(node);
    }
    const key = a.id + ":" + a.thread.applied_seq;
    chat.scrollTop = atBottom || key.split(":")[0] !== lastChatKey.split(":")[0] ? chat.scrollHeight : scroll;
    lastChatKey = key;
  }
  if (focusText !== null) { const t = document.getElementById("text") as HTMLTextAreaElement | null; if (t) { t.value = focusText; t.focus(); } }
}
let pending = false;
B.on(() => { if (pending) return; pending = true; requestAnimationFrame(() => { pending = false; if (!document.querySelector("dialog[open]")) render(); else { const c = document.getElementById("clk"); if (c) c.textContent = clock(B.now); } }); });

// ---- events (delegated, so a re-render keeps them)
document.addEventListener("click", (ev) => {
  const t = ev.target as HTMLElement, el = t.closest("[data-view],[data-open],[data-act],[data-answer],[data-tab],[data-login],[data-raise],[data-scen],#pair,#new,#audit-btn,#scen,#close-pane") as HTMLElement | null;
  if (!el) { if (!t.closest(".menu")) { const m = document.getElementById("scenmenu"); if (m) m.hidden = true; } return; }
  if (el.closest("dialog")) return;
  ev.preventDefault();
  const d = el.dataset;
  if (d.view) { state.view = d.view as View; localStorage.setItem("pilot-view", state.view); if (state.view === "chat" && !state.selected) state.selected = B.agents[0]?.id ?? ""; }
  else if (d.open) { state.selected = d.open; state.tab = "chat"; }
  else if (d.act) { const [op, id] = d.act.split(":"); const r = op === "stop" ? B.stop(id) : op === "restart" ? B.restart(id) : B.archive(id); if (typeof r === "string") return toast(r); }
  else if (d.answer) { const [id, att, ok] = d.answer.split(":"); B.answer(id, att, ok === "1"); }
  else if (d.tab) state.tab = d.tab as typeof state.tab;
  else if (d.login) { B.renewLogin(d.login); toast("Signed in again: the pool's agents go on."); }
  else if (d.raise) { const a = B.agent(d.raise)!; B.setTurnLimit(a.id, a.turnLimit + 10); }
  else if (d.scen) {
    const [k, id] = d.scen.split(":");
    if (k === "reset") return location.reload();
    if (k === "host") { const h = B.host(id)!; B.setHostOnline(id, h.status === "offline"); }
    if (k === "login") B.setPoolState(id, B.pool(id)!.state === "login-expired" ? "ok" : "login-expired");
    if (k === "exhaust") B.setPoolState(id, B.pool(id)!.state === "exhausted" ? "ok" : "exhausted");
    if (k === "team") { const r = B.startTeam(id); if (typeof r === "string") return toast(r); state.selected = r.coordinator; state.tab = "chat"; }
    if (k === "limit") { const a = B.agent(id)!; B.setTurnLimit(id, Math.max(1, a.turns)); state.selected = id; }
    $("#scenmenu").hidden = true;
  }
  else if (el.id === "pair") return pairDialog();
  else if (el.id === "new") return newAgentDialog();
  else if (el.id === "audit-btn") return auditDialog();
  else if (el.id === "scen") { $("#scenmenu").hidden = !$("#scenmenu").hidden; return; }
  else if (el.id === "close-pane") state.selected = "";
  render();
});
document.addEventListener("change", (ev) => {
  const t = ev.target as HTMLInputElement;
  if (t.id === "speed") B.speed = Number(t.value);
  else if (t.id === "arch") state.showArchived = t.checked;
  else if (t.dataset.perm) B.setPermissions(t.dataset.perm, t.value as Permissions);
  else if (t.dataset.limit) B.setTurnLimit(t.dataset.limit, Math.max(1, Number(t.value) || 1));
  else return;
  render();
});
const submit = () => { const t = document.getElementById("text") as HTMLTextAreaElement | null; if (!t || !t.value.trim()) return; const r = B.send(state.selected, t.value.trim()); if (typeof r === "string") return toast(r); t.value = ""; render(); };
document.addEventListener("submit", (ev) => { if ((ev.target as HTMLElement).id === "compose") { ev.preventDefault(); submit(); } });
document.addEventListener("keydown", (ev) => { if ((ev.target as HTMLElement).id === "text" && ev.key === "Enter" && !ev.shiftKey) { ev.preventDefault(); submit(); } });
if (state.view === "chat") state.selected = B.agents[0]?.id ?? "";
render();
(window as unknown as { pilot: Mock }).pilot = B;
