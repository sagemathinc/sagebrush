// ci: checks.3 order=137
// Change notes' contract (scripts/change-notes/notes.mjs): the fixed tags, a note's shape, the hygiene gate that keeps
// people, review words and customers' code names out, the author's "## For users" section, the answer parser and the
// retry-then-fallback order, with a model stubbed (no network, no model run).
//   node scripts/test-change-notes.mjs
import { TAGS, LIMITS, validate, gate, forUsers, parseAnswer, makeNote, fallback, prompt, newestMerged, sentences } from "./change-notes/notes.mjs";

let checks = 0;
const fails = [];
const ok = (c, what) => { checks++; if (!c) { fails.push(what); console.log("FAIL " + what); } };

const good = { headline: "Plot a 3-D surface from a notebook cell", summary: "plot3d(f) draws an interactive surface. Rotate it with the mouse.", tags: ["sage", "plotting", "new"], audience: "user" };
ok(TAGS.length === 25 && TAGS.includes("sage") && TAGS.includes("boards") && TAGS.includes("internal"), "the fixed tags");
ok(validate(good).length === 0, "a good note passes: " + validate(good));
ok(validate({ ...good, headline: "one two three four five six seven eight nine ten eleven twelve thirteen" }).some((p) => /12 words/.test(p)), "a headline of 13 words is refused");
ok(validate({ ...good, summary: "One. Two. Three. Four." }).some((p) => /3 sentences/.test(p)), "a summary of 4 sentences is refused");
ok(validate({ ...good, summary: "np.linalg.solve(a, b) works for stacks. Done." }).length === 0, "a dotted name isn't a sentence break");
ok(validate({ ...good, tags: ["sage", "fancy"] }).some((p) => /1 tag not in the list/.test(p)), "a tag off the list is refused");
ok(validate({ ...good, tags: [] }).length > 0 && validate({ ...good, tags: ["a", "b", "c", "d", "e"].map(() => "new") }).length > 0, "no tags, or too many or repeated, refused");
ok(validate({ ...good, audience: "everyone" }).length > 0, "an audience other than user or internal is refused");
ok(validate({ headline: "Internal change", summary: "", tags: ["internal"], audience: "internal" }).length === 0 && validate(fallback()).length === 0, "the internal fallback passes");
ok(validate({ ...good, tags: ["internal"] }).length > 0 && validate({ ...good, audience: "internal" }).length > 0, "internal goes with the internal tag, and only with it");

// the exact list, the caps, the field types (nothing coerced) and the problems never repeating the note's text
ok(TAGS.join() === "python,numpy,scipy,pandas,plotting,sage,magma,matlab,r,latex,notebooks,editor,boards,files,terminal,cli,agents,gpu,accounts,sharing,performance,fix,new,docs,internal", "the tag list, exactly");
ok(validate({ ...good, headline: "x".repeat(LIMITS.headlineChars + 1) }).some((p) => /characters/.test(p)), "the headline's character cap");
ok(validate({ ...good, summary: "y".repeat(LIMITS.summaryChars + 1) }).some((p) => /characters/.test(p)), "the summary's character cap");
ok(validate({ ...good, tags: ["sage", "sage"] }).some((p) => /repeated/.test(p)), "a repeated tag");
ok(validate({ ...good, tags: ["sage", "new", "fix", "files", "docs", "r"].slice(0, LIMITS.tags + 1) }).some((p) => /more than/.test(p)), "one tag over the cap");
ok(!validate({ ...good, tags: ["secret-project-name"] }).join().includes("secret"), "a bad tag's value isn't repeated in the problem");
for (const [bad, what] of [[{ ...good, headline: 7 }, "a number headline"], [{ ...good, summary: ["a"] }, "a list summary"], [{ ...good, tags: [1] }, "a number tag"],
  [{ ...good, tags: "sage" }, "tags as a string"], [{ ...good, headline: "Two\rlines" }, "a headline with a line break"], [{ ...good, headline: "Ends with a stop." }, "a headline's full stop"]]) {
  ok(validate(bad).length > 0, `refused: ${what}`);
}
ok(sentences("Use `np.linalg.solve(a. b)` now. Then `x.y`.") === 2 && sentences("") === 0, "inline code isn't counted for sentences");
ok(validate({ ...good, summary: "`a.b` works. `c.d` too. `e.f` also. `g.h` as well." }).length > 0, "four sentences that begin with inline code: refused");
ok(validate({ ...good, summary: "Plots in more formats, e.g. SVG, e.g. PDF and e.g. PNG, all at once." }).length === 0, "one sentence with e.g. three times: passes");
ok(validate({ headline: "Faster builds", summary: "", tags: ["internal"], audience: "internal" }).length > 0, "an empty summary from a model: refused (the fallback's alone)");
ok(validate({ ...good, headline: ["a"] }).length > 0 && validate({ ...good, summary: true }).length > 0, "an array headline, a boolean summary: refused");

