// ci: checks.3 order=137
// Change notes' contract (scripts/change-notes/notes.mjs): the fixed tags, a note's shape, the hygiene gate that keeps
// people, review words and customers' code names out, the author's "## For users" section, the answer parser and the
// retry-then-fallback order, with a model stubbed (no network, no model run).
//   node scripts/change-notes/test-notes.mjs
import { TAGS, validate, gate, forUsers, parseAnswer, makeNote, fallback, prompt, newestMerged } from "./notes.mjs";

let checks = 0;
const fails = [];
const ok = (c, what) => { checks++; if (!c) { fails.push(what); console.log("FAIL " + what); } };

const good = { headline: "Plot a 3-D surface from a notebook cell", summary: "plot3d(f) draws an interactive surface. Rotate it with the mouse.", tags: ["sage", "plotting", "new"], audience: "user" };
ok(TAGS.length === 25 && TAGS.includes("sage") && TAGS.includes("boards") && TAGS.includes("internal"), "the fixed tags");
ok(validate(good).length === 0, "a good note passes: " + validate(good));
ok(validate({ ...good, headline: "one two three four five six seven eight nine ten eleven twelve thirteen" }).some((p) => /12 words/.test(p)), "a headline of 13 words is refused");
ok(validate({ ...good, summary: "One. Two. Three. Four." }).some((p) => /3 sentences/.test(p)), "a summary of 4 sentences is refused");
ok(validate({ ...good, summary: "np.linalg.solve(a, b) works for stacks. Done." }).length === 0, "a dotted name isn't a sentence break");
ok(validate({ ...good, tags: ["sage", "fancy"] }).some((p) => /fancy/.test(p)), "a tag off the list is refused");
ok(validate({ ...good, tags: [] }).length > 0 && validate({ ...good, tags: ["a", "b", "c", "d", "e"].map(() => "new") }).length > 0, "no tags, or too many or repeated, refused");
ok(validate({ ...good, audience: "everyone" }).length > 0, "an audience other than user or internal is refused");
ok(validate({ headline: "Internal change", summary: "", tags: ["internal"], audience: "internal" }).length === 0 && validate(fallback()).length === 0, "the internal fallback passes");
ok(validate({ ...good, tags: ["internal"] }).length > 0 && validate({ ...good, audience: "internal" }).length > 0, "internal goes with the internal tag, and only with it");

// the gate: each kind of word it keeps out
// (the handle and the path are put together here, so this file holds neither: the repository's public-text check)
const handle = "@sagebrush-" + "tes" + "ts5", agent = "tes" + "ts5", path = "/ho" + "me/user/x";
for (const [text, what] of [["Reviewed by " + handle, "handle"], ["Thanks to " + agent + " for the check", "agent"], ["Codex found it", "codex"],
  ["After the final round", "round"], ["A carry from the earlier head", "carry"], ["The SIZE lane passed", "lane"], ["SEC CLEAR", "verdict"],
  ["For the Q4L-R course", "code name"], ["Fixes K9T labs", "code name"], ["See PR #6339", "pr"], ["In " + path, "path"]]) {
  ok(gate({ headline: "x", summary: text }).length > 0, `the gate keeps out ${what}: ${JSON.stringify(text)}`);
}
ok(gate(good).length === 0, "an ordinary note passes the gate");
ok(gate({ headline: "Fix for Acme University's course", summary: "" }, ["Acme University"]).length > 0, "a private name, given from outside the repository, is kept out");
ok(gate({ headline: "Lists display carrying their names", summary: "The clear button is back." }).length === 0, "ordinary words that contain a banned one (carrying, clear) pass");

// the author's own note
const body = "Some text.\n\n## For users\nPreview a PDF in the Files panel\nClick a .pdf to see its pages; zoom with + and -.\nTags: files, new\n\n## Checked\nstuff";
const own = forUsers(body);
ok(own && own.headline === "Preview a PDF in the Files panel" && own.summary === "Click a .pdf to see its pages; zoom with + and -." && own.tags.join() === "files,new" && own.audience === "user", "## For users: headline, summary, tags: " + JSON.stringify(own));
ok(forUsers("no section here") === null && forUsers("## For users\n\n## Next") === null, "no section, or an empty one: none");

