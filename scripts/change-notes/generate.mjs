#!/usr/bin/env node
// Change notes for merged pull requests (scripts/change-notes/notes.mjs): each one's title, body and changed files read
// with gh, a note made by a fresh model run (or taken from its "## For users" section), checked and gated, written as
// JSON lines {pr, merged_at, merge_sha, headline, summary, tags, audience, source, generator, usage, refused}.
//
//   node scripts/change-notes/generate.mjs --pr N [--pr M ...] [--out FILE]
//   node scripts/change-notes/generate.mjs --sample N [--out FILE]     the newest N merged pull requests
//   node scripts/change-notes/generate.mjs --sample N --fetch-only --out PRS.json   just read them (gh), for a later run
//   node scripts/change-notes/generate.mjs --input PRS.json [--out FILE]          notes for pull requests read before
//   options: --runner codex|claude (default codex), --model NAME, --private FILE (names never to show, one a line,
//            kept outside the repository; every run that makes notes gives it, or says --no-private), --repo OWNER/NAME (default sagemathinc/sagebrush)
//
// A run is a fresh model session with no tools and no memory of the others (codex: the user's config not loaded, its
// shell, apps, plugins, browser, images and web search turned off, a read-only sandbox in an empty directory, nothing
// persisted; claude: -p with --tools "", no MCP servers but none given, no user or local settings (hooks, CLAUDE.md,
// memory: only the empty run directory's "project" settings, which are none), no slash commands, no session kept).
// A pull request labelled no-change-note (a fix not yet public, say) gets no note: skipped before any model run, its
// body never sent, no row written, so the site shows it as "Description coming".  A run that fails is that note's failure, not the batch's: no row for it, and the exit is 1.  Its token use is recorded per note, for the cost.
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { stdout } from "node:process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NO_NOTE, makeNote, newestMerged, noNote, privateNames } from "./notes.mjs";

const args = process.argv.slice(2);
// (every option known, with its value, and given once (--pr as often as wanted): a mistyped or valueless one is an
// error, never quietly the default, since for --private that would be no filter at all)
const given = new Map();
for (let i = 0; i < args.length; i++) {
  const name = args[i];
  if (name === "--fetch-only" || name === "--no-private") continue;
  if (!["--pr", "--sample", "--input", "--out", "--runner", "--model", "--private", "--repo"].includes(name)) throw new Error("an argument that isn't one of the options (each is written --name VALUE)");
  const value = args[++i];
  if (value === undefined || !value.trim() || value.startsWith("--")) throw new Error(`${name} needs a value`);
  if (given.has(name) && name !== "--pr") throw new Error(`${name} given twice`);
  given.set(name, [...(given.get(name) ?? []), value]);
}
const opt = (name, dflt = null) => given.get(name)?.[0] ?? dflt;
const all = (name) => given.get(name) ?? [];
for (const name of ["--pr", "--sample"]) if (!all(name).every((v) => /^[1-9]\d*$/.test(v))) throw new Error(`${name} takes a number from 1`);
const repo = opt("--repo", "sagemathinc/sagebrush");
const runner = opt("--runner", "codex");
const model = opt("--model");
const out = opt("--out");
const privateFile = opt("--private");
if (privateFile && !existsSync(privateFile)) throw new Error("--private: no such file (refusing to run without the private names)");
const extra = privateFile ? privateNames(readFileSync(privateFile, "utf8")) : [];
if (!privateFile && !args.includes("--no-private") && !args.includes("--fetch-only")) throw new Error("--private FILE, or --no-private to say that no names are kept private");
if (privateFile && args.includes("--no-private")) throw new Error("--private and --no-private together");
if (privateFile && !extra.length) throw new Error("--private: no names in the file (refusing to run without the private names)");
if (extra.some((s) => /[\0\ufffd]/.test(s))) throw new Error("--private: the file isn't UTF-8 text");
if (!["codex", "claude"].includes(runner)) throw new Error(`--runner codex or claude, not ${runner}`);

const gh = (path) => JSON.parse(execFileSync("gh", ["api", path], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }));

/** A merged pull request as the generator needs it. */
function readPr(n) {
  const p = gh(`repos/${repo}/pulls/${n}`);
  const files = [];
  // (all of them: GitHub lists up to 3,000 of a pull request's files, 100 a page)
  for (let page = 1; page <= 30; page++) {
    const f = gh(`repos/${repo}/pulls/${n}/files?per_page=100&page=${page}`);
    files.push(...f.map((x) => ({ filename: x.filename, additions: x.additions, deletions: x.deletions })));
    if (f.length < 100) break;
  }
  return { number: p.number, title: p.title, body: p.body ?? "", merged_at: p.merged_at, merge_sha: p.merge_commit_sha, labels: (p.labels ?? []).map((l) => l.name), files, filesCapped: files.length >= 3000 };
}

