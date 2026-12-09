// "What changed": the site's deploys, newest first, each with its time and the changes it brought, from /deploys.json
// (written at deploy time; format sagebrush-deploys-1).  Each change is its note for readers (scripts/change-notes:
// a headline, a summary, its tags; for users, or internal), or "Description coming" while its note is written; a
// pull request's own title is never shown.  The page /changes is rendered by the site's Worker (handleChanges):
// plain HTML, readable on a phone and without JavaScript, its times in UTC until a few lines of script show them in
// the reader's own time.  ?tag=python&tag=fix shows only the changes with every tag chosen; the internal changes
// are folded into "and N internal changes" unless ?internal=1.  /changes.json is the same list as JSON, for
// programs and agents.  The pages' version stamp (web/version.ts) says when the build it shows was deployed, and
// links here.
//
//   changesPage(deploys, view)       -> the page's HTML;  changesJson(deploys, view) -> /changes.json's object
//   handleChanges(request, load)     -> GET /changes or /changes.json, or null

import { parseDeploys, type Deploy, type DeployPr } from "./deploys.ts";

/** What the reader chose: the tags every change shown must have, and whether internal changes are listed. */
export interface View {
  tags: string[];
  internal: boolean;
}

const ALL: View = { tags: [], internal: false };

/** The view a URL asks for: ?tag= (repeated, or comma separated; at most 8, each a tag's shape) and ?internal=1. */
export function viewOf(url: URL): View {
  const tags = [...new Set(url.searchParams.getAll("tag").flatMap((t) => t.split(",")).map((t) => t.trim().toLowerCase()).filter((t) => /^[a-z][a-z0-9-]{0,23}$/.test(t)))].slice(0, 8); // (MAX_TAGS)
  return { tags, internal: url.searchParams.get("internal") === "1" };
}

/** A change shown under the view: with a note having every tag chosen (none chosen: every change, a pending one too). */
const matches = (p: DeployPr, v: View) => (v.tags.length ? !!p.note && v.tags.every((t) => p.note!.tags.includes(t)) : true);

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const STYLE = `:root{color-scheme:light dark;--fg:#1f2421;--mute:#5d665f;--line:#e2e2da;--link:#2f6b3a;--chip:#eef2ea}
@media (prefers-color-scheme:dark){:root{--fg:#e6e8e3;--mute:#a3aba4;--line:#363c37;--link:#8fc79b;--chip:#262b27}}
body{margin:0;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--fg);background:Canvas}
main{max-width:46rem;margin:0 auto;padding:1.25rem 1rem 3rem}
h1{font-size:1.6rem;margin:.2rem 0 .3rem}
.sub{color:var(--mute);margin:0 0 1.5rem}
.dep{border-top:1px solid var(--line);padding:.9rem 0}
h2{font-size:1.05rem;margin:0 0 .4rem;display:flex;flex-wrap:wrap;gap:.4rem .6rem;align-items:baseline}
.chip{font-size:.8rem;font-weight:500;background:var(--chip);border-radius:999px;padding:.05rem .55rem;color:var(--mute)}
ul{margin:0;padding-left:1.2rem}
li{margin:.25rem 0;overflow-wrap:anywhere}
a{color:var(--link)}
.num{color:var(--mute);font-size:.9em;white-space:nowrap}
.none{color:var(--mute);margin:0}
.home{font-size:.95rem}
a.chip{text-decoration:none;color:var(--link)}
a.chip.on{background:var(--link);color:Canvas}
.chip.off{opacity:.6}
.filters{display:flex;flex-wrap:wrap;gap:.35rem;margin:0 0 .6rem}
.opts{font-size:.9rem;color:var(--mute);margin:0 0 1rem}
li strong{font-weight:600}
.sum{display:block;color:var(--fg)}
.tags{display:inline-flex;flex-wrap:wrap;gap:.3rem;margin-right:.4rem}
.tags .chip{font-size:.75rem}
.coming{color:var(--mute);font-style:italic}
li.internal strong{font-weight:500;color:var(--mute)}
.more{margin:.3rem 0 0;color:var(--mute);font-size:.95rem}
.clear{font-size:.85rem;align-self:center}`;

// (each time in the reader's own time zone, its UTC kept as the title; without script, UTC stays)
const SCRIPT = `for(const t of document.querySelectorAll("time[datetime]")){const d=new Date(t.dateTime);if(!isNaN(d))t.textContent=d.toLocaleString(undefined,{dateStyle:"medium",timeStyle:"short"}),t.title=t.dateTime}`;

