// ---- memory (C1-C5): searchable, sorted by use, cleaned up by age or by an agent, imported and exported, with its limits
import { B, $, esc, ta, kb, bytes, cache, setRegion, regions, toast, dialog } from "../shell";
let memQ = "", memSort: "name" | "used" | "unused" | "size" = "name";
const memClosed = new Set<string>(), memAll = new Set<string>(), memOpen = new Set<string>();
export function memoryView() {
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
function noteRow(n: import("../fleet-adapter").MemoryNote, q = "") {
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
    const show = () => { const xs = pick(); $("#cu-prev", box).innerHTML = `<p class="muted">${xs.length} note${xs.length === 1 ? "" : "s"}, ${kb(xs.reduce((x, n) => x + n.size, 0))}. They're deleted for good, for every agent that reads them: export them first if you may need them.</p><div class="cu-list">${xs.slice(0, 50).map((n) => `<div class="small"><b>${esc(n.name)}</b> <span class="muted">used ${ta(n.accessed)}</span></div>`).join("")}${xs.length > 50 ? `<div class="muted small">and ${xs.length - 50} more</div>` : ""}</div>`; ($("#cu-go", box) as HTMLButtonElement).disabled = !xs.length; $("#cu-go", box).textContent = `Delete ${xs.length} note${xs.length === 1 ? "" : "s"}`; };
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
    const f = $("#im", box) as HTMLFormElement; let notes: Partial<import("../fleet-adapter").MemoryNote>[] = [];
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
regions({ memstate: () => memState(), memlimits: () => memLimits(), memlist: () => memList() });
/** the elements whose clicks act() takes, for app.ts's delegated listener */
export const ACTS = "[data-mem],[data-mem-all],[data-note-del],[data-note-open]";
/** a click on one of ACTS, past app.ts's checks: true when handled */
export function act(el: HTMLElement): boolean {
  const d = el.dataset;
  if (d.mem === "toggle") B.setMemoryOn(!B.memory.on);
  else if (d.mem === "export") memExport();
  else if (d.mem === "cleanup") cleanupDialog();
  else if (d.mem === "consolidate") consolidateDialog();
  else if (d.mem === "import") importDialog();
  else if (d.mem === "limits") limitsDialog();
  else if (d.memAll) { memAll.add(d.memAll); setRegion("memlist", memList()); }
  else if (d.noteOpen) { if (memOpen.has(d.noteOpen)) memOpen.delete(d.noteOpen); else memOpen.add(d.noteOpen); setRegion("memlist", memList()); }
  else if (d.noteDel) noteDeleteDialog(d.noteDel);
  else return false;
  return true;
}
export function change(t: HTMLInputElement): boolean {
  if (t.id !== "memsort") return false;
  memSort = t.value as typeof memSort; setRegion("memlist", memList()); return true;
}
export function input(t: HTMLInputElement): boolean {
  if (t.id !== "memq") return false;
  memQ = t.value; setRegion("memlist", memList()); return true;
}
// (C2: a namespace closed stays closed: its state is kept here, not in the redrawn list)
export function toggle(d: HTMLElement) { if (d.matches?.("details.ns[data-ns]")) { if ((d as HTMLDetailsElement).open) memClosed.delete(d.dataset.ns!); else memClosed.add(d.dataset.ns!); cache.set("memlist", memList()); } }
