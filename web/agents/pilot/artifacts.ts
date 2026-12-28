// Artifacts (William, Nov 30: "we want them in sagebrush autonomous agents too"): what an agent makes in a turn, a
// document, code or changes, shown as a card in the turn (the Agents page's own, view.ts) and opened here: the
// artifact drawn as it is (Markdown rendered, code, a diff), every version the agent made of it, what changed since
// the one before, Copy and Download, and the other artifacts of the same agent beside it.
import type { Artifact } from "../../workspace/agent-chat/events";
import { downloadName } from "../../workspace/download-name";
import { artifactIcon, artifactLabel, diffHtml } from "../../workspace/agent-chat/view";

export type ArtVersion = { at: number; turn: string; title: string; body: string };
export type ArtRef = { agent: string; agentName: string; a: Artifact; versions: ArtVersion[]; updated: number };
const esc = (s: string) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** a unified diff (the body of a "diff" artifact) with its added and removed lines coloured */
function unified(body: string) {
  return `<div class="diff">${body.split("\n").map((l) => `<div class="dl ${l.startsWith("+") && !l.startsWith("+++") ? "add" : l.startsWith("-") && !l.startsWith("---") ? "del" : l.startsWith("@@") ? "note" : ""}">${esc(l) || " "}</div>`).join("")}</div>`;
}
export function artifactBody(a: { kind: string; body: string; lang?: string }, md: (s: string) => string) {
  if (a.kind === "markdown") return `<div class="art-doc board-text">${md(a.body)}</div>`;
  if (a.kind === "diff") return unified(a.body);
  return `<pre class="art-code"><code${a.lang ? ` data-lang="${esc(a.lang)}"` : ""}>${esc(a.body)}</code></pre>`;
}

/** The viewer: a large sheet over the page; `list` is the agent's artifacts (the tabs), `open` the one shown */
export function openArtifactViewer(o: { agent?: string; list: () => ArtRef[]; open: string; md: (s: string) => string; timeago: (t: number) => string; onClose?: () => void }) {
  document.querySelector("dialog.artv")?.remove();
  const d = document.createElement("dialog");
  d.className = "artv";
  if (o.agent) d.dataset.agent = o.agent; // (whose composer a quote from it goes to)
  let cur = o.open, ver = -1, compare = false, full = false;
  const draw = () => {
    const list = o.list(), r = list.find((x) => x.a.id === cur) ?? list[0]; if (!r) return d.close();
    const vs = r.versions, k = ver < 0 || ver >= vs.length ? vs.length - 1 : ver, v = vs[k] ?? { body: r.a.body, title: r.a.title, at: r.updated, turn: "" }, prev = vs[k - 1];
    d.innerHTML = `<div class="artv-head"><div class="artv-tabs">${list.map((x) => `<button type="button" class="${x.a.id === r.a.id ? "on" : ""}" data-art="${esc(x.a.id)}" title="${esc(x.a.title)}">${artifactIcon(x.a)} ${esc(x.a.title)}</button>`).join("")}</div>
        <button type="button" class="small" data-artv="full">${full ? "Exit full screen" : "Full screen"}</button><button type="button" class="x" data-artv="close" aria-label="Close">✕</button></div>
      <div class="artv-bar"><b>${esc(v.title)}</b><span class="muted">${artifactLabel(r.a)}${r.a.path ? ` · <code>${esc(r.a.path)}</code>` : ""} · by ${esc(r.agentName)} · ${o.timeago(v.at)}</span><span class="spacer"></span>
        ${vs.length > 1 ? `<button type="button" class="small" data-artv="older" ${k <= 0 ? "disabled" : ""}>◀</button><span class="muted">version ${k + 1} of ${vs.length}</span><button type="button" class="small" data-artv="newer" ${k >= vs.length - 1 ? "disabled" : ""}>▶</button>
        <label class="check muted"><input type="checkbox" data-artv="compare" ${compare ? "checked" : ""} ${prev ? "" : "disabled"}> changes since version ${k}</label>` : ""}
        <button type="button" class="small" data-artv="copy">Copy</button><button type="button" class="small" data-artv="download">Download</button></div>
      <div class="artv-body">${compare && prev ? diffHtml(prev.body, v.body) : artifactBody({ ...r.a, body: v.body }, o.md)}</div>`;
    d.classList.toggle("full", full);
  };
  d.addEventListener("click", (ev) => {
    const t = ev.target as HTMLElement, tab = t.closest<HTMLElement>("[data-art]");
    if (tab) { cur = tab.dataset.art!; ver = -1; compare = false; return draw(); }
    const b = t.closest<HTMLElement>("[data-artv]"); if (!b) { if (t === d) d.close(); return; }
    const r = o.list().find((x) => x.a.id === cur)!, vs = r.versions, k = ver < 0 ? vs.length - 1 : ver, body = vs[k]?.body ?? r.a.body;
    const what = b.dataset.artv;
    if (what === "close") d.close();
    else if (what === "full") { full = !full; draw(); }
    else if (what === "older") { ver = Math.max(0, k - 1); draw(); }
    else if (what === "newer") { ver = Math.min(vs.length - 1, k + 1); if (ver === vs.length - 1) ver = -1; draw(); }
    else if (what === "compare") { compare = (b as HTMLInputElement).checked; draw(); }
    else if (what === "copy") { void navigator.clipboard?.writeText(body).then(() => { b.textContent = "Copied"; setTimeout(() => (b.textContent = "Copy"), 1200); }); }
    else if (what === "download") {
      const name = (r.a.path?.split("/").pop() || r.a.title.replace(/[^\w.-]+/g, "-")) + (r.a.path ? "" : r.a.kind === "markdown" ? ".md" : r.a.kind === "diff" ? ".diff" : ".txt");
      const u = URL.createObjectURL(new Blob([body], { type: "text/plain" }));
      Object.assign(document.createElement("a"), { href: u, download: downloadName(name) }).click(); setTimeout(() => URL.revokeObjectURL(u), 1000);
    }
  });
  d.addEventListener("keydown", (ev) => { if (ev.key === "Escape") d.close(); });
  d.addEventListener("close", () => { d.remove(); o.onClose?.(); });
  document.body.append(d);
  draw();
  d.showModal();
  // (redrawn only when an artifact changed: a new version, a new artifact; reading it is never disturbed otherwise)
  const sig = () => o.list().map((x) => `${x.a.id}:${x.versions.length}`).join(",");
  let last = sig();
  return { refresh: () => { if (!d.isConnected) return; const now = sig(); if (now !== last) { last = now; const sc = d.querySelector(".artv-body")?.scrollTop ?? 0; draw(); const b = d.querySelector(".artv-body"); if (b) b.scrollTop = sc; } } };
}

