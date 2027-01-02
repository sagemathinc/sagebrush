// "Artifacts in this chat": what the chat has made or opened, closed tabs included, the newest first. The pinned before all; those archived behind
// one line at the end; two of one name say where they are. A row's … pins or archives it, the list's … selects several.
import type { Artifact, Thread } from "../../workspace/agent-chat/events";
import { when } from "../../workspace/agent-chat/reader";
import { artifactIconName, artifactLabel } from "../../workspace/agent-chat/view";
import { HOSTS_FORGOTTEN } from "../../workspace/hostlink/sign-out";
import { icon } from "../../workspace/icons";
import { locations } from "../../workspace/locations";
import { archive, markOf, pin } from "./art-marks";
import { newestFirst } from "./art-times";
import { toast } from "./dom";
import { atHost, oldForm } from "./location-file";
import { menuKeys } from "./sidebar";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const plain = (html: string) => html.replace(/&[a-z]+;|&#\d+;/g, "");
/** The folders that tell files of one name apart. */
export function foldersOf(l: Artifact[]): Map<string, string> {
  const named = new Map<string, Artifact[]>(), out = new Map<string, string>(), places = new Map(locations().map((x) => [x.id, x.label]));
  for (const a of l) named.set(a.title, [...(named.get(a.title) ?? []), a]);
  for (const same of named.values()) {
    if (same.length < 2) continue;
    const dir = (a: Artifact) => { const p = a.path ?? a.file ?? ""; return p.includes("/") ? p.slice(0, p.lastIndexOf("/")) || "/" : ""; }, at = (a: Artifact) => a.location ?? "browser";
    const several = new Set(same.map(at)).size > 1;
    for (const a of same) { const w = [several ? places.get(at(a)) ?? "" : "", dir(a)].filter(Boolean).join(" · "); if (w) out.set(a.id, w); }
  }
  return out;
}

export type ArtList = { shown: string | null; closed: Set<string>; open: (id: string) => void; /** what the header counts may be another number now */ marked: () => void };
export function artList(t: Thread, o: ArtList) {
  const dlg = el("dialog", { className: "arts-dlg" }), list = el("div", { className: "arts-list" }), foot = el("menu");
  dlg.setAttribute("aria-labelledby", "arts-dlg-t");
  let archived = false, picked: Set<string> | null = null, gone = false;
  // (this browser's file, in the form its tab had before: its one tab is the other's; a host's that was forgotten)
  const its = () => t.artifacts.filter((a) => !(oldForm(a) && t.artifacts.some((b) => b.id === a.path)) && !(gone && atHost(a)));
  const more = el("button", { type: "button", className: "arts-more", title: "More", textContent: "⋯" });
  more.setAttribute("aria-label", "More"); more.setAttribute("aria-haspopup", "menu");
  more.onclick = () => menu(more, [["Select", () => { picked = new Set(); draw(); list.querySelector<HTMLElement>(".arts-item")?.focus(); }]], () => more);
  dlg.append(el("div", { className: "arts-h" }, el("h3", { id: "arts-dlg-t", textContent: "Artifacts in this chat" }), more), list, foot);
  const kept = (ok: boolean) => { if (!ok) toast("This browser has no room left to keep that.", 5000); o.marked(); draw(); };
  const rowOf = (id: string) => list.querySelector<HTMLElement>(`.arts-item[data-art="${CSS.escape(id)}"]`);

  function menu(at: HTMLElement, items: [string, () => void][], back: () => HTMLElement | null) {
    dlg.querySelector(".tmenu")?.remove();
    const m = el("div", { className: "tmenu" });
    m.setAttribute("role", "menu");
    for (const [label, f] of items) { const b = el("button", { type: "button", textContent: label, onclick: () => { m.remove(); f(); } }); b.setAttribute("role", "menuitem"); m.append(b); }
    dlg.append(m);
    const r = at.getBoundingClientRect();
    Object.assign(m.style, { left: `${Math.round(Math.max(4, Math.min(r.right - m.offsetWidth, innerWidth - m.offsetWidth - 6)))}px`, top: `${Math.round(Math.max(4, Math.min(r.bottom + 4, innerHeight - m.offsetHeight - 6)))}px` });
    menuKeys(m, () => back()?.focus({ preventScroll: true }));
  }
  dlg.addEventListener("pointerdown", (e) => { const m = dlg.querySelector(".tmenu"); if (m && !m.contains(e.target as Node)) m.remove(); }, true);

  function row(x: Artifact, where: string | undefined, at: number): HTMLElement {
    const m = markOf(t.id, x), r = el("div", { className: "arts-row" }), b = el("button", { type: "button", className: "arts-item" + (x.id === o.shown ? " on" : "") });
    b.dataset.art = x.id;
    b.toggleAttribute("data-at-host", atHost(x));
    const says = [plain(artifactLabel(x)), m.changed ? "changed" : "", o.closed.has(x.id) ? "closed" : x.id === o.shown ? "shown" : "", when(at)].filter(Boolean).join(" · ");
    const name = el("span", { className: "t", textContent: x.title });
    if (where) name.append(el("span", { className: "arts-dir", textContent: where, title: where }));
    if (picked) {
      // (one row, one press: the tick is drawn, the row says that it's on)
      const on = picked.has(x.id);
      b.setAttribute("role", "checkbox"); b.setAttribute("aria-checked", String(on));
      b.append(el("span", { className: "arts-tick", textContent: on ? "✓" : "" }));
      b.onclick = () => { if (!picked!.delete(x.id)) picked!.add(x.id); draw(); rowOf(x.id)?.focus(); };
    } else b.onclick = () => { dlg.close(); o.open(x.id); };
    b.append(el("span", { className: "ai" }, icon(artifactIconName(x))), name, el("small", { textContent: says }));
    r.append(b);
    if (picked) return r;
    if (!m.archived) {
      const p = el("button", { type: "button", className: "arts-pin", title: m.pinned ? "Unpin" : "Pin" }, icon("pin"));
      p.setAttribute("aria-label", `Pin ${x.title}`); p.setAttribute("aria-pressed", String(m.pinned));
      p.onclick = () => { kept(pin(t.id, x, !m.pinned)); rowOf(x.id)?.parentElement?.querySelector<HTMLElement>(".arts-pin")?.focus(); };
      r.append(p);
    }
    const d = el("button", { type: "button", className: "arts-more", title: "More", textContent: "⋯" });
    d.setAttribute("aria-label", `More for ${x.title}`); d.setAttribute("aria-haspopup", "menu");
    const put = (on: boolean) => { const at = [...list.querySelectorAll<HTMLElement>(".arts-item")], i = at.findIndex((y) => y.dataset.art === x.id), next = (at[i + 1] ?? at[i - 1])?.dataset.art; kept(archive(t.id, [x], on)); ((next && rowOf(next)) || list.querySelector<HTMLElement>("button"))?.focus(); };
    d.onclick = () => menu(d, m.archived ? [["Bring back", () => put(false)]] : [[m.pinned ? "Unpin" : "Pin", () => { kept(pin(t.id, x, !m.pinned)); rowOf(x.id)?.focus(); }], ["Archive", () => put(true)]], () => rowOf(x.id)?.parentElement?.querySelector<HTMLElement>(".arts-more") ?? null);
    r.append(d);
    return r;
  }
  function draw() {
    const dated = newestFirst(t, its()), l = dated.map((x) => x.a), at = new Map(dated.map((x) => [x.a.id, x.at])), dirs = foldersOf(l), marks = new Map(l.map((x) => [x.id, markOf(t.id, x)])), top = list.scrollTop;
    const here = l.filter((x) => !marks.get(x.id)!.archived), away = l.filter((x) => marks.get(x.id)!.archived), changed = away.filter((x) => marks.get(x.id)!.changed).length;
    const order = [...here.filter((x) => marks.get(x.id)!.pinned), ...here.filter((x) => !marks.get(x.id)!.pinned)];
    if (!away.length) archived = false;
    if (picked) for (const id of picked) if (!here.some((x) => x.id === id)) picked.delete(id);
    more.hidden = !!picked || here.length < 2;
    list.replaceChildren(...order.map((x) => row(x, dirs.get(x.id), at.get(x.id)!)));
    if (!l.length) list.append(el("p", { textContent: "Nothing yet: what the agent makes, and the files it opens, show here." }));
    if (away.length && !picked) {
      const b = el("button", { type: "button", className: "arts-away", textContent: archived ? "Hide archived" : `Show ${away.length} archived${changed ? `, ${changed} changed` : ""}` });
      b.setAttribute("aria-expanded", String(archived));
      b.onclick = () => { archived = !archived; draw(); list.querySelector<HTMLElement>(".arts-away")?.focus(); };
      list.append(b, ...(archived ? away.map((x) => row(x, dirs.get(x.id), at.get(x.id)!)) : []));
    }
    list.scrollTop = top;
    if (picked) {
      const n = picked.size, go = el("button", { type: "button", className: "arts-put", textContent: `Archive (${n})`, disabled: !n }), no = el("button", { type: "button", textContent: "Cancel" });
      go.onclick = () => { const chosen = here.filter((x) => picked!.has(x.id)); picked = null; kept(archive(t.id, chosen, true)); list.querySelector<HTMLElement>("button")?.focus(); };
      no.onclick = () => { picked = null; draw(); more.focus(); };
      foot.replaceChildren(no, go);
    } else foot.replaceChildren(el("button", { type: "button", textContent: "Close", onclick: () => dlg.close() }));
  }
  draw();
  // (Escape leaves the selecting first)
  dlg.addEventListener("cancel", (e) => { if (picked) { e.preventDefault(); picked = null; draw(); more.focus(); } });
  // (the hosts forgotten while it's open: their files with them)
  const forgotten = () => { gone = true; draw(); };
  window.addEventListener(HOSTS_FORGOTTEN, forgotten);
  dlg.addEventListener("close", () => { window.removeEventListener(HOSTS_FORGOTTEN, forgotten); dlg.remove(); }, { once: true });
  document.body.append(dlg);
  dlg.showModal();
  // (the first: the list opens at its top)
  list.querySelector<HTMLElement>(".arts-item")?.focus();
  list.scrollTop = 0;
}
