// Fills the site's "What changed" tables (web/share/migrations/0024_site_changes.sql; read by web/deploys-db.ts) from
// what is already recorded: a deploy job runs it after its deploy is recorded, so it can't change or fail a deploy.
//   deploys: GitHub's own records of the mode's successful deploys (records.mjs: dev-site, prod-site), each one the
//     table doesn't have yet, or has with another deploy before it (a record that came late), so a run that failed is made
//     up by the next, and the first run fills in the past;
//   their pull requests: the commits between the deploy's commit and the one before it (GitHub's compare), on master's
//     first-parent line.  A pull request that landed in a batch is closed, not merged, on GitHub, so its own state says
//     nothing: the commit subjects do.  A batch (TRAINS) is followed into the commits it brought and isn't listed itself;
//   notes: scripts/change-notes/notes.jsonl of this checkout, a file reviewed like any other (scripts/change-notes/prepare.mjs
//     writes it, and scripts/test-change-notes.mjs checks and gates every line of it in CI).  Here only its shape is
//     checked: a file with a line that isn't a note exactly as that script writes it is refused whole.  A
//     pull request labelled no-change-note now has its note left out, whatever the file says; a note that is no longer in
//     the file is taken out of the table, all of them when the file is empty.  Without the file the notes stay as they are.
// FAIL CLOSED: a list not read to its end, a deploy whose commits don't follow the one before, or an answer that isn't
// as expected stops the run before that deploy is written; a deploy is one statement, whole or not at all.
//   node web/cloud/deploy/site-changes.mjs dev|prod      (env GITHUB_TOKEN, REPO, CLOUDFLARE_API_TOKEN,
//                                                         CLOUDFLARE_ACCOUNT_ID)
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { makeGitHub } from "../auto-dev/github.mjs";
import { CONFIG, dbIds } from "./d1-migrate.mjs";