export const ARTIFACT_CSS = `
dialog.artv { width: min(1100px, 92vw); height: 86vh; padding: 0; border: 1px solid var(--line); border-radius: 12px; display: flex; flex-direction: column; }
dialog.artv:not([open]) { display: none; }
dialog.artv.full { width: 100vw; height: 100vh; max-width: 100vw; max-height: 100vh; border-radius: 0; }
.artv-head { display: flex; align-items: center; gap: 6px; padding: 6px 10px; border-bottom: 1px solid var(--line); }
.artv-tabs { display: flex; gap: 2px; overflow-x: auto; flex: 1; min-width: 0; }
.artv-tabs button { border: 0; border-bottom: 2px solid transparent; border-radius: 0; background: none; white-space: nowrap; padding: 6px 10px; font-size: 13px; max-width: 260px; overflow: hidden; text-overflow: ellipsis; }
.artv-tabs button.on { border-bottom-color: var(--acc); color: var(--acc); }
.artv-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; padding: 8px 16px; border-bottom: 1px solid var(--line); font-size: 13px; }
.artv-body { flex: 1; overflow: auto; padding: 14px 20px; }
.art-doc { max-width: 820px; }
.art-doc table { border-collapse: collapse; } .art-doc td, .art-doc th { border: 1px solid var(--line); padding: 3px 8px; }
.art-code { font: 13px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; background: #faf9f5; border: 1px solid var(--line); border-radius: 8px; padding: 10px 12px; overflow: auto; margin: 0; }
.artifact-card { display: flex; gap: 10px; align-items: center; text-align: left; border: 1px solid var(--line); background: #fff; border-radius: 10px; padding: 8px 12px; margin: 6px 0; cursor: pointer; font: inherit; }
.artifact-card:hover { border-color: var(--acc); }
.artifact-card small { display: block; color: var(--muted); font-size: 12px; }
.artifact-card .ai { font-size: 18px; }
.artlist .art-row { display: flex; gap: 10px; align-items: center; padding: 8px 10px; border-bottom: 1px solid #f0eee8; cursor: pointer; }
.artlist .art-row:hover { background: #f7f6f2; }
`;
