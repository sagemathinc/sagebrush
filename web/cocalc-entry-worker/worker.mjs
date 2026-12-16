// The per-project entry's server (plan "Sagebrush inside a cocalc.ai project", v3.24 sections 0 and 2; O14):
// https://p-<k>.sagebrushusercontent.com/ (staging and the dev site: .dev) serves the cocalc entry build (web/dist-cocalc, written by
// web/cocalc-entry.mts) and nothing else. <k> = base32(sha256(project_id))[:26], lower case: one origin per project, so
// one project's page can never read another's drafts (plan section S, "One origin per project").
//
// The files and their headers are the assets binding's: Workers static assets apply the build's _headers (the single
// source of COOP, COEP, CSP and frame-ancestors) and answer 404 for a path not in the build (not_found_handling
// "none": a left-out page such as /agents/ never falls back to index.html). This script adds nothing to a response;
// it only refuses a host that isn't a project origin, and a method that isn't GET or HEAD, before the assets see it.
// The content root, not sagebrush.space (ruled Dec 7 2026): no Sagebrush UI session is same-site with a project page.
// The conditions it holds to: the entry sets and relies on no cookies; no state-changing endpoint is ever served on a
// p- host (GET and HEAD only, here); p-<26 base32> names are reserved on the root; postMessage checks origins exactly.
// The root's other hosts (files, run, render) are not this Worker's: each that serves has an exact route, which wins
// over this one's wildcard; any name but p-<k> that reaches this Worker is a 404.

export const HOST_RE = /^p-[a-z2-7]{26}\.sagebrushusercontent\.(com|dev)$/;

const refuse = (status, text) => new Response(text, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.protocol !== "https:" || !HOST_RE.test(url.hostname) || url.port !== "") return refuse(404, "not found");
    if (request.method !== "GET" && request.method !== "HEAD") return refuse(405, "method not allowed");
    return env.ASSETS.fetch(request);
  },
};