const SHA = /^[0-9a-f]{40}$/, RUN = /^[0-9]{1,20}$/;
export const NOTES_FILE = fileURLToPath(new URL("../../../scripts/change-notes/notes.jsonl", import.meta.url));
export const TRAINS = /^(?:batch|pins|core-api)\//;
// (a batch that landed squashed: one commit, whose own commits only its pull request still has)
const SQUASHED = /^Train \S+: (\d+) reviewed (?:\S.* )?PRs? \(#([1-9]\d*)\)$/;
const subjectOf = (c) => String(c.commit.message).split("\n")[0];
const MERGE = /^Merge pull request #([1-9]\d*)(?: from [^/\s]+\/(\S+)$)?/, named = (subject) => Number(MERGE.exec(subject)?.[1] ?? /\(#([1-9]\d*)\)$/.exec(subject)?.[1] ?? 0);
// (a pull request's own title may run over two lines, with its number on the second.  Read so only for a commit within a
// batch: one on master's own line is looked up on GitHub when its first line names none)
const ownNumber = (c) => {
  const title = String(c.commit.message).trimStart().split(/\n\s*\n/)[0].split("\n").map((l) => l.trim());
  return named(subjectOf(c)) || named(title[0]) || named(title.join(" "));
};

/** The pull requests that landed in `commits` (a compare's: { sha, parents, commit }), up to `head`: each commit of its
 * first-parent line brings what can be reached from it and not from the one before; a batch's merge is followed along
 * its own line in what it brought.  -> [{ number, merged_at }], newest first, each at the time its commit reached that line. */
export function landed(commits, head) {
  const by = new Map(commits.map((c) => [c.sha, c])), line = [], seen = new Set(), got = new Set();
  let out = [];
  for (let c = by.get(head); c && line.length < by.size; c = by.get(c.parents?.[0]?.sha)) line.push(c);
  // (oldest first: a pull request named twice keeps the time it first landed)
  for (const top of line.reverse()) {
    const brought = new Set(), todo = [top.sha], mine = [];
    while (todo.length) {
      const sha = todo.pop();
      if (seen.has(sha) || !by.has(sha)) continue;
      seen.add(sha); brought.add(sha);
      for (const p of by.get(sha).parents ?? []) todo.push(p.sha);
    }
    const at = new Date(top.commit.committer.date).toISOString(), lines = [top.sha], done = new Set();
    while (lines.length) for (let c = by.get(lines.pop()); c && brought.has(c.sha) && !done.has(c.sha); c = by.get(c.parents?.[0]?.sha)) {
      done.add(c.sha);
      const subject = subjectOf(c), merge = MERGE.exec(subject);
      if (merge?.[2] && TRAINS.test(merge[2])) { for (const p of c.parents.slice(1)) lines.push(p.sha); continue; }
      for (const n of c.landed ?? [c === top ? named(subject) : ownNumber(c)]) if (n && !got.has(n)) { got.add(n); mine.push({ number: n, merged_at: at }); }
    }
    out = [...mine, ...out];
  }
  return out;
}

/** The pull requests in a batch that landed squashed, from its own commits: as many as it says, or, when it doesn't say
 * (`count` null), one for each commit that isn't a merge or a stamp. */
async function ofBatch(gh, repo, number, count) {
  const { items, complete } = await gh.list(`/repos/${repo}/pulls/${number}/commits`, null, { maxPages: 5 });
  // (master merged into the batch names none; a pull request that isn't named leaves the count short)
  const names = items.map(ownNumber), got = [...new Set(names.filter(Boolean))];
  const all = count === null ? items.every((x, i) => names[i] || x.parents?.length > 1 || /^(?:wasm\/pins\.json|Core API level \d+): /.test(subjectOf(x))) : got.length === count;
  if (!complete || !all) throw new Error(`the ${count === null ? "" : count + " "}pull requests of the squashed batch #${number} weren't read`);
  return got;
}

/** The commits after `from` up to `to`, all of them; [] when `to` is `from` or before it (a deploy of an older
 * commit brings nothing new). */
export async function between(gh, repo, from, to) {
  if (from === to) return [];
  const commits = [];
  let total = null;
  for (let page = 1; page <= 100; page++) {
    const d = await gh.get(`/repos/${repo}/compare/${from}...${to}?per_page=100&page=${page}`);
    if (d?.status === "behind" || d?.status === "identical") return [];
    if (d?.status !== "ahead" || !Array.isArray(d.commits) || !Number.isSafeInteger(d.total_commits)) throw new Error(`the commits from ${from.slice(0, 8)} to ${to.slice(0, 8)} aren't one line (${d?.status})`);
    total = d.total_commits;
    commits.push(...d.commits);
    if (!d.commits.length || commits.length >= total) break;
  }
  // (each batch that landed squashed, with the pull requests of its own commits: as many as it says)
  for (const c of commits) {
    const m = SQUASHED.exec(subjectOf(c));
    if (!m) continue;
    c.landed = await ofBatch(gh, repo, m[2], Number(m[1]));
  }
  if (new Set(commits.map((c) => c.sha)).size !== total) throw new Error(`${commits.length} of ${total} commits read from ${from.slice(0, 8)} to ${to.slice(0, 8)}`);
  // (and their first-parent line must lead from `to` back to `from`: a commit missing from it would hide what it brought)
  const by = new Map(commits.map((c) => [c.sha, c]));
  let at = to;
  for (let k = 0; k < commits.length && by.has(at); k++) {
    const c = by.get(at);
    // (a squash whose title was edited may not say its pull request: GitHub knows whose commit it is, or that it is none's)
    if (!c.landed && !named(subjectOf(c))) {
      const prs = await gh.get(`/repos/${repo}/commits/${at}/pulls?per_page=100`);
      if (!Array.isArray(prs)) throw new Error(`the pull request of the commit ${at.slice(0, 8)} wasn't read`);
      c.landed = [];
      const said = /^Train \S+: (\d+) reviewed /.exec(subjectOf(c));
      for (const p of prs) if (p?.merge_commit_sha === at && p.merged_at && Number.isSafeInteger(p.number)) c.landed.push(...(said || TRAINS.test(p.head?.ref ?? "") ? await ofBatch(gh, repo, p.number, said ? Number(said[1]) : null) : [p.number]));
    }
    at = c.parents?.[0]?.sha;
  }
  if (at !== from) throw new Error(`the commits from ${from.slice(0, 8)} to ${to.slice(0, 8)} don't lead from one to the other`);
  return commits;
}

/** The mode's successful deploys, oldest first: { id, run_id, at_ms, core, n }, id the record's own (a run made again
 * has a record each time).  `known`: ids whose status isn't asked for again (they are in the table, so they succeeded). */
export async function deploysOf(gh, repo, mode, known = new Set()) {
  const { items, complete } = await gh.list(`/repos/${repo}/deployments?environment=${mode}-site`, null, { maxPages: 50, toEmpty: true });
  if (!complete) throw new Error("the deploy records weren't read to their end");
  const out = [];
  for (const d of [...items].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || a.id - b.id)) {
    const p = d.payload && typeof d.payload === "object" ? d.payload : {};
    const run = String(p.run_id ?? "");
    // (a stop's or a failure's payload has no release n; the hand-made first record no run)
    if (d.creator?.login !== "github-actions[bot]" || !SHA.test(p.core ?? "") || !Number.isSafeInteger(p.n) || p.n < 1 || !RUN.test(run) || !Number.isSafeInteger(d.id)) continue;
    if (!known.has(d.id)) {
      const st = await gh.get(`/repos/${repo}/deployments/${d.id}/statuses?per_page=1`);
      // (GitHub turns a success into "inactive" once a later deploy of the environment succeeds: it did succeed)
      if (st?.[0]?.state !== "success" && st?.[0]?.state !== "inactive") continue;
    }
    out.push({ id: d.id, run_id: run, at_ms: Date.parse(d.created_at), core: p.core, n: p.n });
  }
  return out;
}