/** One fresh model run: its answer's text, and its token use (added into `usage`). */
function askWith(usage) {
  return async (text) => {
    const dir = mkdtempSync(join(tmpdir(), "sb-note-"));
    try {
      if (runner === "codex") {
        const last = join(dir, "last.txt");
        const off = ["shell_tool", "unified_exec", "apps", "plugins", "multi_agent", "browser_use", "computer_use", "image_generation", "view_image", "hooks", "skill_search"].flatMap((f) => ["--disable", f]);
        const r = spawnSync("codex", ["exec", "--skip-git-repo-check", "--ephemeral", "--ignore-user-config", ...off, "-c", "web_search=disabled", "-s", "read-only", "-C", dir, "--json", "-o", last, ...(model ? ["-m", model] : []), "-"],
          { input: text, encoding: "utf8", timeout: 300_000, maxBuffer: 64 * 1024 * 1024 });
        for (const line of (r.stdout ?? "").split("\n")) {
          try {
            const ev = JSON.parse(line);
            const u = ev.usage ?? ev.msg?.usage ?? ev.info?.total_token_usage;
            if (ev.type === "turn.completed" && u) for (const k of ["input_tokens", "cached_input_tokens", "output_tokens", "reasoning_output_tokens"]) usage[k] = (usage[k] ?? 0) + (u[k] ?? 0);
          } catch {}
        }
        if (r.error || r.status !== 0) throw new Error(`codex exited ${r.status ?? r.error?.code}`);
        return existsSync(last) ? readFileSync(last, "utf8") : "";
      }
      const r = spawnSync("claude", ["-p", "--output-format", "json", "--no-session-persistence", "--tools", "", "--strict-mcp-config", "--setting-sources", "project", "--disable-slash-commands", ...(model ? ["--model", model] : [])],
        { input: text, encoding: "utf8", timeout: 300_000, cwd: dir, maxBuffer: 64 * 1024 * 1024 });
      if (r.error || r.status !== 0) throw new Error(`claude exited ${r.status ?? r.error?.code}`);
      const j = JSON.parse(r.stdout || "{}");
      for (const k of ["input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens", "output_tokens"]) usage[k] = (usage[k] ?? 0) + (j.usage?.[k] ?? 0);
      usage.cost_usd = (usage.cost_usd ?? 0) + (j.total_cost_usd ?? 0);
      if (j.is_error) throw new Error("claude: an error result");
      return j.result ?? "";
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
}

const input = opt("--input");
const prs = input ? JSON.parse(readFileSync(input, "utf8")) : (opt("--sample") ? await newestMerged(Number(opt("--sample")), async (k) => gh(`repos/${repo}/pulls?state=closed&sort=updated&direction=desc&per_page=100&page=${k}`)) : all("--pr").map(Number));
if (!prs.length) throw new Error("give --pr N, --sample N or --input FILE");
if (args.includes("--fetch-only")) {
  const read = prs.map(readPr).filter((p) => p.merged_at);
  const text = JSON.stringify(read, null, 1) + "\n";
  if (out) writeFileSync(out, text);
  else stdout.write(text);
  process.exitCode = 0;
  await new Promise((r) => stdout.write("", r));
  process.exit(0);
}
if (out) writeFileSync(out, "");
for (const item of prs) {
  let pr;
  if (item === null || typeof item !== "object" ? typeof item !== "number" : !Number.isSafeInteger(item.number)) { console.error("an entry that isn't a pull request, skipped"); process.exitCode = 1; continue; }
  try { pr = typeof item === "object" ? item : readPr(item); }
  catch { console.error(`#${item}: could not be read, skipped`); process.exitCode = 1; continue; }
  const n = pr.number;
  // (the label keeps a change that isn't public off the site: an entry whose labels can't be read is never described)
  if (!Array.isArray(pr.labels) || !pr.labels.every((l) => typeof (typeof l === "string" ? l : l?.name) === "string")) { console.error(`#${n}: its labels aren't a list, no note written`); process.exitCode = 1; continue; }
  if (!pr.merged_at) { console.error(`#${n}: not merged, skipped`); continue; }
  if (noNote(pr)) { console.error(`#${n}: labelled ${NO_NOTE}, no note`); continue; }
  // (the labels read now, before the text goes to a model and again before its note is written: one can have been set since
  // the file was made, or while the model wrote.  Labels that can't be read are a label that may be there)
  const open = () => {
    let now = null;
    try { now = gh(`repos/${repo}/issues/${n}`).labels; } catch {}
    if (!Array.isArray(now) || !now.every((l) => typeof l?.name === "string")) { console.error(`#${n}: its labels couldn't be read again, no note written`); process.exitCode = 1; return false; }
    if (noNote({ labels: now })) { console.error(`#${n}: labelled ${NO_NOTE} now, no note`); return false; }
    return true;
  };
  const usage = {}, askModel = askWith(usage);
  // (before every run of the model, a second try's too)
  let shut = false;
  const ask = (text) => { if (shut || !open()) { shut = true; throw new Error("not to be described"); } return askModel(text); };
  const t0 = Date.now();
  const { note, source, refused, runFailed } = await makeNote(pr, ask, extra);
  if (shut) continue;
  if (runFailed) process.exitCode = 1;
  // (a model that couldn't be run says nothing about the change: no row, so the page says its description is coming and a
  // later run writes it, never "Internal change" for a whole batch because a sign-in had expired)
  if (runFailed && source !== "model") { console.error(`#${n}: the model run failed, no note written`); continue; }
  if (!note) { console.error(`#${n}: no note the gate allows, none written`); process.exitCode = 1; continue; }
  if (!open()) continue;
  const row = { pr: n, merged_at: pr.merged_at, merge_sha: pr.merge_sha, ...note, source, generator: source === "model" ? `${runner}${model ? ":" + model : ""}` : source, usage, seconds: Math.round((Date.now() - t0) / 1000), refused };
  const line = JSON.stringify(row);
  if (out) appendFileSync(out, line + "\n");
  else console.log(line);
  console.error(`#${n} ${source} [${note.tags.join(",")}] ${note.headline}`);
}
