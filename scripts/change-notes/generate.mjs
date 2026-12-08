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
//            kept outside the repository), --repo OWNER/NAME (default sagemathinc/sagebrush)
//
// A run is a fresh model session with no tools and no memory of the others (codex: read-only sandbox in an empty
// directory, nothing persisted; claude: -p, no session kept).  Its token use is recorded per note, for the cost.
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeNote } from "./notes.mjs";

const args = process.argv.slice(2);
const opt = (name, dflt = null) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : dflt; };
const all = (name) => args.flatMap((a, i) => (a === name ? [args[i + 1]] : []));
const repo = opt("--repo", "sagemathinc/sagebrush");
const runner = opt("--runner", "codex");
const model = opt("--model");
const out = opt("--out");
const extra = opt("--private") && existsSync(opt("--private")) ? readFileSync(opt("--private"), "utf8").split("\n").map((s) => s.trim()).filter(Boolean) : [];
if (!["codex", "claude"].includes(runner)) throw new Error(`--runner codex or claude, not ${runner}`);

const gh = (path) => JSON.parse(execFileSync("gh", ["api", path], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }));

/** A merged pull request as the generator needs it. */
function readPr(n) {
  const p = gh(`repos/${repo}/pulls/${n}`);
  const files = [];
  for (let page = 1; page <= 3; page++) {
    const f = gh(`repos/${repo}/pulls/${n}/files?per_page=100&page=${page}`);
    files.push(...f.map((x) => ({ filename: x.filename, additions: x.additions, deletions: x.deletions })));
    if (f.length < 100) break;
  }
  return { number: p.number, title: p.title, body: p.body ?? "", merged_at: p.merged_at, merge_sha: p.merge_commit_sha, files };
}

/** The newest n merged pull requests' numbers. */
function newestMerged(n) {
  const nums = [];
  for (let page = 1; nums.length < n && page <= 50; page++) {
    const ps = gh(`repos/${repo}/pulls?state=closed&sort=updated&direction=desc&per_page=100&page=${page}`);
    if (!ps.length) break;
    for (const p of ps) if (p.merged_at) nums.push([p.merged_at, p.number]);
  }
  return nums.sort((a, b) => b[0].localeCompare(a[0])).slice(0, n).map((x) => x[1]);
}

/** One fresh model run: its answer's text, and its token use (added into `usage`). */
function askWith(usage) {
  return async (text) => {
    const dir = mkdtempSync(join(tmpdir(), "sb-note-"));
    try {
      if (runner === "codex") {
        const last = join(dir, "last.txt");
        const r = spawnSync("codex", ["exec", "--skip-git-repo-check", "--ephemeral", "-s", "read-only", "-C", dir, "--json", "-o", last, ...(model ? ["-m", model] : []), "-"],
          { input: text, encoding: "utf8", timeout: 300_000, maxBuffer: 64 * 1024 * 1024 });
        for (const line of (r.stdout ?? "").split("\n")) {
          try {
            const ev = JSON.parse(line);
            const u = ev.usage ?? ev.msg?.usage ?? ev.info?.total_token_usage;
            if (ev.type === "turn.completed" && u) for (const k of ["input_tokens", "cached_input_tokens", "output_tokens", "reasoning_output_tokens"]) usage[k] = (usage[k] ?? 0) + (u[k] ?? 0);
          } catch {}
        }
        return existsSync(last) ? readFileSync(last, "utf8") : "";
      }
      const r = spawnSync("claude", ["-p", "--output-format", "json", "--no-session-persistence", ...(model ? ["--model", model] : [])],
        { input: text, encoding: "utf8", timeout: 300_000, cwd: dir, maxBuffer: 64 * 1024 * 1024 });
      const j = JSON.parse(r.stdout || "{}");
      for (const k of ["input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens", "output_tokens"]) usage[k] = (usage[k] ?? 0) + (j.usage?.[k] ?? 0);
      usage.cost_usd = (usage.cost_usd ?? 0) + (j.total_cost_usd ?? 0);
      if (j.is_error) throw new Error(`claude: ${j.result}`);
      return j.result ?? "";
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
}

const input = opt("--input");
const prs = input ? JSON.parse(readFileSync(input, "utf8")) : (opt("--sample") ? newestMerged(Number(opt("--sample"))) : all("--pr").map(Number));
if (!prs.length) throw new Error("give --pr N, --sample N or --input FILE");
if (args.includes("--fetch-only")) {
  const read = prs.map(readPr).filter((p) => p.merged_at);
  writeFileSync(out ?? "/dev/stdout", JSON.stringify(read, null, 1) + "\n");
  process.exit(0);
}
if (out) writeFileSync(out, "");
for (const item of prs) {
  const pr = typeof item === "object" ? item : readPr(item);
  const n = pr.number;
  if (!pr.merged_at) { console.error(`#${n}: not merged, skipped`); continue; }
  const usage = {};
  const t0 = Date.now();
  const { note, source, refused } = await makeNote(pr, askWith(usage), extra);
  const row = { pr: n, merged_at: pr.merged_at, merge_sha: pr.merge_sha, ...note, source, generator: source === "model" ? `${runner}${model ? ":" + model : ""}` : source, usage, seconds: Math.round((Date.now() - t0) / 1000), refused };
  const line = JSON.stringify(row);
  if (out) appendFileSync(out, line + "\n");
  else console.log(line);
  console.error(`#${n} ${source} [${note.tags.join(",")}] ${note.headline}`);
}
