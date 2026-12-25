// The LaTeX editor's group and its absolute ceiling, shared by the site asset budget (scripts/site-asset-budget.mjs,
// its check 4, run where the builds are) and CI (scripts/test-latex-group-budget.mjs, in web-artifacts on the DEV
// build that job makes), so the one cap is measured the one way in both.
// The group: every dist/ file named sagebrush-latex* in a DEV build, except the lazy chunks (each fetched only on its
// own use, each with a line of its own in the budget). Its JS is measured raw and as the sum of each file's own gzip
// (Node's zlib, level 9).
import { readFileSync, statSync } from "node:fs";
import { gzipSync } from "node:zlib";

export const LATEX_LAZY = {
  COMMENTS: "dist/sagebrush-latex-comments.js",
  COMMENTS_DOC: "dist/sagebrush-latex-comments-doc.js",
  AGENT: "dist/sagebrush-latex-agent.js",
  TABLES: "dist/sagebrush-latex-tables.js",
  LENGTHS: "dist/sagebrush-latex-lengths.js",
  TOOLS: "dist/sagebrush-latex-tools.js",
  PRESENT: "dist/sagebrush-latex-present.js",
  DOC: "dist/sagebrush-latex-doc.js",
  BEAMER: "dist/sagebrush-latex-beamer.js",
  ALGORITHMS: "dist/sagebrush-latex-algorithms.js",
  EXAM: "dist/sagebrush-latex-exam.js",
  FIGURES: "dist/sagebrush-latex-figures.js",
  BOXES: "dist/sagebrush-latex-boxes.js",
  MATH: "dist/sagebrush-latex-math.js",
  FRONTMATTER: "dist/sagebrush-latex-frontmatter.js",
  GEOMETRY: "dist/sagebrush-latex-geometry.js",
  JOURNALS: "dist/sagebrush-latex-journals.js",
  LISTS: "dist/sagebrush-latex-lists.js",
  INTERNALS: "dist/sagebrush-latex-internals.js",
  DOCNAMES: "dist/sagebrush-latex-docnames.js",
  NATBIB: "dist/sagebrush-latex-natbib.js",
  PROGRAMMING: "dist/sagebrush-latex-programming.js",
  REFNAMES: "dist/sagebrush-latex-refnames.js",
  SAGESHOW: "dist/sagebrush-latex-sageshow.js",
  PYTHONTEX: "dist/sagebrush-latex-pythontex.js",
  BIB: "dist/sagebrush-latex-bib.js",
  NAMES: "dist/sagebrush-latex-names.js",
  RUN: "dist/sagebrush-latex-run.js",
  INTERACT: "dist/sagebrush-latex-interact.js",
  VIEW: "dist/sagebrush-latex-view.js",
  SHARE: "dist/sagebrush-latex-share.js",
  HL: "dist/sagebrush-latex-hl.js",
};
// The group's ceiling, a long-term limit with headroom, raised rarely and by a ruling (#14607). Each change's growth is
// checked in the size gate instead (scripts/size-measure.mjs: the rows latex/group and latex/group.gzip, measured on
// the base and the merge by the same job, limit 1% of the base with no floor), so ordinary LaTeX changes no longer
// edit this line and two LaTeX branches no longer conflict on it. The per-change history of the old cap (2026-10-29 to
// 2026-12-14, last 348,416 / 119,633: measured + 64 on each landing) lives in those changes' SIZE reviews.
export const LATEX_CAPS = { raw: 400000, gzip: 140000 };
export const gz = (b) => gzipSync(b, { level: 9 }).length;