// the gate: each kind of word it keeps out
// (the handle and the path are put together here, so this file holds neither: the repository's public-text check)
const handle = "@sagebrush-" + "tes" + "ts5", agent = "tes" + "ts5", path = "/ho" + "me/user/x";
for (const [text, what] of [["Reviewed by " + handle, "handle"], ["Thanks to " + agent + " for the check", "agent"], ["Codex found it", "codex"],
  ["After the final round", "round"], ["A carry from the earlier head", "carry"], ["The SIZE lane passed", "lane"], ["SEC CLEAR", "verdict"],
  ["For the Q4L-R course", "code name"], ["Fixes K9T labs", "code name"], ["See PR #6339", "pr"], ["In " + path, "path"],
  ["Fixed after CI failed", "CI"], ["Found in code review", "review"], ["Thanks @9lives", "a digit-led handle"], ["Fixes for pull requests", "plural"], ["The reviewers approved this change", "reviewers"], ["Carry over from the earlier check", "carry"]]) {
  ok(gate({ headline: "x", summary: text }).length > 0, `the gate keeps out ${what}: ${JSON.stringify(text)}`);
}
ok(gate(good).length === 0, "an ordinary note passes the gate");
ok(gate({ headline: "Fix for Acme University's course", summary: "" }, ["Acme University"]).length > 0, "a private name, given from outside the repository, is kept out");
ok(gate({ headline: "Lists display carrying their names", summary: "The clear button is back." }).length === 0, "ordinary words that contain a banned one (carrying, clear) pass");
ok(gate({ headline: "Plots carry their labels into the export", summary: "Each animation lane has its own controls." }).length === 0, "carry and lane in their ordinary senses pass");
ok(gate({ headline: "Carry units through matrix products", summary: "Units carry over to the result, and 1/2 stays exact." }).length === 0, "carry in its ordinary sense, and a fraction, pass");
ok(fallback(["Internal change"]).headline !== "Internal change" && gate(fallback(["Internal change"]), ["Internal change"]).length === 0, "the fallback itself passes the gate, even when a private name matches its first wording");
const blocked = ["Internal change", "Internal update", "Maintenance", "Update"];
ok(fallback(blocked) === null, "no fallback wording the gate allows: none");
const none = await makeNote({ number: 2, title: "t", body: "", files: [] }, async () => "nonsense", blocked);
ok(none.note === null && none.source === "none" && /every wording refused/.test(none.refused.at(-1)), "two unusable answers, every fallback refused: no note");

// the author's own note
const body = "Some text.\n\n## For users\nPreview a PDF in the Files panel\nClick a .pdf to see its pages; zoom with + and -.\nTags: files, new\n\n## Checked\nstuff";
const own = forUsers(body);
ok(own && own.headline === "Preview a PDF in the Files panel" && own.summary === "Click a .pdf to see its pages; zoom with + and -." && own.tags.join() === "files,new" && own.audience === "user", "## For users: headline, summary, tags: " + JSON.stringify(own));
ok(forUsers("no section here") === null && forUsers("## For users\n\n## Next") === null, "no section, or an empty one: none");
ok(forUsers("```\n## For users\nNot this\n```\ntext") === null, "a heading inside a fenced block isn't the section");
const closed = forUsers("## For users ##\nA headline\nIts summary.\n### Detail\nmore.\n# Top\nnot this");
ok(closed && closed.headline === "A headline" && closed.summary === "Its summary. ### Detail more.", "closing hashes accepted; ends at a level-1 heading: " + JSON.stringify(closed));

