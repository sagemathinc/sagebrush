#!/usr/bin/env node
// The queue hold's two writes, which the workflow's own token can't make (scripts/queue-health.mjs opens and closes the
// master-red issues): run from a person's admin login, every few minutes.  Dry run by default; --apply writes.
//   1. QUEUE_HOLD, the repository variable ci.yml's changes job reads: the lowest open master-red issue's number while
//      any is open, deleted when none is.
//   2. When none is open: the pull requests each recently cleared issue held are queued again (those still open, not
//      merged, not drafts, not queued already), and the issue gets a marker comment so it is done once.
// Only issues the workflow's bot wrote and alone ever edited are read (queue-health.mjs botOnly: author, editor and the
// body's whole edit history): an edited body could name any pull request.  But every open master-red issue the bot
// opened holds the queue, touched or not: an edit never lifts the hold.  The once-only marker is a comment this
// login itself posted and nobody edited, found on any page (SEC H2 on #3331).  Nothing else is touched.
//   plan({ gh, repo, now }) -> { hold: { from, to }, requeue: [{ issue, prs: [{ n, action, why }] }] }
//   node scripts/queue-health-apply.mjs [--apply] [--repo owner/name]   (gh signed in with admin on the repository)
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { LABEL, PROVENANCE_QUERY, botOnly, parseBlock, titleFor } from "./queue-health.mjs";

export const VARIABLE = "QUEUE_HOLD";
export const MARKER = "<!-- queue-health requeued -->";
// (pages of 100 closed master-red issues read for re-queueing; a full last page stops planning, nothing written)
export const MAX_ISSUE_PAGES = 10;
// (pages of 100 issues the bot opened read for the hold; a full last page stops planning)
export const MAX_CANDIDATE_PAGES = 30;

// gh(args, input?) -> parsed JSON (or null for an empty answer); throws with the HTTP status in its message on failure
export function ghCli(args, input) {
  const out = execFileSync("gh", args, { encoding: "utf8", input, stdio: ["pipe", "pipe", "pipe"] });
  return out.trim() ? JSON.parse(out) : null;
}

const graphql = (gh, query, vars) => gh(["api", "graphql", "-f", `query=${query}`, ...Object.entries(vars).flatMap(([k, v]) => [typeof v === "number" ? "-F" : "-f", `${k}=${v}`])]);

// The master-red issues in a state the bot wrote and last edited, with their blocks
function botIssues(gh, repo, state) {
  const [owner, name] = repo.split("/");
  const out = [];
  for (let page = 1; ; page++) {
    if (page > MAX_ISSUE_PAGES) throw new Error(`more than ${MAX_ISSUE_PAGES * 100} ${state} master-red issues: they can't all be read; nothing written`);
    const list = gh(["api", `repos/${repo}/issues?state=${state}&labels=${LABEL}&per_page=100&page=${page}`]) ?? [];
    for (const i of list) {
      if (i?.pull_request || i?.user?.login !== "github-actions[bot]") continue;
      // (trusted: its body the bot's alone, so its held list can be planned from; an issue whose body or title anyone
      // else touched plans nothing, but its markers, this login's own unedited comments, still count: Codex on #3331)
      const block = parseBlock(i.body);
      let trusted = Boolean(block) && i.title === titleFor(block.job);
      if (trusted) trusted = botOnly(graphql(gh, PROVENANCE_QUERY, { o: owner, n: name, i: i.number })?.data?.repository?.issue);
      out.push({ number: i.number, block: trusted ? block : null });
    }
    if (list.length < 100) break;
  }
  return out;
}

