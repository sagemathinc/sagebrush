// "What changed": the site's deploys, newest first, each with its time and the pull requests merged since the one
// before, from /deploys.json (written at deploy time; format sagebrush-deploys-1).  The page /changes is rendered by
// the site's Worker (handleChanges): plain HTML, readable on a phone and without JavaScript, its times in UTC until
// a few lines of script show them in the reader's own time.  The pages' version stamp (web/version.ts) says when the
// build it shows was deployed, and links here.
//
//   changesPage(deploys)        -> the page's HTML;  handleChanges(request, load) -> GET /changes, or null

import { parseDeploys, type Deploy } from "./deploys.ts";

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
.home{font-size:.95rem}`;

// (each time in the reader's own time zone, its UTC kept as the title; without script, UTC stays)
const SCRIPT = `for(const t of document.querySelectorAll("time[datetime]")){const d=new Date(t.dateTime);if(!isNaN(d))t.textContent=d.toLocaleString(undefined,{dateStyle:"medium",timeStyle:"short"}),t.title=t.dateTime}`;

const utc = (at: string) => `${at.slice(0, 10)} ${at.slice(11, 16)} UTC`;

/** The page: each deploy, newest first, with its time, where it went (dev or prod), its release n, and the pull
 * requests merged since the deploy before it, each its title linked to it. */
export function changesPage(deploys: Deploy[] | null): string {
  const body = deploys === null
    ? `<p class=none>The list of deploys isn't available right now.</p>`
    : !deploys.length
      ? `<p class=none>No deploys recorded yet.</p>`
      : deploys.map((d) => {
        const head = `<h2><time datetime="${esc(d.at)}">${esc(utc(d.at))}</time><span class=chip>${d.env}</span><span class=chip>n${d.n}</span>${d.run ? `<a class=chip href="${esc(d.run)}">run</a>` : ""}</h2>`;
        const list = d.prs.length
          ? `<ul>${d.prs.map((p) => `<li><a href="${esc(p.url)}">${esc(p.title)}</a> <span class=num>#${p.number}</span></li>`).join("")}</ul>`
          : `<p class=none>${d.previous_core === null ? "The first deploy recorded." : "No pull requests merged since the deploy before."}</p>`;
        return `<section class=dep>${head}${list}</section>`;
      }).join("\n");
  return `<!doctype html>
<html lang=en>
<meta charset=utf-8>
<meta name=viewport content="width=device-width, initial-scale=1">
<title>What changed · Sagebrush</title>
<style>${STYLE}</style>
<main>
<p class=home><a href="/">Sagebrush</a></p>
<h1>What changed</h1>
<p class=sub>Each deploy of this site, newest first, with the pull requests merged since the deploy before it.</p>
${body}
</main>
<script>${SCRIPT}</script>
</html>
`;
}

async function sha256b64(s: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  let bin = "";
  for (const b of h) bin += String.fromCharCode(b);
  return btoa(bin);
}

/** GET (or HEAD) /changes and /changes/: the page, from load() (the site's /deploys.json); null for any other request.
 * A missing or malformed file gives the page saying the list isn't available, never an error. */
export async function handleChanges(request: Request, load: () => Promise<Response | null>): Promise<Response | null> {
  const url = new URL(request.url);
  if ((url.pathname !== "/changes" && url.pathname !== "/changes/") || (request.method !== "GET" && request.method !== "HEAD")) return null;
  let deploys: Deploy[] | null = null;
  try {
    const r = await load();
    if (r && r.ok) deploys = parseDeploys(await r.json());
  } catch {
    deploys = null;
  }
  const csp = `default-src 'none'; style-src 'sha256-${await sha256b64(STYLE)}'; script-src 'sha256-${await sha256b64(SCRIPT)}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
  return new Response(request.method === "HEAD" ? null : changesPage(deploys), {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": csp, "x-content-type-options": "nosniff" },
  });
}