const utc = (at: string) => `${at.slice(0, 10)} ${at.slice(11, 16)} UTC`;

/** A link to the page under another view. */
function href(v: View): string {
  const q = new URLSearchParams();
  for (const t of v.tags) q.append("tag", t);
  if (v.internal) q.set("internal", "1");
  const s = q.toString();
  return "/changes" + (s ? "?" + s : "");
}

const MAX_TAGS = 8;

/** A tag's chip: chosen, a link that removes it (said in its label, a link having no pressed state); else a link
 * that adds it, or, with MAX_TAGS chosen already, plain text saying so. */
const tagChip = (t: string, v: View) => {
  const on = v.tags.includes(t);
  if (on) return `<a class="chip tag on" href="${esc(href({ ...v, tags: v.tags.filter((x) => x !== t) }))}" aria-label="${esc(t)}, chosen: remove this filter">${esc(t)}</a>`;
  if (v.tags.length >= MAX_TAGS) return `<span class="chip tag off" title="At most ${MAX_TAGS} tags at once">${esc(t)}</span>`;
  return `<a class="chip tag" href="${esc(href({ ...v, tags: [...v.tags, t] }))}" title="Only changes tagged ${esc(t)}">${esc(t)}</a>`;
};

/** Each deploy's section id, for links back to it: its release, where it went and when (a redeploy of the same
 * release is its own deploy), unique on the page (a second deploy of the same instant gets -2, and so on). */
function anchors(deploys: Deploy[]): Map<Deploy, string> {
  const out = new Map<Deploy, string>(), seen = new Map<string, number>();
  for (const d of deploys) {
    const base = `d${d.n}-${d.env}-${d.at.slice(0, 19).replace(/[-:]/g, "")}`;
    const k = (seen.get(base) ?? 0) + 1;
    seen.set(base, k);
    out.set(d, k === 1 ? base : `${base}-${k}`);
  }
  return out;
}

const num = (p: DeployPr) => `<a class=num href="${esc(p.url)}">#${p.number}</a>`;

function item(p: DeployPr, v: View): string {
  if (!p.note) return `<li class=pending><span class=coming>Description coming</span> ${num(p)}</li>`;
  const n = p.note;
  const tags = n.tags.filter((t) => t !== "internal").map((t) => tagChip(t, v)).join("");
  return `<li${n.audience === "internal" ? " class=internal" : ""}><strong>${esc(n.headline)}</strong>${n.summary ? ` <span class=sum>${esc(n.summary)}</span>` : ""} <span class=tags>${tags}</span>${num(p)}</li>`;
}

/** The page: each deploy, newest first, with its time, where it went (dev or prod), its release n, and the changes
 * it brought under the reader's view (deploys with none of them left out while a tag is chosen). */