// Which issues hold the queue.  Not the issue's current, mutable fields (its label, open or closed, its title: anyone who
// manages issues can change them), but its lifecycle as the trusted actors made it (SEC on #3331): the workflow's bot
// and the login running this script, which can set the variable itself anyway.  An issue holds when the bot opened it
// with a "Master is red: " title, the master-red label was last added (not removed) by a trusted actor, and its last
// close or reopen by a trusted actor left it open.  Events by anyone else are ignored, so a person can neither make a
// hold (label or reopen a bot issue) nor end one (close or unlabel it).  The body plays no part: a touched body
// supplies nothing to queue again, but its issue still holds (fail closed).
export const LIFECYCLE_QUERY = "query($o:String!,$n:String!,$i:Int!,$c:String){repository(owner:$o,name:$n){issue(number:$i){author{login} title timelineItems(first:100,after:$c,itemTypes:[LABELED_EVENT,UNLABELED_EVENT,CLOSED_EVENT,REOPENED_EVENT,RENAMED_TITLE_EVENT]){totalCount pageInfo{hasNextPage endCursor} nodes{__typename ... on LabeledEvent{actor{login} label{name}} ... on UnlabeledEvent{actor{login} label{name}} ... on ClosedEvent{actor{login}} ... on ReopenedEvent{actor{login}} ... on RenamedTitleEvent{previousTitle}}}}}}";
const BOT_ACTORS = new Set(["github-actions", "github-actions[bot]"]);
// (issue: author, title, and timelineItems.nodes, the whole timeline of those event types; complete: false when it
// couldn't all be read, which holds, fail closed)
export function holds(issue, me, complete = true) {
  if (!issue || !BOT_ACTORS.has(issue.author?.login)) return false;
  const t = issue.timelineItems;
  if (!complete || !t || !Array.isArray(t.nodes)) return true;
  const renames = t.nodes.filter((e) => e?.__typename === "RenamedTitleEvent");
  const firstTitle = renames.length ? renames[0].previousTitle : issue.title;
  if (!String(firstTitle ?? "").startsWith("Master is red: ")) return false;
  const trusted = (e) => BOT_ACTORS.has(e?.actor?.login) || (me && e?.actor?.login === me);
  let labelled = false, open = true;
  for (const e of t.nodes) {
    if (!trusted(e)) continue;
    if (e.__typename === "LabeledEvent" && e.label?.name === LABEL) labelled = true;
    if (e.__typename === "UnlabeledEvent" && e.label?.name === LABEL) labelled = false;
    if (e.__typename === "ClosedEvent") open = false;
    if (e.__typename === "ReopenedEvent") open = true;
  }
  return labelled && open;
}
function holders(gh, repo, me) {
  const [owner, name] = repo.split("/");
  const out = [];
  // (every issue the bot opened, open or closed, as a person may have closed a real one; all of them or none: a scan
  // that fills its last page may have missed an older holder, so planning stops there and nothing is written, fail
  // closed (SEC on #3331))
  const candidates = [];
  for (let page = 1; ; page++) {
    if (page > MAX_CANDIDATE_PAGES) throw new Error(`more than ${MAX_CANDIDATE_PAGES * 100} issues the bot opened: the hold can't be computed; nothing written`);
    const list = gh(["api", `repos/${repo}/issues?creator=github-actions%5Bbot%5D&state=all&per_page=100&page=${page}`]) ?? [];
    candidates.push(...list);
    if (list.length < 100) break;
  }
  {
    for (const i of candidates) {
      if (i?.pull_request || i?.user?.login !== "github-actions[bot]" || !Number.isSafeInteger(i?.number)) continue;
      // (the whole timeline, up to 10 pages of 100; more is unread, and holds)
      let issue = null, nodes = [], complete = false, cursor = "";
      for (let pg = 0; pg < 10; pg++) {
        const q = graphql(gh, LIFECYCLE_QUERY, { o: owner, n: name, i: i.number, ...(cursor ? { c: cursor } : {}) });
        issue = q?.data?.repository?.issue;
        const t = issue?.timelineItems;
        if (!t || !Array.isArray(t.nodes)) break;
        nodes.push(...t.nodes);
        if (!t.pageInfo?.hasNextPage) { complete = nodes.length === t.totalCount; break; }
        cursor = t.pageInfo.endCursor;
      }
      if (holds(issue ? { ...issue, timelineItems: { nodes } } : null, me, complete)) out.push(i.number);
    }
  }
  return out;
}