// Each lazy chunk's own cap (raw, gzip), fetched only on its own use, so outside the group:
export const LATEX_LAZY_CAPS = {
  // (2026-10-29: comments in a lazy chunk of their own, so a document without comments never pays for them)
  COMMENTS: { label: "the LaTeX comments' chunk", raw: 16 * 1024, gzip: 6 * 1024 },
  // (a document's live comments: comments-doc.ts and the format's core, comments-core.mjs, fetched only when a .tex has
  //  a comments file or someone comments in it. 16 KiB gzip, was 14: Oct 31, for the shared pass
  //  in the comments' core, measured 35,707 / 14,289 at master 7ff6d103 -> 39,564 / 15,774 at its head; it holds only
  //  with the pass's measured benefit on VM3)
  //  41,864 / 16,405: Dec 10, audit B1312's fixes in the core (a write's own registers checked before it is called
  //  saved, the pairs found from the suffix's side, a long span found by its tail, the merge's unknown fields and one
  //  message order): 41,800 / 16,341 measured on the shipped build, + 64; lazy)
  COMMENTS_DOC: { label: "the LaTeX document comments' chunk", raw: 41864, gzip: 16405 },
  // (the agent pairing: web/workspace/agent-ui.ts, the shared module, through web/latex/agent.ts, fetched only to connect
  //  an agent (the Agent button, a ?pair= link, a remembered one). 44 KiB / 15.5 KiB: 2026-11-04, for the
  //  pairing's growth (30.3K -> 43.6K); split notebook-edit and reload/restore behind options with the git-proto
  //  pairing work, then return to 40/14)
  // (45,952 / 16,000: Nov 10 2026 (from 44 / 15.5 KiB): the grant's id, notebook.edit's
  //  hold and the Everything default, which every page's pairing carries; measured 45,870 / 15,879, master 44,935 / 15,593)
  // (47,645 / 16,403: Nov 10 2026 (sha256 21d3849d…): the grant's "May run code" UI and
  //  state every page's pairing carries, its run verbs' hook; measured 47,581 / 16,339 + 64. No run's execution, result,
  //  snapshot or output code may enter this chunk: those are run-holder.ts's and the run chunk's, the notebook page's only)
  // (47,904 / 16,470: renewed for the branch history's three verbs, which every page's pairing routes to the page
  //  that offers branches: their checks and runs are in that page's own module (git-verbs.ts), only their route and a commit's count here.
  //  Its growth measured on the same toolchain, master 5ca91ad8 -> the branch history's head: 47,606 -> 47,865 raw (+259), 16,621 ->
  //  16,688 gzip (+67), added to the cap as it was)
  // (49,666 / 16,943: renewed for Chat here, whose link hooks every page's pairing carries (a socket, agent.ready, the
  //  reply's place and answer, Revoke as the link's drain), the leg itself being the Agents page's own; measured in CI at
  //  97f13a7b (run 43173133995): 49,602 / 16,879, + 64)
  // (50,581 / 17,299: Nov 18 2026, for what an agent creates, which every page's pairing carries: the created record,
  //  told to the page only from its current pairing, and the bar's Open for it (the notebook page opens it in place); the
  //  handover of a bare link stays out of this chunk (pair-handoff.ts, the board and notebook pages' only). Measured
  //  locally on the toolchain CI pins, with the board page's forward merged too: 50,517 / 17,235, + 64)
  // (50,816 / 17,368: Nov 18 2026, for the one check a page asks before a notebook an agent created runs by itself
  //  (AgentPairing.mayRunCreated: the creation's own grant still in force, with May run code and Everything); the run
  //  itself is the notebook page's. Measured locally with the board page's forward merged: 50,752 / 17,304, + 64)
  // (51,193 / 17,561: Nov 19 2026, for workspace_create's description of a notebook's language, mode (python, sage,
  //  matlab or magma, an example each), which the pairing's compiled schema carries. Measured in CI at 1055da1d (run
  //  44462639042): 51,129 / 17,497, + 64)
  // (51,283 / 17,591: Nov 19 2026, a reload record that doesn't prove a reload of its own tab discarded, said as not a
  //  reload (agent-ui.ts). Measured on master 25de21b2 with it: 51,219 / 17,527, + 64)
  // (51,671 / 17,686: Nov 19 2026, for Connect's one field: the agent's link pasted, or its code and port, read by
  //  readConnect, and a code alone told to ask for the link (agent-ui.ts). Measured locally on the toolchain CI pins on
  //  master 35e6a6d0 with this change: 51,607 / 17,622, + 64)
  // (52,033 / 17,878: the two above together, Connect's one field and the languages' description, measured on their
  //  merge (master 25de21b2): 51,969 / 17,814, + 64)
  // (52,123 / 17,908: the reload record above with Connect's one field, measured on their merge (master 0c4267c5):
  //  52,059 / 17,844, + 64)
  // (53,214 / 18,327: Nov 19 2026, the agent's bar docked in the page's own row for it ([data-sbag-slot]), placed again
  //  as the page changes what it shows. Measured locally on the toolchain CI pins on master 25de21b2 with the one-link
  //  change merged: 53,150 / 18,263, + 64)
  // (53,304 / 18,358: Nov 19 2026, the reload record's handling with the agent's bar docked, master 4bcbb434: 53,240 /
  //  18,294 measured, + 64)
  // (53,797 / 18,488: Nov 19 2026, for the bar's offer of a board an agent made ("<agent> made <name> · Open", Open
  //  in a tab of its own, where its code runs), which every page's pairing carries. Measured locally on the toolchain
  //  CI pins, merged with master 4bcbb434 (whose 53,150 / 18,263 it reproduces): 53,733 / 18,424, + 64)
  // (53,887 / 18,520: Nov 19 2026, the reload record's handling on master aadff4d0: 53,823 / 18,456 measured, + 64)
  // (54,145 / 18,691: Nov 19 2026, an answer's entry with its page's address (url, entry-url.ts with
  //  the code page's languages), for the agent to give the person a link. Measured on master 4bcbb434 with it:
  //  54,081 / 18,627, + 64)
  // (54,729 / 18,864: the two above together, the bar's offer of a board an agent made and an answer's entry with its
  //  page's address, measured on their merge (master 3fbaf351): 54,665 / 18,800 (bun 1.4.4, node 24.21.0), + 64)
  // (54,819 / 18,896: Nov 19 2026, the reload record's handling on master 3c4319ba: 54,755 / 18,832 measured, + 64)
  // (54,811 / 18,846: a .tex the agent made runs once by itself in the editor that shows it, the pairing's answer over
  //  the site's channel (agent-pair.ts, agent-made-tex.ts), Nov 19, provisional until the exact-head CI packet: 54,747 /
  //  18,782 measured on the shipped build (bun 1.4.4, node 24.21.0) with master 6614eb38 merged (the agent's bar's row
  //  among it); + 64)
  // (55,409 / 19,025: the two above together, the bar's offer of a board an agent made and a .tex it made running by
  //  itself, measured on their merge (with the embedded mode on master f8b9e013): 55,345 / 18,961 (bun 1.4.4, node
  //  24.21.0), + 64)
  // (56,341 / 19,371: an answer's entry with its page's address and a .tex the agent made running by itself together,
  //  measured on their merge (master 3c4319ba): 56,277 / 19,307 (bun 1.4.4, node 24.21.0), + 64)
  // (56,431 / 19,403: Nov 19 2026, the reload record's handling on master a3f1e30b: 56,367 / 19,339 measured, + 64)
  // (56,961 / 19,577: Nov 20 2026, run.context: a run verb's call carries its chat and turn (agent-pair.ts), measured on the shipped build of the head merged with master d5c49e20: 56,897 / 19,513, + 64)
  // (57,103 / 19,637: Nov 20 2026, chat.resume: the hello's and agent.ready's log instance (agent-pair.ts), measured on the shipped build on master c25e7247: 57,039 / 19,573, + 64)
  // (57,359 / 19,697: Nov 20 2026, edit.turn: a notebook edit carries its turn (agent-pair.ts), measured on the shipped build of the head merged with master 3fbfbcff (chat.resume in): 57,295 / 19,633, + 64)
  // (57,209 / 19,692: Nov 20 2026, a framed page leaves the tab's reload record alone (agent-ui.ts), measured on the shipped build of the head on master 005c7187: 57,145 / 19,628, + 64)
  // (57,465 / 19,751: Nov 20 2026, edit.turn and the framed page's reload record together, measured on the shipped build of the head merged with master 4eac951c: 57,401 / 19,687, + 64)
  // (57,557 / 19,786: Nov 20 2026, egress.turn: the pairing takes it from a hello and the Agents page offers it (agent-pair.ts, agent-ui.ts), measured on the shipped build of the head on master 889aca62: 57,493 / 19,722, + 64)
  // (62,408 / 21,455: Nov 20 2026, the agent's bar as a compact chip with its menu (keyboard, focus kept across updates,
  //  controls only for the pairing shown; agent-ui.ts), measured on the shipped build of the head on master 300519cb with
  //  bun 1.4.4 and node 24.21.0: 62,344 / 21,391, + 64)
  // (63,737 / 21,833: Nov 20 2026, A5 (reconnect): the Connect dialog offers Reconnect or remembered access first, a spent
  //  code said as spent, a same-tab return within 10 min reconnects, another page's record is left alone, and a ?pair= link drops the page's own
  //  (agent-ui.ts, agent-pair.ts), measured on the shipped build of the head on master ddafeb50 with bun 1.4.4 and node
  //  24.21.0: 63,673 / 21,769, + 64)
  // (63,833 / 21,862: Nov 21 2026, A5 review: the pagehide mark scoped to this page's own record, and the page-duration
  //  choice's words (agent-ui.ts, agent-pair.ts), measured on the shipped build of the head on master ddafeb50 with bun
  //  1.4.4 and node 24.21.0: 63,769 / 21,798, + 64)
  // (64,048 / 21,938: Nov 21 2026, Delegate's page requests: the pairing's own() hook that tasks-client.ts sends and
  //  hears through (agent-pair.ts; the client itself is outside this chunk), measured on the shipped build of the head on
  //  master 97da53af with bun 1.4.4 and node 24.21.0: 63,984 / 21,874, + 64; with "delegate.1" in FEATURES (the
  //  hello keeps it): 64,003 / 21,896, under it)
  // (64,345 / 22,064: Nov 21 2026, the Delegate switch (protocol §6.2: the grant's delegate, sent with every grant
  //  change, setDelegate, a kept grant stored without it; agent-pair.ts), measured on the shipped build of the head,
  //  on master c411fca4, bun 1.4.4 and node 24.21.0: 64,281 / 22,000, + 64)
  // (65,566 / 22,526: Nov 22 2026, A1 (#1546): the agent's access as an icon in the composer's footer row, its CSS (a
  //  masked shield and the footer rules) in the pairing's chunk (agent-ui.ts), measured on the shipped build of the head
  //  on master e4c0b8c0 with bun 1.4.4 and node 24.21.0: 65,502 / 22,462, + 64)
  // (68,867 / 23,606: Nov 25 2026, image reads: a raster image's read as an image for an agent that takes one, by its
  //  bytes (isRaster, imageOut, agent-pair.ts), measured on the shipped build of the head merged with master 5fb549fa
  //  with bun 1.4.4 and node 24.21.0: 68,803 / 23,542, + 64)
  // (70,904 / 24,149: 2026-11-27: durable local grant cleanup and superseded reconnect ownership; CI eb19a26c
  //  70840/24085 +64 (#2346; web-artifacts, the shipped build of the head merged with master 2a6ef128, bun 1.4.4))
  // (71,735 / 24,521: Nov 28 2026, notebook images (#1962) merged with master: image-store.ts's helpers and its
  //  owner-folder check, which this chunk carries; measured by CI on the shipped build of the merge 1e35108e (bun 1.4.4):
  //  71,671 / 24,457, + 64; to be read again on the build where the workspace loads the image store lazily)
  // (71,819 / 24,544: Dec 4 2026, board pictures as workspace files (#1964) merged with master f3dfe3e5: the board-pictures
  //  helpers the agent pairing's copy carries; measured on a fresh build of the merge with bun 1.4.4 and node 24.21.0:
  //  71,755 / 24,480, + 64)
  // (71,996 / 24,544: Dec 16 2026, #16907 the Agents page's composer and steering in agent-chat: CI's 71,932 / 24,527 on
  //  train auto-1216-0909, + 64; was 71,819 / 24,544)
  // (71,996 / 24,576: Dec 21 2026, the agent link ignoring a query that carries a host's pairing fields (a review fix in
  //  the page side of host pairing): CI's 71,978 / 24,550; the gzip cap raised by the coordinator's ruling on that PR)
  // (72,448 / 24,788: Dec 23 2026, #9987 Delegate: why it's missing, the remembered choice in the Allow dialog, titles cut
  //  on whole characters (Intl.Segmenter where available) and the pinned Allow and Cancel; measured on a fresh build of the
  //  head merged with master 54f4079c with bun 1.4.4: 72,384 / 24,724, + 64; was 71,996 / 24,576)
  // (72,715 / 24,876: Dec 24 2026, a page kept by the browser as another opens: its pairing let go of as it's left and
  //  taken again as it's shown (agent-pair.ts, agent-ui.ts). Measured on master bb263dc0 with it: 72,651 / 24,812, + 64)
  // (72,894 / 24,943: Dec 25 2026, a host's pairing link pasted into the agent's field is said as that (agent-ui.ts):
  //  72,830 / 24,879 measured on a fresh build merged with master 36ea7e8b, + 64; was 72,715 / 24,876)
  AGENT: { label: "the LaTeX agent pairing's chunk", raw: 72894, gzip: 24943 },
  // (the agent tools' work: web/latex/tools.ts, latex_check's report and latex_render's pictures, on an agent's first call)
  // (16,546 / 6,950: Nov 11 2026: latex_build's own code (build.ts, the
  //  engine driven from a snapshot, and the pages' fit) here, out of the eager group, its shared rules handed in by the
  //  page module rather than bundled again; measured 16,482 / 6,886 on master 4d4225f9, + 64. Was 16 / 6 KiB)
  // (17,335 / 7,231: renewed at the landing merge on master 14279164: 16,494 / 6,881 before it -> 17,271 / 7,167 after,
  //  +777 / +286 inherited from a shared check's and the tools' changes, none of it that change's own code; + 64)
  // (17,758 / 7,432: Nov 25 2026, latex_check naming a problem's \input file (check.ts's inputFileName): 17,694 / 7,368
  //  measured on master 6e3a0f71 with it, + 64)
  // (17,874 / 7,471: Nov 26 2026, latex_check's message for a document past the preview's 16 MiB (check.ts's
  //  "toolong"): 17,810 / 7,407 measured on master 20030715 with it, + 64)
  // (18,035 / 7,547: Dec 2 2026, latex_check's message for a length assigned by \\dimexpr or \\glueexpr ("lengthexpr"):
  //  17,971 / 7,483 measured on master 908c769c with it, + 64)
  // (18,018 / 7,546: Dec 2 2026, latex_check's message for citations past the preview's 4,096 different keys ("cites"):
  //  17,954 / 7,482 measured over master 0f42e0b8 with it, + 64)
  // (18,228 / 7,640: Dec 4 2026, both messages, "cites" and "lengthexpr": 18,164 / 7,576 measured on the merge with
  //  master 20fa7425, + 64)
  // (18,359 / 7,685: Dec 10 2026, latex_check's message for a control sequence KaTeX doesn't know in math ("mathcommand",
  //  #5907): 18,295 / 7,621 measured over master 40059c08's 18,171 / 7,582, + 64)
  // (18,365 / 7,690: Dec 15 2026, that change merged with master after #5734: 18,301 / 7,626 measured on the shipped
  //  build, + 64)
  // (18,552 / 7,734: Dec 13 2026, the TeX Live class names check.ts warns against (#10220): 18,488 / 7,670 measured,
  //  + 64)
  // (18,682 / 7,776: Dec 16 2026, the TeX Live class names check merged with master after #5907 and #5734: 18,618 / 7,712
  //  measured on the shipped build, + 64)
  // (20,871 / 8,719: Dec 14 2026, the source's marks (diags.ts's place, decorate and markers) here, out of the page
  //  module, fetched when a check has a mark (#15468): 20,807 / 8,655 measured, + 64)
  // (21,318 / 8,852: Dec 17 2026, #5837 (the source's marks, diags.ts) merged with master after #10220 and #10779:
  //  21,254 / 8,788 measured on the shipped build, + 64)
  // (22,566 / 9,316: Dec 17 2026, the source marks' styles and their drawing (diags.ts sourceMarks) here too, out of the
  //  page module, to keep the LaTeX group within the +8% line (the coordinator's ruling): +1,248 / +460 measured over the
  //  pin's 21,254 / 8,788 at the same toolchain, so 22,502 / 9,252, + 64; the page module 1,070 / 304 less)
  // (22,566 / 9,306: Dec 18 2026, merged with master after the figures chunk: 22,502 / 9,242 measured, + 64)
  // Dec 20, theorem alert steps in rendered slides (22,557 / 9,265 measured, + 64 each)
  // Dec 20, the local .sty bound fallback's checks merged with master (23,071 / 9,412 measured, + 64 each)
  // Dec 21, #19470 (pages.ts's measurePage and pageSlices) merged with master after #19573 (25,331 / 10,247 measured, + 64 each)
  // (#22072: shipped CI job 157451435565 measured 25,401 raw; TESTS's packaged build measured 10,279 gzip, + 64 each)
  // Dec 22, #21953 (page cuts between text lines, pages.ts) merged with master after #22072 (25,954 raw in CI's size-gate,
  // job 157775502457; 10,526 gzip by Node 24 on the shipped build; + 64 each)
  // (Dec 23 2026: #19379's check lines and #22889's, 26,388 / 10,663 measured + 64)
  // (Dec 23 2026: the boxes' two messages for an option or a library not drawn, 26,515 / 10,709 measured, + 64 each)
  TOOLS: { label: "the LaTeX agent tools' chunk", raw: 26579, gzip: 10773 },
  // (the presenter: web/latex/present.ts with overlay.ts, fetched only when Present is pressed)
  PRESENT: { label: "the LaTeX presenter's chunk", raw: 16 * 1024, gzip: 6 * 1024 },
  // (a published document opened read only, doc.ts: fetched only for a /?tex-doc= link, the articles';
  //  2026-11-05: 3.5 / 1.75 KiB, about 340 / 165 B over its first build's 3,246 / 1,627, as the beamer chunk's margin)
  DOC: { label: "the LaTeX read-only document's chunk", raw: 3.5 * 1024, gzip: 1.75 * 1024 },
  // (beamer's frames, blocks and overlays: engine/beamer.mjs, the worker's, fetched when a document first needs it (the
  //  class beamer, or an overlay command). 2026-11-04: make room for beamer's page furniture by moving
  //  beamer's code out of the group, its own cap line; 8 KiB / 3 KiB: 3,161 / 1,426 moved, and the furniture to come.
  //  8 KiB / 3.5 KiB: Nov 4, beamer's furniture (6,107 / 2,681) plus
  //  the fixes its review required (7,566 / 3,312), about 7.6% room
  //  on each; lazy: no growth for other documents)
  //  12,371 / 5,125: Dec 9, the metropolis theme, \setbeamercolor, the title frame and standout frames (12,307 / 5,061
  //  measured, + 64; lazy: a document without slides never pays for it)
  //  Dec 19, theorem and proof blocks with overlays (13,335 / 5,548 measured, + 64 each)
  // Dec 20, theorem templates, overlay normalization and labels; one step per relative specification (14,508 / 6,038
  //  measured, + 64 each)
  // Dec 22, enumerate's numbers and labels by level, theme and template (#17912; 16,915 / 6,982 measured, + 64 each)
  //  Dec 23, \subtitle's notes, no \thanks mark in the furniture, and each frame's title page and footer with the date of
  //  its own place (14,713 / 6,135 measured, + 64 each)
  //  Dec 23: a box says how wide it is, for the lengths inside (14,785 / 6,162 measured + 64)
  //  Dec 24, a row of columns' overlay and width, with the document's own lengths (17,523 / 7,482 measured, + 64 each)
  //  Dec 25, templates with the counters of the document (20,202 / 8,524 measured + 64); a [template]'s \theenumi
  //  (20,273 / 8,550 measured + 64)
  //  Dec 25, with its columns, moved out of the main group (21,592 / 8,987, then 21,663 / 9,016 measured + 64)
  BEAMER: { label: "the LaTeX beamer chunk", raw: 21727, gzip: 9080 },
  // (The exam class, fetched on first use. Measured 5,823 raw, 2,718 gzip, plus 64 bytes each.)
  EXAM: { label: "the LaTeX exam chunk", raw: 5887, gzip: 2782 },
  // (TikZ's drawing: engine/figures.mjs with tikz.mjs and tikz-plot.mjs, the worker's, fetched when a document has a
  //  tikzpicture (Dec 18 2026: moved out of the worker, whose bundle shrank by the same, 253,263 / 86,239 -> 203,381 /
  //  67,898; 50,855 / 19,320 measured + 64; lazy: a document without pictures never pays for it)
  //  50,991 / 19,423: Dec 18, the Codex review's fixes (a TikzError known by its mark across the bundles): 50,927 /
  //  19,359 measured + 64)
  //  51,032 / 19,406: Dec 18, \par skipped in a picture (50,968 / 19,342 as CI's web-artifacts measures it + 64)
  //  51,514 / 19,602: Dec 18, use as bounding box (51,450 / 19,538 as CI's web-artifacts measures it + 64)
  //  51,920 / 19,764: Dec 18, \par where a path reads its next operation, a blank line lexed as \par, an unbraced
  //  \foreach body's \par named (#18035; 51,856 / 19,700 measured + 64)
  //  52,139 / 19,876: Dec 18, legacy arrow tips never widen the box, the default tip read as the path is drawn
  //  (#18040, after #18035; 52,075 / 19,812 measured + 64)
  //  53,093 / 20,207: Dec 19, the baseline option (53,029 / 20,143 measured + 64)
  //  56,790 / 21,494: Dec 19, \clip and \definecolor in a picture (56,726 / 21,430 measured + 64)
  //  58,320 / 22,061: Dec 19, regular polygon nodes (shapes.geometric), after \clip and \definecolor (58,256 / 21,997
  //  measured + 64)
  //  71,293 / 26,959: Dec 23, turned and stretched nodes, where pos= lies on a path, xcolor's cmyk olive; a node's text
  //  measured and LaTeX's picture environment, moved here from the main group (71,229 / 26,895 measured + 64)
  //  Dec 23: rounded corners, styles with their own tips, labels (75,975 / 29,207 measured + 64)
  //  77,863 / 30,045: Dec 25, \cite, \ref and \label in a picture; reversed tips on curves and at every line width (77,799 / 29,981
  //  measured + 64)
  FIGURES: { label: "the LaTeX figures chunk", raw: 77863, gzip: 30045 },
  // Framed and tcolorbox, fetched on first use. Measured 4,856 / 2,220 bytes, plus 64.
  // Dec 20, brackets inside declared values (braced values kept as they are) and \tcbox in math (5,131 / 2,333 measured,
  //  + 64 each)
  // Dec 24, \tcbuselibrary said by the renderer, the machine's own command loading its libraries (5,344 / 2,393 measured,
  //  + 64 each)
  BOXES: { label: "the LaTeX boxes chunk", raw: 5408, gzip: 2457 },
  // (journal classes' front matter: engine/frontmatter.mjs, the worker's, fetched when a document's class is revtex,
  //  aastex or elsarticle; lazy: an article never pays for it. 8,972 / 3,498: Dec 18 2026, the review's third round:
  //  8,908 / 3,434 measured with bun 1.4.4 + 64 (the review's measurements have equalled these))
  // (Dec 22 2026: 9,399 / 3,673 measured + 64)
  //  Dec 23: IEEEtran's authors and title notes, out of the main group (12,896 / 5,026 measured + 64)
  //  Dec 24: the \footnotes of IEEEtran's one-column titles (14,155 / 5,523 measured + 64)
  //  Dec 24: the title block's citations in the order it prints them (14,656 / 5,726 measured + 64)
  //  Dec 24: IEEEtran's title \footnotes in boxes and minipages (15,087 / 5,897 measured + 64)
  FRONTMATTER: { label: "the LaTeX front matter chunk", raw: 15151, gzip: 5961 },
  // (the math fix-ups: engine/mathfix.mjs, macros and column specifications for what KaTeX lacks, the worker's, fetched
  //  when a document has a formula KaTeX can't draw as written (Dec 18 2026, latex-math slice C): 1,518 / 732 measured
  //  + 64; lazy: a document whose formulas KaTeX draws as they are never pays for it)
  //  3,313 / 1,489: Dec 18, the Codex review's fixes (only what keeps a formula's meaning, bounded repeats, the
  //  document's own commands, \ensuremath in text, the double-struck digits): 3,249 / 1,425 measured + 64)
  //  3,363 / 1,511: Dec 18, Codex round 2 (an \ensuremath in nested text once; \cmidrule a \relax): 3,299 / 1,447
  //  measured + 64)
  //  3,363 / 1,521: Dec 22, gzip by Node's zlib, as the budget test measures (1,457 + 64; 1,447 was Bun's)
  //  4,436 / 2,025: Dec 19, a document's own math symbols from a symbol font (\DeclareMathSymbol's slots: wncy's Sha,
  //  OT1/T1/OML letters and digits; the slots' parsing, classes, series and shapes here, not in the main group): 4,372 / 1,961 measured + 64)
  //  5,390 / 2,374: Dec 20, Codex round 2 (an OT1 \mathalpha letter in a math alphabet's argument made the bare letter
  //  the alphabet draws): 5,326 / 2,310 measured + 64 (the shipped build, Bun 1.4.4; gzip by Node's zlib, as the budget test)
  //  5,543 / 2,458: Dec 22, a text command's argument outside the math alphabet around it: 5,479 / 2,394 measured + 64,
  //  Node's gzip)
  //  6,460 / 2,933: Dec 22, the review of #22980 (a math alphabet followed by TeX's groups: \bf and its kin, boxes, cells, the
  //  document's own commands): 6,396 / 2,869 measured + 64, Node's gzip)
  //  7,243 / 2,844: Dec 18, the physics package's commands, \textsc, \nicefrac, \uppercase of letters and an alphabet
  //  in another (latex-math PR 2): 7,179 / 2,780 measured + 64)
  //  7,571 / 2,976: Dec 18, Codex round 1 on #18132 (bounded nesting, a document's own alphabet, siunitx's \qty{..},
  //  the starred forms): 7,507 / 2,912 measured + 64)
  //  7,663 / 3,021: Dec 18, Codex round 2 on #18132 (siunitx's \qty[options]{..}; \nicefrac's font): 7,599 / 2,957
  //  measured + 64)
  //  7,663 / 3,034: Dec 22, the physics fix-ups re-measured: 7,599 / 2,970 measured + 64, Node's gzip)
  //  9,687 / 3,660: Dec 18, a tabular in a formula as an array of text cells (latex-math PR 3): 9,623 / 3,596 measured
  //  + 64)
  //  10,865 / 4,076: Dec 18, Codex round 1 on #18181 (spans keep their columns, nested matrices and tabulars, text
  //  arguments, row-break options, rule arguments, \tabularnewline): 10,801 / 4,012 measured + 64)
  //  10,868 / 4,077: Dec 18, Codex round 2 on #18181 (a booktabs [width] after a space): 10,804 / 4,013 measured + 64)
  //  10,868 / 4,088: Dec 22, tabular in math re-measured: 10,804 / 4,024 measured + 64, Node's gzip)
  //  9,694 / 3,879: Dec 24, both together (the document's symbols and the physics fix-ups): 9,630 / 3,815 measured + 64)
  //  12,899 / 4,940: Dec 24, the tabular with both: 12,835 / 4,876 measured + 64)
  //  13,978 / 5,475: Dec 24, a math alphabet followed by TeX's groups, with all of these: 13,914 / 5,411 measured + 64)
  MATH: { label: "the LaTeX math fix-ups' chunk", raw: 13978, gzip: 5475 },
  // (geometry's options read into the document's page: engine/geometry.mjs, the worker's, fetched when a document loads
  //  geometry (#19956, moved out of the main group). 4,562 / 2,019: Dec 20 2026,
  //  4,498 raw (bun 1.4.5 build) / 1,955 gzip (Node v26 zlib, level 9) measured + 64)
  //  5,366 / 2,386: Dec 22 2026, lengths that are a factor of a register (0.8\paperwidth), the marginal notes on both
  //  sides in two columns (5,302 raw (bun 1.4.5 build) / 2,322 gzip (Node v26 zlib, level 9) measured + 64)
  //  6,648 / 2,995: Dec 23 2026, each option's registers as geometry reads them, more of the class's, nohead and the like
  //  (6,584 / 2,931 measured the same way + 64)
  //  6,979 / 3,180: Dec 23 2026, \dimexpr's sums in a length, and a paper whose length can't be read said
  //  (6,915 / 3,116 measured the same way + 64)
  GEOMETRY: { label: "the LaTeX geometry chunk", raw: 6979, gzip: 3180 },
  // (the astronomy journal abbreviations' text, engine/journals.mjs, the worker's, fetched when a document uses one:
  //  \apj, \aap, \mnras and 46 more, in mnras's and AASTeX's forms. Dec 20 2026: a first cap, 2 KiB / 1 KiB, above a
  //  minified build's 1,783 / 709; set to CI's measurement + 64 once its size gate has run)
  // (JOURNALS: Dec 20 2026, its measurement + 64: 1,783 raw in CI's size gate, 714 gzip in the TESTS budget run (a
  //  shipped build, the budget script under Node); was a provisional 2,048 / 1,024)
  // (Dec 22 2026: 2,000 / 794 measured + 64)
  JOURNALS: { label: "the LaTeX journal abbreviations chunk", raw: 2064, gzip: 858 },
  // (the names a document prints, redefined or in babel's languages: engine/docnames.mjs, the worker's, fetched when a
  //  document uses one, loads babel, or gives caption a name=; 13,598 raw / 5,908 gzip measured + 64)
  //  17,269 / 7,312: Dec 23, a title's names as they are where \maketitle prints it, \autoref's own next choice of a name,
  //  run only for its label's kind (17,205 / 7,248 measured + 64)
  //  Dec 23, as the final build measures it (17,159 / 7,251 measured + 64)
  //  Dec 23, with the counters (17,257 / 7,295 measured + 64)
  DOCNAMES: { label: "the LaTeX document names chunk", raw: 17321, gzip: 7359 },
  // (the lists' options, engine/lists.mjs, the worker's: enumitem's and the enumerate package's labels, resume and
  //  series, \setlist and \newlist, and calc's expressions; fetched when a document loads one of them: 5,655 / 2,581
  //  measured + 64 each)
  //  Dec 25, with the classes that number their own way (12,430 / 5,340 measured + 64)
  //  and with the counters' values followed, for the numbers TeX reads (24,507 / 9,526 measured + 64; lazy, so not in the main group)
  //  Dec 25, start= in \setlist worked out, labels by the document's own macros (26,149 / 10,112 measured + 64)
  //  and the style of a number an \edef kept (26,253 / 10,150 measured + 64)
  LISTS: { label: "the LaTeX lists chunk", raw: 26317, gzip: 10214 },
  // (LaTeX's own programming commands, engine/internals.mjs, the worker's: \@startsection, \@for, a package's options, short
  //  verbatim characters; moved out of the main group Dec 25 2026: 7,843 / 3,004 measured + 64)
  //  Dec 25, with \@addtoreset, \counterwithin and a book's \mainmatter, moved too (9,069 / 3,454 measured + 64)
  INTERNALS: { label: "the LaTeX programming commands chunk", raw: 9133, gzip: 3518 },
  // (natbib's citations: engine/natbib.mjs, the worker's, fetched when a document loads natbib (#22269, its numeric ones
  //  moved out of the main group). Dec 24 2026: 12,616 B / 5,478 B (Node v26's zlib,
  //  level 9) measured + 64)
  NATBIB: { label: "the LaTeX natbib chunk", raw: 12680, gzip: 5542 },
  // (cleveref's and \nameref's texts, engine/refnames.mjs, and how code items are shown, engine/sageshow.mjs, moved out of the
  //  main group; TikZ's node text and the picture environment moved to the figures' chunk. Dec 22 2026: measured + 64)
  // (reference names: Dec 25 2026: 4,655 / 2,209 measured + 64, with footnotes' own formats and formulas kept in a title \nameref copies)
  REFNAMES: { label: "the LaTeX reference names chunk", raw: 4719, gzip: 2273 },
  SAGESHOW: { label: "the LaTeX code results chunk", raw: 8956, gzip: 3881 },
  // (tables: engine/tables.mjs, the worker's, fetched when a document has a tabular, tabular*, tabularx or longtable; moved
  //  out of the main group, whose worker fell by 10,154 B raw with it. Dec 24
  //  2026: 12,604 / 5,495 measured + 64, with the widths of columns)
  TABLES: { label: "the LaTeX tables chunk", raw: 12668, gzip: 5559 },
  // (lengths: engine/lengths.mjs, the worker's, fetched when a document has lengths of its own, expressions or \kern's:
  //  Dec 24 2026: 8,444 / 4,008 measured + 64, with a heading's afterskip by a length)
  LENGTHS: { label: "the LaTeX lengths chunk", raw: 8508, gzip: 4072 },
  // (TeX programming: engine/programming.mjs, the worker's, fetched when a document has \newcount, \loop, \ifmmode, \uppercase or
  //  \MakeUppercase, or loads ifthen or etoolbox. Dec 23 2026: measured + 64)
  //  18,576 / 7,116: Dec 23, \ifmmode and \ensuremath, read off the machine's groups (18,512 / 7,052 measured + 64)
  //  30,303 / 11,861: Dec 25, which names LaTeX and each package define, for \ifdef and \isundefined (30,239 / 11,797 measured + 64)
  //  34,257 / 13,357: Dec 25, the counters the renderer writes in a test, and more packages' names (34,193 / 13,293 measured + 64)
  PROGRAMMING: { label: "the LaTeX programming chunk", raw: 34257, gzip: 13357 },
  // (PythonTeX's results pass: engine/pythontex.mjs, the worker's, fetched only when a document has a PythonTeX result to
  //  read back (a valid or stale one), never for one that only has PythonTeX items (Nov 10:
  //  its own row, not in an existing chunk; 5 KiB / 2.25 KiB, the smallest rounded cap above its first build's 4,540 / 2,008; 4,799 / 2,153 with the stale fade's code; 4,892 / 2,191 with display states made afresh on a cache hit)
  PYTHONTEX: { label: "the LaTeX PythonTeX results chunk", raw: 5 * 1024, gzip: 2.25 * 1024 },
  // (a .bib's reading, web/latex/bib.ts: the worker's, fetched when a document has a .bib read and no .bbl; inputs.ts
  //  makes the .bbl from it. 8,147 / 3,368: Nov 26 2026, 8,083 / 3,304 measured on master 9063c669 with it (the same on its merge with master bd4a014f), + 64;
  //  10,130 / 3,781: Nov 27 2026, 10,066 / 3,717 measured with plain.bst's output machine (sentences and blocks, every type's order, the sort
  //  key by type: a BibTeX differential's 35 entries), + 64;
  //  12,461 / 4,536: Dec 2 2026, 12,397 / 4,472 measured over master 0f42e0b8 with plain's journal macros, crossref's
  //  min-crossrefs and formats, plain's sort key and the cited keys given by the render), + 64)
  // (12,558 / 4,611: Dec 3 2026, 12,494 / 4,547 measured on its merge with master with a crossref'd parent cited as
  //  listed and unclosed fields read in one pass, + 64)
  // (12,712 / 4,670: Dec 3 2026, 12,648 / 4,606 measured with \nocite{*} where it comes, + 64)
  // (13,818 / 5,601: Dec 7 2026, 13,754 / 5,537 measured on the merge with master, with the plain style rewritten
  //  clean-room from TeX Live's output (bench/latex/cleanroom) and the review's fixes, + 64)
  // (13,930 / 5,664: Dec 10 2026, 13,866 / 5,600 measured on master f056e234 with BibTeX's stop after a .bib's last
  //  line (#5734), + 64)
  // (13,996 / 5,704: Dec 10 2026, 13,932 / 5,640 measured on that change's review fixes (a command gone wrong on the
  //  last line; a .bib whose bytes end with CRLF), + 64)
  // (14,076 / 5,745: Dec 11 2026, 14,012 / 5,681 measured on that change's merge with master b2ed4b5d (a repeated
  //  field's first value kept, #5735), + 64)
  // (13,959 / 5,662: Dec 13 2026, an @string's boundary spaces kept across # (#5733, bib.ts and bib-plain.ts): 13,895 /
  //  5,598 measured by CI on the shipped build of its merge with master, + 64)
  // (14,158 / 5,765: Dec 15 2026, 14,094 / 5,701 measured on the shipped build of #5734 merged with master after #5733
  //  (an @string's boundary spaces kept, and the stop after a .bib's last line), + 64)
  // (14,813 / 6,051: Dec 23 2026, @preamble's text, keys with parentheses and quoted values with a line starting "@":
  //  14,749 / 5,987 measured (bun 1.4.4, Node v24's zlib), + 64)
  // (21,861 / 9,063: Dec 24 2026, the list as cited for the styles that do so, REVTeX's and ACM's labels: 21,797 / 8,999
  //  measured, + 64)
  // (22,635 / 9,348: Dec 25 2026, the labels' commas, years and letters as each style writes them: 22,571 / 9,284
  //  measured, + 64)
  BIB: { label: "the LaTeX .bib chunk", raw: 22635, gzip: 9348 },
  // (TeX Live's package and class names and LaTeX's documented command names, web/latex/tex-names.ts: the worker's,
  //  fetched when a document loads a package the preview doesn't list or uses a command it doesn't know; names only,
  //  with engine/classify.mjs. 96,791 / 36,027: Dec 7 2026, 96,727 / 35,963 measured, + 64)
  NAMES: { label: "the LaTeX names chunk", raw: 96791, gzip: 36027 },
  // (Run's code: web/latex/run-core.mjs, fetched on the first Run (first-use code: the editor opens without it). Out of
  //  the group so save-as-you-type (eager by nature) fits under the group's cap without a raise (Nov 7:
  //  a lazy split, not a raise). 12 KiB / 5.25 KiB: Nov 7, on 11,330 / 4,804 measured at master
  //  59d5ec95, about 8% / 12% room. 15.5 KiB / 6.5 KiB: Nov 7, for the record of what a
  //  Run imported, its own Run growth): 14,552 / 6,066 measured at that change's head 9759eac5 (master fd24862b merged),
  //  +1,320 / +590, about 9.1% / 9.7% room)
  //  17 KiB / 7 KiB: Nov 8, the session script's @interact capture
  //  (its check in the interact chunk, not here): 16,802 / 6,705 measured on that change's head 30efd744, +2,250 / +613
  //  17,965 / 7,272: Nov 11 (Magma in LaTeX, the session script's Magma part): measured + 64,
  //  17,901 / 7,208 on master 29720004)
  //  18,672 / 7,574: Nov 12, renewed after its review fixes (running code while presenting: the
  //  Run keeps a value it didn't reach, each occurrence its own, with why): measured + 64, 18,608 / 7,510 on master
  //  4e69d8e4 (+707 / +304 over 17,901 / 7,206)
  //  19,465 / 7,779: Nov 12 (a shared talk's Run on the share page: a session given the share's
  //  files and ended at once, a Run kept in the page, the run half shared with the editor's): measured + 64, 19,401 /
  //  7,715 on master 8431bd54 (+793 / +205 over 18,608 / 7,510); renewed after its review fixes (a session ended for
  //  good at every step, a Run admitted again just before its script): 19,580 / 7,748 measured on master 9534e419, + 64
  // (20,122 / 7,934: Nov 27 2026, a sageblock whose last line is a plot (the session script's cell mode and its display hook
  //  collected): 20,058 / 7,870 (+478 / +123 over master's 19,580 / 7,747) measured on its merge with master 5963e768, + 64)
  RUN: { label: "the LaTeX Run chunk", raw: 20122, gzip: 7934 },
  // (@interact, a Sagebrush extension (Nov 8): interact.ts, a Run's interacts checked and the preview's drawn,
  //  fetched only once a Run or a preview has one; a lazy split (Nov 8: the eager
  //  group near its cap); 5 KiB / 2.5 KiB: the measured 4,555 / 2,080 with modest room (the
  //  live widgets to come justify their own measured change). 9 KiB / 3.75 KiB: the live widgets (a change runs the
  //  function again in the Run's session), 8,413 / 3,332 measured
  // (9,453 / 3,805: a labels slider's label kept for a value put back, Nov 12: 9,389 / 3,741 measured
  //  on master 0d492019 with it, + 64; before, 9 KiB / 3.75 KiB)
  // (9,687 / 3,931: Dec 3 2026, R0: a live interact's output kept as whole pieces, never cut through a tag (keepOuts):
  //  9,623 / 3,867 measured on master 7fda3a5e with it, + 64)
  // (10,264 / 4,129: Dec 23 2026: a Password masked, its default never in the results file, what is typed never kept in
  //  the history: 10,200 / 4,065 measured, before it 9,658 / 3,889, + 64)
  INTERACT: { label: "the LaTeX interact chunk", raw: 10264, gzip: 4129 },
  // (where you were in a .tex (design/view-state.md): view.ts with view-state.ts, fetched as a file opens; a lazy
  //  split, Nov 10 (the eager group at its cap): 3,314 / 1,608 measured on master a5484fc8,
  //  + 64 B each)
  VIEW: { label: "the LaTeX view chunk", raw: 3378, gzip: 1672 },
  // (a shared talk's view, loaded by the share page by URL for a .tex only (Nov 12): its
  //  measurement + 64, 3,688 / 1,957 on master 8431bd54)
  // (and its raw cap renewed Nov 13 with the editor's bar and math timing: 3,789 measured + 64; its gzip, 1,976, within)
  // (4,166 / 2,156: Nov 26 2026, a GitHub repository's files mounted for a talk's Run (mountIn: the /<repo>/ root taken
  //  off, a git blob id taken as a SHA-256 is): 4,102 / 2,092 measured on master 30c8705d with it, + 64)
  // (4,473 / 2,270: Nov 26 2026, \input and \include read from the share's files, the .tex's folder only (share.ts's
  //  inputIn and read): 4,409 / 2,206 measured on its merge with master 9063c669, + 64)
  SHARE: { label: "the LaTeX shared talk's chunk", raw: 4473, gzip: 2270 },
  // (the preview's code blocks coloured (hl.ts with the notebook's highlight.js), fetched once a preview has one: a lazy
  //  chunk, Nov 10: 4,410 / 2,355 measured on master e0b7306c,
  //  + 64 B each)
  HL: { label: "the LaTeX highlighting chunk", raw: 4474, gzip: 2419 },
  // (#22138: shipped CI job 157771831320 at 5db4ce1b measured 7,699 raw / 3,043 gzip; each cap is measured + 64)
  // (Dec 22 2026: 8,982 / 3,548 measured + 64)
  ALGORITHMS: { label: "the LaTeX algorithms chunk", raw: 9046, gzip: 3612 },
};

