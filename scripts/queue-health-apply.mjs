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
// (cleared issues looked at for re-queueing: closed within this many hours)
export const RECENT_HOURS = 48;

// gh(args, input?) -> parsed JSON (or null for an empty answer); throws with the HTTP status in its message on failure
export function ghCli(args, input) {
  const out = execFileSync("gh", args, { encoding: "utf8", input, stdio: ["pipe", "pipe", "pipe"] });
  return out.trim() ? JSON.parse(out) : null;
}

const graphql = (gh, query, vars) => gh(["api", "graphql", "-f", `query=${query}`, ...Object.entries(vars).flatMap(([k, v]) => [typeof v === "number" ? "-F" : "-f", `${k}=${v}`])]);

// The master-red issues in a state the bot wrote and last edited, with their blocks
function botIssues(gh, repo, state, since) {
  const [owner, name] = repo.split("/");
  const out = [];
  for (let page = 1; page <= 10; page++) {
    const list = gh(["api", `repos/${repo}/issues?state=${state}&labels=${LABEL}&per_page=100&page=${page}${since ? `&since=${since}` : ""}`]) ?? [];
    for (const i of list) {
      if (i?.pull_request || i?.user?.login !== "github-actions[bot]") continue;
      const block = parseBlock(i.body);
      if (!block || i.title !== titleFor(block.job)) continue;
      const e = graphql(gh, PROVENANCE_QUERY, { o: owner, n: name, i: i.number });
      if (!botOnly(e?.data?.repository?.issue)) continue;
      out.push({ number: i.number, closed_at: i.closed_at, block });
    }
    if (list.length < 100) break;
  }
  return out;
}

// The open issues that hold the queue: every open master-red issue the bot opened, whether or not its body can still be
// trusted.  A touched body supplies nothing (no pull requests, no block), but it still holds: an edit must never lift
// the hold (SEC on #3331, fail closed).  A person closes such an issue when master is green.
function holders(gh, repo) {
  const out = [];
  for (let page = 1; page <= 10; page++) {
    const list = gh(["api", `repos/${repo}/issues?state=open&labels=${LABEL}&per_page=100&page=${page}`]) ?? [];
    for (const i of list) if (!i?.pull_request && i?.user?.login === "github-actions[bot]" && Number.isSafeInteger(i?.number)) out.push(i.number);
    if (list.length < 100) break;
  }
  return out;
}

export function plan({ gh, repo, now = new Date() }) {
  const open = holders(gh, repo);
  let current = "";
  try {
    current = String(gh(["api", `repos/${repo}/actions/variables/${VARIABLE}`])?.value ?? "");
  } catch (e) {
    if (!/404|Not Found/.test(String(e?.message ?? e))) throw e;
  }
  const want = open.length ? String(Math.min(...open)) : "";
  const result = { hold: { from: current, to: want }, requeue: [] };
  if (want) return result;
  const since = new Date(now.getTime() - RECENT_HOURS * 3600_000).toISOString();
  const [owner, name] = repo.split("/");
  const me = String(gh(["api", "user"])?.login ?? "");
  if (!me) throw new Error("gh isn't signed in");
  for (const i of botIssues(gh, repo, "closed", since)) {
    if (!i.block.cleared || !i.closed_at || i.closed_at < since) continue;
    let marked = false;
    for (let page = 1; page <= 30 && !marked; page++) {
      const comments = gh(["api", `repos/${repo}/issues/${i.number}/comments?per_page=100&page=${page}`]) ?? [];
      marked = comments.some((c) => c?.user?.login === me && c?.created_at === c?.updated_at && String(c?.body ?? "").startsWith(MARKER));
      if (comments.length < 100) break;
      if (page === 30) throw new Error(`#${i.number} has more than 3000 comments: not re-queued`);
    }
    if (marked) continue;
    const prs = [];
    for (const n of i.block.held) {
      const q = graphql(gh, "query($o:String!,$n:String!,$p:Int!){repository(owner:$o,name:$n){pullRequest(number:$p){id state isDraft isInMergeQueue baseRefName}}}", { o: owner, n: name, p: n });
      const pr = q?.data?.repository?.pullRequest;
      if (!pr) prs.push({ n, action: "skip", why: "not found" });
      else if (pr.state !== "OPEN") prs.push({ n, action: "skip", why: pr.state.toLowerCase() });
      else if (pr.isDraft) prs.push({ n, action: "skip", why: "draft" });
      else if (pr.isInMergeQueue) prs.push({ n, action: "skip", why: "queued already" });
      else if (pr.baseRefName !== "master") prs.push({ n, action: "skip", why: `base ${pr.baseRefName}` });
      else prs.push({ n, action: "enqueue", id: pr.id });
    }
    result.requeue.push({ issue: i.number, prs });
  }
  return result;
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
    // again on the next run, for as long as the issue is recent, TESTS-R2 on #3331)
    const lines = [];
    let failed = 0;
    for (const pr of r.prs) {
      if (pr.action !== "enqueue") { lines.push(`- #${pr.n}: not queued (${pr.why})`); continue; }
      try {
        graphql(gh, "mutation($id:ID!){enqueuePullRequest(input:{pullRequestId:$id}){mergeQueueEntry{position}}}", { id: pr.id });
        lines.push(`- #${pr.n}: queued again`);
      } catch (e) {
        failed++;
        lines.push(`- #${pr.n}: queueing failed (${String(e?.message ?? e).split("\n")[0].slice(0, 120)})`);
      }
    }
    if (failed) {
      done.push(`#${r.issue}: ${failed} enqueue(s) failed, tried again next run (${lines.join("; ")})`);
      continue;
    }
    gh(["api", "-X", "POST", `repos/${repo}/issues/${r.issue}/comments`, "-f", `body=${MARKER}\nMaster is green again; the pull requests this hold stopped:\n${lines.join("\n") || "- none"}`]);
    done.push(`#${r.issue}: ${lines.length} pull request(s) handled`);
  }
  return done;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const args = process.argv.slice(2);
  const repo = args.includes("--repo") ? args[args.indexOf("--repo") + 1] : "sagemathinc/sagebrush";
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo ?? "")) throw new Error("--repo owner/name");
  const p = plan({ gh: ghCli, repo });
  console.log(`hold: ${p.hold.from || "(none)"} -> ${p.hold.to || "(none)"}`);
  for (const r of p.requeue) for (const pr of r.prs) console.log(`#${r.issue} held #${pr.n}: ${pr.action}${pr.why ? ` (${pr.why})` : ""}`);
  if (!args.includes("--apply")) {
    console.log("dry run: nothing written (--apply writes)");
  } else {
    for (const line of apply({ gh: ghCli, repo, p })) console.log(`done: ${line}`);
  }
}