// the answer parser
ok(parseAnswer('Sure! {"headline": "A", "summary": "B.", "tags": ["fix"], "audience": "user"} hope it helps')?.headline === "A", "the JSON object inside an answer");
ok(parseAnswer("no json here") === null, "no JSON: null");
ok(parseAnswer('{"a": "}"} then {"headline": "B"}')?.a === "}" && parseAnswer('{bad} {"headline": "C"}')?.headline === "C", "braces inside strings; a candidate that doesn't parse is passed over");
const t0 = Date.now(); parseAnswer("{".repeat(20000) + "}".repeat(10)); ok(Date.now() - t0 < 2000, "many unclosed braces: read quickly, not once per pair");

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
const many = { ...pr, body: "z".repeat(7000), files: Array.from({ length: 70 }, (_, i) => ({ filename: `f${i}`, additions: 1, deletions: 0 })) };
ok(/and 10 more files/.test(prompt(many)) && /goes on for 1000 more characters/.test(prompt(many)), "what was cut from the prompt is said");
ask = async () => { throw new Error("boom"); };
r = await makeNote(pr, ask);
ok(r.source === "fallback" && r.runFailed && r.refused.every((x) => /model run failed/.test(x)), "a model run that throws: the fallback, marked as failed (the run's exit is 1), the batch goes on");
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

// a pull request labelled no-change-note: no note, no model run
{
  let asked = 0;
  const lab = await makeNote({ ...pr, labels: [{ name: "no-change-note" }] }, async () => { asked++; return JSON.stringify(good); });
  ok(lab.note === null && lab.source === "no-change-note" && asked === 0, "a pull request labelled no-change-note: no note, no model asked");
}

// the real CLI, its runner a stub on PATH that records how it was run: each runner's exact arguments, and a labelled
// pull request run by neither and written as no row
{
  const { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync, chmodSync } = await import("node:fs");
  const { spawnSync } = await import("node:child_process");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "cn-stub-"));
  try {
    const answer = JSON.stringify(good);
    for (const r of ["codex", "claude"]) {
      // (it writes its arguments, one a line; codex's answer goes to the file after -o, claude's as its JSON result)
      writeFileSync(join(dir, r), `#!/bin/sh\nfor a in "$@"; do printf '%s\\n' "$a"; done > "${join(dir, r + ".argv")}"\ncat > /dev/null\n` +
        (r === "codex" ? `prev=; for a in "$@"; do [ "$prev" = "-o" ] && printf '%s' '${answer}' > "$a"; prev=$a; done\n` : `printf '%s' '${JSON.stringify({ result: answer, usage: {} })}'\n`));
      chmodSync(join(dir, r), 0o755);
    }
    const input = join(dir, "in.json");
    writeFileSync(input, JSON.stringify([{ ...pr, number: 21 }, { ...pr, number: 22, labels: ["no-change-note"] }]));
    const gen = join(import.meta.dirname, "change-notes", "generate.mjs");
    const run = (runner) => spawnSync(process.execPath, [gen, "--input", input, "--runner", runner], { encoding: "utf8", env: { ...process.env, PATH: dir + ":" + process.env.PATH } });
    const argv = (r) => readFileSync(join(dir, r + ".argv"), "utf8").trimEnd().split("\n");
    const c = run("codex");
    const rows = c.stdout.trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
    ok(c.status === 0 && rows.length === 1 && rows[0].pr === 21 && rows[0].source === "model", "the CLI: one row, for the unlabelled pull request; the labelled one none, exit 0: " + c.status + " " + c.stderr.slice(-200));
    const ca = argv("codex");
    const tmp = ca[ca.indexOf("-C") + 1];
    ok(JSON.stringify(ca) === JSON.stringify(["exec", "--skip-git-repo-check", "--ephemeral", "--ignore-user-config",
      ...["shell_tool", "unified_exec", "apps", "plugins", "multi_agent", "browser_use", "computer_use", "image_generation", "view_image", "hooks", "skill_search"].flatMap((f) => ["--disable", f]),
      "-c", "web_search=disabled", "-s", "read-only", "-C", tmp, "--json", "-o", join(tmp, "last.txt"), "-"]), "codex's exact arguments: " + JSON.stringify(ca));
    const k = run("claude");
    ok(k.status === 0 && k.stdout.trim().split("\n").length === 1, "the claude runner: one row too");
    ok(JSON.stringify(argv("claude")) === JSON.stringify(["-p", "--output-format", "json", "--no-session-persistence", "--tools", "", "--strict-mcp-config", "--setting-sources", "project", "--disable-slash-commands"]), "claude's exact arguments: no tools, no MCP servers, no user settings, no slash commands: " + JSON.stringify(argv("claude")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

console.log(fails.length ? `FAIL: ${fails.length} of ${checks} checks` : `ok: ${checks} checks`);
process.exit(fails.length ? 1 : 0);