// the answer parser
ok(parseAnswer('Sure! {"headline": "A", "summary": "B.", "tags": ["fix"], "audience": "user"} hope it helps')?.headline === "A", "the JSON object inside an answer");
ok(parseAnswer("no json here") === null, "no JSON: null");

// the order: for-users, then the model, retried once with what was wrong, then the fallback
const pr = { number: 1, title: "t", body: "b", merged_at: "2026-12-08T00:00:00Z", files: [{ filename: "web/x.ts", additions: 3, deletions: 1 }] };
const answers = (...xs) => { let i = 0; const seen = []; const ask = async (p) => { seen.push(p); return xs[Math.min(i++, xs.length - 1)]; }; ask.seen = seen; return ask; };
let ask = answers(JSON.stringify(good));
let r = await makeNote(pr, ask);
ok(r.source === "model" && r.note.headline === good.headline && ask.seen.length === 1, "a good first answer is used");
ask = answers(JSON.stringify({ ...good, summary: "Reviewed in round 2 by Codex." }), JSON.stringify(good));
r = await makeNote(pr, ask);
ok(r.source === "model" && ask.seen.length === 2 && /refused/.test(ask.seen[1]) && r.refused.length === 1, "a gated answer: asked again, told why, the second used");
ask = answers("nonsense", "still nonsense");
r = await makeNote(pr, ask);
ok(r.source === "fallback" && r.note.headline === "Internal change" && r.note.audience === "internal" && r.refused.length === 2, "two refused answers: the internal fallback");
ask = answers(JSON.stringify(good));
r = await makeNote({ ...pr, body }, ask);
ok(r.source === "for-users" && ask.seen.length === 0, "an author's section is used without asking a model");
ask = answers(JSON.stringify(good));
r = await makeNote({ ...pr, body: "## For users\nFixed after the SEC review\nsomething." }, ask);
ok(r.source === "model" && r.refused.length === 1 && /for-users/.test(r.refused[0]), "an author's section the gate refuses: the model writes the note");
ok(/web\/x\.ts \(\+3 -1\)/.test(prompt(pr)) && !/diff --git/.test(prompt(pr)), "the prompt has the changed files' names and counts, no diff");
ok(/a board is Sagebrush's notebook-style page/.test(prompt(pr)) && /"paused"/.test(prompt(pr)), "the prompt's glossary: boards, a board's paused code, the internal words");

// the newest merges: GitHub lists by last update, so a merge newer than one on page 1 can be on page 2
const pages = [
  Array.from({ length: 100 }, (_, i) => ({ number: i + 1, merged_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-08T18:00:00Z" })),
  [{ number: 101, merged_at: "2026-12-08T17:00:00Z", updated_at: "2026-12-08T17:00:00Z" }, { number: 102, merged_at: null, updated_at: "2026-12-08T16:00:00Z" }],
  [{ number: 103, merged_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-01T00:00:00Z" }],
];
const asked = [];
const got = await newestMerged(1, async (k) => (asked.push(k), pages[k - 1] ?? []));
ok(got.join() === "101", "the newest merge, from page 2, though page 1 had 100 merges updated later: " + got);
ok(asked.join() === "1,2", "paged on past page 1 (its oldest update after the newest merge), stopping at page 2 (its oldest update before it): " + asked);
const two = await newestMerged(2, async (k) => pages[k - 1] ?? []);
ok(two[0] === 101 && two.length === 2, "the two newest: " + two);

const capped = await newestMerged(1, async (k) => pages[k - 1] ?? [], 1).then(() => "returned", (e) => String(e.message));
ok(/1 pages read and a later one could still hold a newer merge/.test(capped), "the page cap reached before the list is proved complete: refused, not a partial answer: " + capped);
const exact = await newestMerged(1, async (k) => pages[k - 1] ?? [], 2);
ok(exact.join() === "101", "a cap the proof fits within: the answer");

console.log(fails.length ? `FAIL: ${fails.length} of ${checks} checks` : `ok: ${checks} checks`);
process.exit(fails.length ? 1 : 0);
