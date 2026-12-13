// ---- artifacts: a list (an agent's, or every agent's) and the viewer, opened from a turn's card or a row
import { openArtifactViewer, artifactBody, type ArtRef } from "../artifacts";
import { md as richMd } from "../editor";
import { artifactIcon, artifactLabel } from "../../../workspace/agent-chat/view";
import { B, esc, ta, setRegion, regions } from "../shell";
let artQ = "", artViewer: { refresh(): void } | null = null;
export function artList(rows: ArtRef[], withAgent: boolean) {
  return `<div class="artlist">${rows.map((r) => `<div class="art-row" data-artopen="${esc(r.agent)}:${esc(r.a.id)}"><span class="ai">${artifactIcon(r.a)}</span><div class="grow"><b>${esc(r.a.title)}</b><div class="muted small">${artifactLabel(r.a)}${r.a.path ? ` · <code>${esc(r.a.path)}</code>` : ""}${withAgent ? ` · ${esc(r.agentName)}` : ""}${r.versions.length > 1 ? ` · ${r.versions.length} versions` : ""}</div></div><span class="muted small">${r.updated ? ta(r.updated) : ""}</span></div>`).join("") || `<div class="muted pad">No artifacts yet: agents make them as they work (a plan, a report, changes).</div>`}</div>`;
}
export function artifactsView() {
  return `<main class="page wide"><h1>Artifacts</h1><p class="muted">Documents, code and changes your agents made in their turns, newest change first. Open one to read it, see its versions and what changed, copy or download it.</p>
    <div class="row controls"><input id="artq" type="search" placeholder="Filter: title, agent, path, kind" value="${esc(artQ)}" autocomplete="off"></div><div data-region="arts"></div></main>`;
}
export function openArtifact(agent: string, id: string) {
  artViewer = openArtifactViewer({ agent, list: () => B.artifactsOf(agent), open: id, md: richMd, timeago: ta, onClose: () => { artViewer = null; } });
}
window.addEventListener("pilot:open-artifact", (e) => { const d = (e as CustomEvent).detail ?? {}; if (d.agent && d.id) openArtifact(d.agent, d.id); });
void artifactBody;
const arts = () => artList(B.allArtifacts().filter((r) => !artQ || `${r.a.title} ${r.agentName} ${r.a.path ?? ""} ${r.a.kind}`.toLowerCase().includes(artQ.toLowerCase())), true);
regions({ arts });
/** an open viewer follows the backend: app.ts calls this on every change */
export function refreshViewer() { artViewer?.refresh(); }
/** a row's click, asked by app.ts's delegated listener: true when handled */
export function click(t: HTMLElement): boolean {
  const ao = t.closest<HTMLElement>("[data-artopen]");
  if (ao) { const [agent, ...rest] = ao.dataset.artopen!.split(":"); openArtifact(agent, rest.join(":")); return true; }
  return false;
}
export function input(t: HTMLInputElement): boolean {
  if (t.id !== "artq") return false;
  artQ = t.value; setRegion("arts", arts()); return true;
}
