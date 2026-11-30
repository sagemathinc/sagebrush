// The plan job's outputs, from its decision: the few values the later jobs' `if:` and refs need, each checked.
//   node web/cloud/auto-dev/outputs.mjs <decision.json> >> "$GITHUB_OUTPUT"
import { readFileSync } from "node:fs";

const SHA = /^[0-9a-f]{40}$/;
try {
  const d = JSON.parse(readFileSync(process.argv[2], "utf8"));
  const out = {
    pr_action: d.pr?.action ?? "none",
    bump: d.bump ? "yes" : "no",
    deploy_action: d.deploy?.action ?? "none",
    // (the deploy runs the DEV size probe and purge canary: a deploy that acknowledges core's sync change, gates.mjs)
    probe: d.deploy?.action === "deploy" && d.deploy?.probe === true ? "yes" : "no",
    main: d.main,
    core: d.lock,
  };
  if (!SHA.test(out.main) || !SHA.test(out.core)) throw new Error("the decision's main or core isn't a commit");
  if (!/^(none|merge|wait|block|close|supersede|noop)$/.test(out.pr_action) || !/^(none|deploy|skip|stop)$/.test(out.deploy_action)) throw new Error("an unknown action");
  for (const [k, v] of Object.entries(out)) process.stdout.write(`${k}=${v}\n`);
} catch (e) {
  console.error(`FAILED: ${e.message}`);
  process.exit(1);
}