/** The notes in the file's text, or an error: every line one of them, exactly as prepare.mjs writes it (so no field twice,
 * none but these five), and shaped as the page would show it (web/deploys.ts parseNote; the tags' names and the finer
 * rules are CI's to check).  [] for an empty file: none any more. */
export function notesOf(text) {
  const s = (x, max) => typeof x === "string" && x.trim() !== "" && x.length <= max && x.isWellFormed() && !/[^\P{Cc}\t\n\r]/u.test(x);
  const good = (x) => x && typeof x === "object" && Number.isSafeInteger(x.number) && x.number > 0 && s(x.headline, 100) && s(x.summary, 450)
    && Array.isArray(x.tags) && x.tags.length >= 1 && x.tags.length <= 4 && x.tags.every((t) => s(t, 24)) && new Set(x.tags).size === x.tags.length
    && (x.audience === "user" || x.audience === "internal") && (x.audience === "internal") === x.tags.includes("internal");
  const bad = (n) => { throw new Error(`the notes file's line ${n} isn't a note as it is written, or is a second one: the notes stay as they are`); };
  const notes = [], seen = new Set(), lines = text.split("\n");
  // (each line ends in a line end; the text after the last is empty)
  if (lines.pop() !== "") bad(lines.length + 1);
  for (const [i, l] of lines.entries()) {
    let x = null;
    try { x = JSON.parse(l); } catch {}
    if (!good(x) || seen.has(x.number) || l !== JSON.stringify({ number: x.number, headline: x.headline, summary: x.summary, tags: x.tags, audience: x.audience })) bad(i + 1);
    seen.add(x.number);
    notes.push(x);
  }
  return notes;
}

/** The notes file's text, or null when there is no such file; an error when it can't be read or isn't UTF-8. */
export const textOf = (file) => (existsSync(file) ? new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(readFileSync(file)) : null);

/** The pull requests that have no note, labelled so now: all of them, or an error (a list cut short would publish one). */
export async function hiddenNow(gh, repo) {
  const { items, complete } = await gh.list(`/repos/${repo}/issues?state=all&labels=no-change-note`, null, { maxPages: 50, toEmpty: true });
  if (!complete || !items.every((x) => Number.isSafeInteger(x?.number))) throw new Error("the pull requests without a note weren't read to their end: the notes stay as they are");
  return new Set(items.map((x) => x.number));
}