export function changesPage(deploys: Deploy[] | null, v: View = ALL): string {
  const all = deploys ?? [];
  // (the tags in use, most used first, for the chips at the top)
  const counts = new Map<string, number>();
  for (const d of all) for (const p of d.prs) for (const t of p.note?.tags ?? []) if (t !== "internal") counts.set(t, (counts.get(t) ?? 0) + 1);
  const used = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t]) => t);
  for (const t of v.tags) if (!used.includes(t)) used.push(t);
  const filters = used.length ? `<nav class=filters aria-label="Filter by tag">${used.map((t) => tagChip(t, v)).join("")}${v.tags.length ? ` <a class=clear href="${esc(href({ ...v, tags: [] }))}">Show all</a>` : ""}</nav>` : "";
  let shown = 0;
  const ids = anchors(all);
  const anchor = (d: Deploy) => ids.get(d)!;
  const sections = all.map((d) => {
    const prs = d.prs.filter((p) => matches(p, v));
    if (v.tags.length && !prs.length) return "";
    shown++;
    const head = `<h2><time datetime="${esc(d.at)}">${esc(utc(d.at))}</time><span class=chip>${d.env}</span><span class=chip>n${d.n}</span>${d.run ? `<a class=chip href="${esc(d.run)}">run</a>` : ""}</h2>`;
    const internal = prs.filter((p) => p.note?.audience === "internal");
    const listed = v.internal || v.tags.includes("internal") ? prs : prs.filter((p) => p.note?.audience !== "internal");
    const list = listed.length ? `<ul>${listed.map((p) => item(p, v)).join("")}</ul>` : "";
    // (the fold's link opens the page at this deploy, its internal changes listed)
    const more = internal.length && listed.length < prs.length
      ? `<p class=more>${listed.length ? "and " : ""}<a href="${esc(href({ ...v, internal: true }) + "#" + anchor(d))}">${internal.length} internal change${internal.length === 1 ? "" : "s"}</a></p>` : "";
    const none = !prs.length ? `<p class=none>${d.previous_core === null ? "The first deploy recorded." : "No changes since the deploy before."}</p>` : "";
    return `<section class=dep id="${anchor(d)}">${head}${list}${more}${none}</section>`;
  }).filter(Boolean).join("\n");
  const body = deploys === null
    ? `<p class=none>The list of deploys isn't available right now.</p>`
    : !deploys.length
      ? `<p class=none>No deploys recorded yet.</p>`
      : !shown ? `<p class=none>No changes have ${v.tags.length === 1 ? "that tag" : "all of those tags"} yet.</p>` : sections;
  // (no toggle while the internal tag is chosen: its changes are the ones listed)
  const toggleLink = v.tags.includes("internal") ? "" : (v.internal ? `<a href="${esc(href({ ...v, internal: false }))}">Hide internal changes</a>` : `<a href="${esc(href({ ...v, internal: true }))}">Show internal changes</a>`) + " · ";
  const toggle = deploys?.length ? `<p class=opts>${toggleLink}<a href="${esc(href(v).replace("/changes", "/changes.json"))}">This list as JSON</a></p>` : "";
  return `<!doctype html>
<html lang=en>
<meta charset=utf-8>
<meta name=viewport content="width=device-width, initial-scale=1">
<title>What changed · Sagebrush</title>
<link rel=alternate type="application/json" href="/changes.json" title="What changed, as JSON">
<style>${STYLE}</style>
<main>
<p class=home><a href="/">Sagebrush</a></p>
<h1>What changed</h1>
<p class=sub>Each deploy of this site, newest first, with what it changed. Choose tags to see only those changes.</p>
${filters}${toggle}
${body}
</main>
<script>${SCRIPT}</script>
</html>
`;
}

/** /changes.json: the deploys, newest first, and their changes under the view's tags (every change, internal ones
 * too, each with its audience): {format: "sagebrush-changes-1", tags, deploys: [{at, env, n, core, changes: [{number,
 * url, merged_at, status: "done", headline, summary, tags, audience} | {number, url, merged_at, status: "pending"}]}]}. */
export function changesJson(deploys: Deploy[], v: View = ALL) {
  return {
    format: "sagebrush-changes-1",
    tags: v.tags,
    deploys: deploys.map((d) => ({ at: d.at, env: d.env, n: d.n, core: d.core, changes: d.prs.filter((p) => matches(p, v)).map((p) => (p.note
      ? { number: p.number, url: p.url, merged_at: p.merged_at, status: "done", ...p.note }
      : { number: p.number, url: p.url, merged_at: p.merged_at, status: "pending" })) }))
      .filter((d) => !v.tags.length || d.changes.length),
  };
}

async function sha256b64(s: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  let bin = "";
  for (const b of h) bin += String.fromCharCode(b);
  return btoa(bin);
}

/** GET (or HEAD) /changes, /changes/ and /changes.json: the page, or the list as JSON, from load() (the site's
 * /deploys.json); null for any other request.  A missing or malformed file gives the page saying the list isn't
 * available (the JSON: a 503), never an error. */
export async function handleChanges(request: Request, load: () => Promise<Response | null>): Promise<Response | null> {
  const url = new URL(request.url);
  const json = url.pathname === "/changes.json";
  if ((!json && url.pathname !== "/changes" && url.pathname !== "/changes/") || (request.method !== "GET" && request.method !== "HEAD")) return null;
  let deploys: Deploy[] | null = null;
  try {
    const r = await load();
    if (r && r.ok) deploys = parseDeploys(await r.json());
  } catch {
    deploys = null;
  }
  const v = viewOf(url);
  if (json) {
    const body = deploys === null ? JSON.stringify({ error: "The list of deploys isn't available right now." }) : JSON.stringify(changesJson(deploys, v), null, 1) + "\n";
    return new Response(request.method === "HEAD" ? null : body, {
      status: deploys === null ? 503 : 200,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "access-control-allow-origin": "*", "x-content-type-options": "nosniff" },
    });
  }
  const csp = `default-src 'none'; style-src 'sha256-${await sha256b64(STYLE)}'; script-src 'sha256-${await sha256b64(SCRIPT)}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
  return new Response(request.method === "HEAD" ? null : changesPage(deploys, v), {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": csp, "x-content-type-options": "nosniff" },
  });
}
