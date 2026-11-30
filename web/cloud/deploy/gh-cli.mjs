// A fetch for makeGitHub (../auto-bump/github.mjs) through the person's own `gh api`: the token stays inside gh,
// never in this process or its environment (GH_CLI=1 in the person-run scripts).
//   ghCliFetch()                     GET only (dev-evidence.mjs: the promotion's reads)
//   ghCliFetch({ records: true })    GET, and the two writes a person's `dev-site` record needs, nothing else: POST
//                                    /repos/<o>/<r>/deployments and POST /repos/<o>/<r>/deployments/<id>/statuses
//                                    (seed.mjs, rebaseline.mjs)
// The answer's body and its HTTP status (gh's own "(HTTP nnn)" on a failure); api.github.com only.
import { spawnSync } from "node:child_process";

const RECORD_WRITES = [/^\/repos\/[\w.-]+\/[\w.-]+\/deployments$/, /^\/repos\/[\w.-]+\/[\w.-]+\/deployments\/\d+\/statuses$/];

export function ghCliFetch({ records = false, run = (args, input) => spawnSync("gh", args, { encoding: "utf8", input, maxBuffer: 64 << 20 }) } = {}) {
  return async (url, init = {}) => {
    const method = init.method ?? "GET";
    const u = new URL(url);
    if (u.origin !== "https://api.github.com") throw new Error(`not the GitHub API: ${u.origin}`);
    let args;
    if (method === "GET") args = ["api", "-H", "Accept: application/vnd.github+json", u.pathname + u.search];
    else {
      if (!records) throw new Error("the gh transport reads only (GET)");
      if (method !== "POST" || u.search || !RECORD_WRITES.some((re) => re.test(u.pathname))) throw new Error(`the gh transport writes only a dev-site record, not ${method} ${u.pathname}`);
      args = ["api", "-X", "POST", "-H", "Accept: application/vnd.github+json", u.pathname, "--input", "-"];
    }
    const r = run(args, method === "GET" ? undefined : String(init.body ?? ""));
    const status = r.status === 0 ? (method === "POST" ? 201 : 200) : Number(/\(HTTP (\d{3})\)/.exec(r.stderr ?? "")?.[1] ?? 0);
    return { status, text: async () => r.stdout ?? "" };
  };
}
