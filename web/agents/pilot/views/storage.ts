// ---- chat history storage (E5): keep everything if you like (it's billed per GB), or trim and delete old parts, with
// export before and import after
import type { FleetBackend } from "../fleet-adapter";
import { B, $, esc, md, ta, bytes, setRegion, regions, toast, dialog, confirmDialog } from "../shell";
const storSel = new Set<string>();
let storLast: string | null = null;
export function storageView() {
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
regions({ stor: () => storageBody() });
/** the page's clicks (and an imported archive's, from search), asked by app.ts's delegated listener: true when handled */
export function click(t: HTMLElement, ev: MouseEvent): boolean {
  const ss = t.closest<HTMLInputElement>("input[data-storsel]");
  if (ss) {
    const order = storRows().map((r) => r.id), at = order.indexOf(ss.dataset.storsel!), from = storLast ? order.indexOf(storLast) : -1;
    const ids = ss.dataset.storsel === "*" ? order : ev.shiftKey && at >= 0 && from >= 0 ? order.slice(Math.min(at, from), Math.max(at, from) + 1) : [ss.dataset.storsel!];
    if (ss.dataset.storsel !== "*") storLast = ss.dataset.storsel!;
    for (const id of ids) if (ss.checked) storSel.add(id); else storSel.delete(id);
    setRegion("stor", storageBody()); return true;
  }
  const sb = t.closest<HTMLElement>("[data-stor],[data-arch-open],[data-arch-del]");
  if (sb && !sb.closest("dialog")) {
    const op = sb.dataset.stor;
    if (op === "export") storExport(); else if (op === "trim") trimDialog("trim"); else if (op === "delete") trimDialog("delete"); else if (op === "import") chatImportDialog(); else if (op === "policy") policyDialog();
    else if (sb.dataset.archOpen) archiveDialog(sb.dataset.archOpen);
    else if (sb.dataset.archDel) { const x = B.chatStore.archives.find((y) => y.id === sb.dataset.archDel); if (x) confirmDialog("Remove this archive?", `<p>The imported copy of ${esc(x.agent)}'s chat leaves this page. Your exported file isn't touched.</p>`, "Remove", () => B.removeArchive(x.id)); }
    return true;
  }
  return false;
}
