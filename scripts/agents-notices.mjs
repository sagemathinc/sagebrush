// The Agents page's notices have a section of their own in the package's notices file
// (packages/sagebrush/THIRD-PARTY-NOTICES.txt, served as /THIRD-PARTY-NOTICES.txt), written last
// (scripts/third-party-notices.mjs).
export const AGENTS_NOTICES = "== JavaScript packages only the Agents page loads";
// (a package in web/js-dependencies.json only the Agents page's own chunks contain: web/build.ts names each of them
// "the Agents page's ...")
export const agentsOnly = (d) => Array.isArray(d.in) && d.in.length > 0 && d.in.every((w) => w.startsWith("the Agents page's "));