/** The D1 database over Cloudflare's API: q(sql, params) -> rows.  An error says its status and codes, no more. */
export function makeD1({ account, id, token, fetch = globalThis.fetch }) {
  return async (sql, params = []) => {
    const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${id}/query`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ sql, params }) });
    let d = null;
    try { d = await r.json(); } catch {}
    if (!r.ok || d?.success !== true || !Array.isArray(d.result) || !Array.isArray(d.result[0]?.results)) throw new Error(`D1 answered ${r.status}${Array.isArray(d?.errors) ? ` (codes ${d.errors.map((e) => Number(e?.code)).join(", ")})` : ""}`);
    return d.result[0].results;
  };
}

const PUT_NOTES = `INSERT INTO change_notes (number, headline, summary, tags, audience)
SELECT value->>'$.number', value->>'$.headline', value->>'$.summary', value->'$.tags', value->>'$.audience' FROM json_each(?1) WHERE true
ON CONFLICT (number) DO UPDATE SET headline = excluded.headline, summary = excluded.summary, tags = excluded.tags, audience = excluded.audience`;

/** `read`: gives the notes file's text, or null when there is none.  It is called only once the deploys are written, so a
 * file that can't be read, or is refused, costs the list no deploy; and a list of deploys that fails doesn't keep a note
 * up that has been taken back: the notes are stored all the same, and then the run fails. */
export async function sync({ gh, repo, mode, q, read = () => null, log = console.log }) {
  const tables = await q("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('site_deploys', 'change_notes')");
  if (tables.length !== 2) { log("the tables aren't in this database yet (0024_site_changes.sql): nothing written"); return { deploys: 0, notes: 0, removed: 0 }; }
  let added = 0, refused = null;
  async function putDeploys() {
    const known = new Map((await q("SELECT id, previous_core FROM site_deploys")).map((r) => [r.id, r.previous_core]));
    const deploys = await deploysOf(gh, repo, mode, known);
    for (let i = 0; i < deploys.length; i++) {
      const d = deploys[i], prev = i ? deploys[i - 1].core : null;
      if (known.has(d.id) && known.get(d.id) === prev) continue;
      // (the first deploy recorded has none before it to compare with: listed without changes)
      const prs = prev ? landed(await between(gh, repo, prev, d.core), d.core) : [];
      await q("INSERT INTO site_deploys (id, run_id, env, at_ms, core, previous_core, n, prs) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8) ON CONFLICT (id) DO UPDATE SET previous_core = excluded.previous_core, prs = excluded.prs", [d.id, d.run_id, mode, d.at_ms, d.core, prev, d.n, JSON.stringify(prs)]);
      added++;
      log(`deploy ${d.n} (${d.core.slice(0, 8)}, run ${d.run_id}): ${prs.length} pull requests`);
    }
  }
  try { await putDeploys(); } catch (err) { refused = err; log(`the deploys stop here: ${err.message}`); }
  const text = read();
  if (text === null) { log("no notes file: the notes stay as they are"); if (refused) throw refused; return { deploys: added, notes: 0, removed: 0 }; }
  const file = notesOf(text), hidden = file.length ? await hiddenNow(gh, repo) : new Set(), notes = file.filter((x) => !hidden.has(x.number));
  const gone = await q("DELETE FROM change_notes WHERE number NOT IN (SELECT value FROM json_each(?1)) RETURNING number", [JSON.stringify(notes.map((x) => x.number))]);
  for (let i = 0; i < notes.length; i += 200) await q(PUT_NOTES, [JSON.stringify(notes.slice(i, i + 200))]);
  log(`notes: ${notes.length} stored, ${gone.length} removed, ${file.length - notes.length} labelled no-change-note`);
  if (refused) throw refused;
  return { deploys: added, notes: notes.length, removed: gone.length };
}

export async function main(mode, e, { fetch = globalThis.fetch, file = NOTES_FILE, log = console.log } = {}) {
  for (const k of ["GITHUB_TOKEN", "REPO", "CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"]) if (!e[k]) throw new Error(`${k} isn't set`);
  const ids = dbIds(readFileSync(CONFIG, "utf8"), mode);
  if (ids.reason) throw new Error(ids.reason);
  return sync({ gh: makeGitHub({ token: e.GITHUB_TOKEN, fetch }), repo: e.REPO, mode, q: makeD1({ account: e.CLOUDFLARE_ACCOUNT_ID, id: ids.share, token: e.CLOUDFLARE_API_TOKEN, fetch }), read: () => textOf(file), log });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await main(process.argv[2], process.env);
  } catch (err) {
    console.error(`FAILED: ${err.message}`);
    process.exit(1);
  }
}