/** Each lazy chunk of `files`, measured against its own cap; one not in this tree: present false (and not ok). */
export function latexLazy(files) {
  return Object.entries(LATEX_LAZY_CAPS).map(([key, cap]) => {
    const name = LATEX_LAZY[key], p = files.get(name);
    if (!p) return { key, name, label: cap.label, cap, present: false, ok: false };
    const b = readFileSync(p), raw = b.length, gzip = gz(b);
    return { key, name, label: cap.label, cap, present: true, raw, gzip, ok: raw <= cap.raw && gzip <= cap.gzip };
  });
}

/** The group of `files` (a DEV tree's files: its path under web/, as "dist/...", to the file on disk), measured. */
export function latexGroup(files) {
  const lazy = new Set(Object.values(LATEX_LAZY));
  const group = [...files.keys()].filter((n) => n.startsWith("dist/") && /(^|\/)sagebrush-latex/.test(n) && !lazy.has(n));
  const js = group.filter((n) => n.endsWith(".js")), css = group.filter((n) => n.endsWith(".css"));
  const raw = js.reduce((s, n) => s + statSync(files.get(n)).size, 0), gzip = js.reduce((s, n) => s + gz(readFileSync(files.get(n))), 0);
  return { group, js, css, raw, gzip, ok: js.length > 0 && raw <= LATEX_CAPS.raw && gzip <= LATEX_CAPS.gzip };
}