export function plan({ gh, repo, now = new Date() }) {
  const me = String(gh(["api", "user"])?.login ?? "");
  if (!me) throw new Error("gh isn't signed in");
  const open = holders(gh, repo, me);
  let current = "";
  try {
    current = String(gh(["api", `repos/${repo}/actions/variables/${VARIABLE}`])?.value ?? "");
  } catch (e) {
    if (!/404|Not Found/.test(String(e?.message ?? e))) throw e;
  }
  const want = open.length ? String(Math.min(...open)) : "";
  const result = { hold: { from: current, to: want }, requeue: [] };
  if (want) return result;
  // (the requeue's reads can fail, a 503 say; the hold's removal doesn't wait on them: it is applied, and the requeue,
  // which writes nothing until it is planned whole, is tried again on the next run, Codex on #3331)
  try {
    result.requeue = requeuePlan(gh, repo, me);
  } catch (e) {
    result.requeueError = String(e?.message ?? e).split("\n")[0].slice(0, 200);
  }
  return result;
}

function requeuePlan(gh, repo, me) {
  const requeue = [];
  // (every cleared issue, however long ago it closed: a hold can outlast any window, and an issue cleared early in it
  // still holds pull requests to queue again when it lifts, Codex on #3331; the per-PR markers keep this idempotent)
  const [owner, name] = repo.split("/");
  // (a pull request listed by several cleared issues, overlapping incidents, is planned once: Codex on #3331)
  const planned = new Map();
  const closed = botIssues(gh, repo, "closed").sort((a, b) => a.number - b.number);
  const cleared = closed.filter((i) => i.block?.cleared);
  // (the pull requests handled for each issue: those this login's own unedited marker comments list as queued again or
  // not queued, on that issue or on another whose line names it as also covered; a group held after the clear joins
  // the list later and is handled on the next run: Codex on #3331)
  // (markers are written only on cleared issues, so a closed issue whose trusted block says it was never cleared has
  // none and isn't read: a failed read of its comments can't hold up the requeue, Codex on #3331.  An issue whose body
  // someone else touched may have been cleared before the edit, so its markers are still read.)
  const handled = new Map(closed.map((i) => [i.number, new Set()]));
  for (const i of closed.filter((x) => !x.block || x.block.cleared)) {
    for (let page = 1; page <= 30; page++) {
      const comments = gh(["api", `repos/${repo}/issues/${i.number}/comments?per_page=100&page=${page}`]) ?? [];
      for (const c of comments) {
        if (c?.user?.login !== me || c?.created_at !== c?.updated_at || !String(c?.body ?? "").startsWith(MARKER)) continue;
        for (const m of String(c.body).matchAll(/^- #([1-9][0-9]*): (?:queued again|not queued)(?: \[also((?: #[1-9][0-9]*)+)\])?/gm)) {
          for (const k of [i.number, ...(m[2] ?? "").split(" #").filter(Boolean).map(Number)]) handled.get(k)?.add(Number(m[1]));
        }
      }
      if (comments.length < 100) break;
      if (page === 30) throw new Error(`#${i.number} has more than 3000 comments: not re-queued`);
    }
  }
  for (const i of cleared) {
    // (one requeue releases every issue it was planned for: its line on the first names the others, so a marker write
    // failing on a later one can't queue the pull request a second time, Codex on #3331.  Named, not inferred from
    // times: a marker and a close in the same second can't be ordered, SEC on #3331.  A pull request held again by an
    // issue no line names is queued again.)
    const remaining = i.block.held.filter((n) => !handled.get(i.number).has(n));
    if (!remaining.length) continue;
    const prs = [];
    for (const n of remaining) {
      // (not a skip: it isn't handled until the issue it's planned with records it, so a failed enqueue there is tried
      // again; its line here names that issue and counts as nothing)
      if (planned.has(n)) { const first = planned.get(n); first.pr.also.push(i.number); prs.push({ n, action: "with", issue: first.issue }); continue; }
      const q = graphql(gh, "query($o:String!,$n:String!,$p:Int!){repository(owner:$o,name:$n){pullRequest(number:$p){id state isDraft isInMergeQueue baseRefName}}}", { o: owner, n: name, p: n });
      const pr = q?.data?.repository?.pullRequest;
      let entry;
      if (!pr) entry = { n, action: "skip", why: "not found" };
      else if (pr.state !== "OPEN") entry = { n, action: "skip", why: pr.state.toLowerCase() };
      else if (pr.isDraft) entry = { n, action: "skip", why: "draft" };
      else if (pr.isInMergeQueue) entry = { n, action: "skip", why: "queued already" };
      else if (pr.baseRefName !== "master") entry = { n, action: "skip", why: `base ${pr.baseRefName}` };
      else entry = { n, action: "enqueue", id: pr.id };
      entry.also = [];
      planned.set(n, { issue: i.number, pr: entry });
      prs.push(entry);
    }
    requeue.push({ issue: i.number, prs });
  }
  return requeue;
}

export function apply({ gh, repo, p }) {
  const done = [];
  const { from, to } = p.hold;
  if (to && to !== from) {
    if (from) gh(["api", "-X", "PATCH", `repos/${repo}/actions/variables/${VARIABLE}`, "-f", `name=${VARIABLE}`, "-f", `value=${to}`]);
    else gh(["api", "-X", "POST", `repos/${repo}/actions/variables`, "-f", `name=${VARIABLE}`, "-f", `value=${to}`]);
    done.push(`${VARIABLE} = ${to}`);
  } else if (!to && from) {
    gh(["api", "-X", "DELETE", `repos/${repo}/actions/variables/${VARIABLE}`]);
    done.push(`${VARIABLE} deleted`);
  }
  for (const r of p.requeue) {
    // (the marker only once every pull request is queued or terminally skipped: a failed enqueue, a 503 say, is tried
    // again on the next run, TESTS-R2 on #3331)
    const lines = [];
    let failed = 0;
    for (const pr of r.prs) {
      if (pr.action === "with") { lines.push(`- #${pr.n}: handled with #${pr.issue}`); continue; }
      // (the other issues this one releases, right after the outcome, where nothing else can stand)
      const also = pr.also?.length ? ` [also${pr.also.map((k) => ` #${k}`).join("")}]` : "";
      if (pr.action !== "enqueue") { lines.push(`- #${pr.n}: not queued${also} (${pr.why})`); continue; }
      try {
        graphql(gh, "mutation($id:ID!){enqueuePullRequest(input:{pullRequestId:$id}){mergeQueueEntry{position}}}", { id: pr.id });
        lines.push(`- #${pr.n}: queued again${also}`);
      } catch (e) {
        failed++;
        lines.push(`- #${pr.n}: queueing failed (${String(e?.message ?? e).split("\n")[0].slice(0, 120)})`);
      }
    }
    // (the marker lists only what is handled; a failed enqueue isn't listed, so the next run tries it again)
    const settled = lines.filter((l) => !l.includes("queueing failed"));
    if (settled.length) gh(["api", "-X", "POST", `repos/${repo}/issues/${r.issue}/comments`, "-f", `body=${MARKER}\nMaster is green again; the pull requests this hold stopped:\n${settled.join("\n")}`]);
    done.push(failed ? `#${r.issue}: ${settled.length} handled, ${failed} enqueue(s) failed, tried again next run (${lines.join("; ")})` : `#${r.issue}: ${lines.length} pull request(s) handled`);
  }
  return done;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const args = process.argv.slice(2);
  const repo = args.includes("--repo") ? args[args.indexOf("--repo") + 1] : "sagemathinc/sagebrush";
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo ?? "")) throw new Error("--repo owner/name");
  const p = plan({ gh: ghCli, repo });
  console.log(`hold: ${p.hold.from || "(none)"} -> ${p.hold.to || "(none)"}`);
  for (const r of p.requeue) for (const pr of r.prs) console.log(`#${r.issue} held #${pr.n}: ${pr.action}${pr.why ? ` (${pr.why})` : pr.issue ? ` #${pr.issue}` : ""}`);
  // (the hold is still applied; the run fails so the skipped requeue shows, and the next run tries it again)
  if (p.requeueError) { console.log(`requeue not planned: ${p.requeueError}; tried again next run`); process.exitCode = 1; }
  if (!args.includes("--apply")) {
    console.log("dry run: nothing written (--apply writes)");
  } else {
    for (const line of apply({ gh: ghCli, repo, p })) console.log(`done: ${line}`);
  }
}
