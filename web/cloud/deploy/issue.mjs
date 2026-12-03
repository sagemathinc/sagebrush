// The one open issue for the automatic DEV deploy (dev-auto-deploy r3 §6): on a stop, a failure, a rollback or an
// unknown outcome, the job comments on the open issue labelled auto-dev, or opens it.  Never more than one is open,
// and only a person closes it (the merge manager, when clearing the stop).  GITHUB_TOKEN with issues: write only.
//   note({ gh, repo, title, body, open }) -> "commented #n" | "opened #n" | null (open: false and none is open: the
//     keys Worker's failures, keys-dev.mjs, are a line on the issue already open, never a new one: they stop nothing)
//   node web/cloud/deploy/issue.mjs <payload.json> <what>      (env GITHUB_TOKEN, REPO, RUN_URL)
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { makeGitHub } from "../auto-dev/github.mjs";
// (a comment's text: no backticks, no @-mentions, no control characters)
export const plain = (s) => String(s).replace(/`/g, "'").replace(/@/g, "@\u200b").replace(/[\u0000-\u001f\u007f]/g, " ");

export const LABEL = "auto-dev";

export async function note({ gh, repo, title, body, open: openIfNone = true }) {
  const open = await gh.list(`/repos/${repo}/issues?state=open&labels=${LABEL}`, null);
  if (!open.complete) throw new Error("the open auto-dev issues weren't all read");
  const mine = open.items.filter((i) => !i.pull_request).sort((a, b) => a.number - b.number);
  if (mine.length) {
    const r = await gh.send("POST", `/repos/${repo}/issues/${mine[0].number}/comments`, { body });
    if (r.status !== 201) throw new Error(`comment on #${mine[0].number}: ${r.status}`);
    return `commented #${mine[0].number}`;
  }
  if (!openIfNone) return null;
  const r = await gh.send("POST", `/repos/${repo}/issues`, { title, body, labels: [LABEL] });
  if (r.status !== 201) throw new Error(`open the auto-dev issue: ${r.status}`);
  return `opened #${r.data.number}`;
}

export function noteText(p, what, runUrl) {
  const lines = [
    `**${plain(what)}**`,
    "",
    `- cloud \`${String(p.cloud).slice(0, 12)}\`, core \`${String(p.core).slice(0, 12)}\`${p.n ? `, release n${p.n}` : ""}`,
    `- step: ${plain(p.step ?? "none")}; deployed: ${plain(p.deployed ?? "none")}; outcome: ${plain(p.outcome ?? "none")}`,
    `- ${p.halt ? "**halted**: no automatic deploy until a person clears it (a dispatch, mode deploy, with resume)" : "a stop for this commit only: the next commit is tried as usual"}`,
    `- reason: ${plain(p.reason ?? "")}`,
    `- run: ${runUrl}`,
    "",
    "A rollback restores the Worker's code and configuration only, never what a failed version wrote while it was live.",
  ];
  return lines.join("\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [payloadFile, what] = process.argv.slice(2);
  try {
    if (!what || !process.env.REPO) throw new Error("usage: REPO=o/r node web/cloud/deploy/issue.mjs <payload.json> <what>");
    const p = JSON.parse(readFileSync(payloadFile, "utf8"));
    const gh = makeGitHub({ token: process.env.GITHUB_TOKEN });
    console.log(await note({ gh, repo: process.env.REPO, title: "The automatic DEV deploy stopped", body: noteText(p, what, process.env.RUN_URL ?? "") }));
  } catch (e) {
    console.error(`FAILED: ${e.message}`);
    process.exit(1);
  }
}
