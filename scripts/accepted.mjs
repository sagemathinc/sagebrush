#!/usr/bin/env node
// A reviewer's acceptance of a gate's findings, read from a pull request's comments at job time (never from the event
// payload).  It counts only as one whole comment from an allowed account, bound to the head it accepts:
//
//   records-accepted <the head's 40-hex sha>
//   <class>: <reason>
//   ...
//
// one line per accepted class, its reason searchable later.  Anything else in the comment (a quote, extra text, a
// short or upper-case sha) and the comment is ignored and named.  The account list is the review lanes' (the account
// the lanes post from): anyone can comment on a public repository.  (William, Dec 1 2026; the same binding as
// size-accepted, design/size-gate.md.)
//
//   node scripts/accepted.mjs records --repo OWNER/NAME --pr N --head SHA     the JSON scripts/records.mjs --accepted reads
//   node scripts/accepted.mjs records --repo OWNER/NAME --queue-ref REF        the same, for a merge-queue group's branch
//                                                                               (gh-readonly-queue/<base>/pr-N-<sha>)
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ALLOWED = ["wstein-agents"];
const KINDS = new Set(["records"]);
const SHA = /^[0-9a-f]{40}$/;
const CLASS_LINE = /^([a-z][a-z0-9-]*:[a-z][a-z0-9-]*): (\S.*)$/;

// One comment: {classes} when it is an acceptance of `head`, {error} when it is shaped like one but invalid, null
// when it is no acceptance at all.
export function parseAcceptance(body, kind, head) {
  const lines = String(body ?? "").replace(/\r\n/g, "\n").replace(/\s+$/, "").split("\n");
  const first = lines[0];
  if (!first.startsWith(`${kind}-accepted`)) return null;
  const m = /^([a-z]+)-accepted ([0-9a-f]{40})$/.exec(first);
  if (!m) return { error: `the first line must be exactly "${kind}-accepted <40-hex sha>"` };
  if (m[2] !== head) return { error: `accepts ${m[2].slice(0, 12)}, not the head ${head.slice(0, 12)}` };
  const classes = {};
  for (const line of lines.slice(1)) {
    const c = CLASS_LINE.exec(line);
    if (!c) return { error: `not a "<class>: <reason>" line: ${JSON.stringify(line.slice(0, 80))}` };
    classes[c[1]] = c[2];
  }
  if (!Object.keys(classes).length) return { error: "names no class" };
  return { classes };
}

// Every comment ({login, body, url}) of the pull request: the union of the valid acceptances of `head` from an
// allowed account, and what was ignored and why.
export function collect(comments, kind, head) {
  const out = { kind, head, classes: {}, comments: [], ignored: [] };
  for (const { login, body, url } of comments) {
    const a = parseAcceptance(body, kind, head);
    if (a === null) continue;
    if (!ALLOWED.includes(String(login).toLowerCase())) out.ignored.push({ url, why: `${login} is not an allowed account` });
    else if (a.error) out.ignored.push({ url, why: a.error });
    else {
      Object.assign(out.classes, a.classes);
      out.comments.push(url);
    }
  }
  return out;
}

const gh = (args) => execFileSync("gh", args, { encoding: "utf8", maxBuffer: 1 << 26 });

function main(argv) {
  const [kind, ...rest] = argv;
  const opt = (k) => (rest.includes(k) ? rest[rest.indexOf(k) + 1] : undefined);
  const repo = opt("--repo");
  if (!KINDS.has(kind) || !/^[\w.-]+\/[\w.-]+$/.test(repo ?? "")) {
    console.error("usage: node scripts/accepted.mjs records --repo OWNER/NAME (--pr N --head SHA | --queue-ref REF)");
    return 2;
  }
  let pr = opt("--pr"), head = opt("--head");
  const ref = opt("--queue-ref");
  if (ref) {
    const q = /(?:^|\/)gh-readonly-queue\/.+\/pr-([0-9]+)-[0-9a-f]{40}$/.exec(ref);
    if (!q) throw new Error(`not a merge-queue branch: ${ref}`);
    pr = q[1];
    head = gh(["api", `repos/${repo}/pulls/${pr}`, "--jq", ".head.sha"]).trim();
  }
  if (!/^[0-9]+$/.test(pr ?? "") || !SHA.test(head ?? "")) throw new Error("needs a pull request number and its 40-hex head");
  const lines = gh(["api", "--paginate", `repos/${repo}/issues/${pr}/comments`, "--jq", ".[] | {login: .user.login, body: .body, url: .html_url}"]);
  const comments = lines.split("\n").filter(Boolean).map((l) => JSON.parse(l));
  console.log(JSON.stringify({ pr: Number(pr), ...collect(comments, kind, head) }, null, 1));
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
