import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";

// A test that passes TMPDIR or TZDIR to a child node (process.execPath) relies on the child seeing it. glibc's secure
// mode drops such variables (its list of unsafe ones: TMPDIR, TZDIR, LD_*, MALLOC_*, ...) from the environment of a
// program that has file capabilities or is setuid, and some hosts' node binaries have a capability
// (cap_net_bind_service, to bind ports below 1024). There the child silently uses /tmp or the system's zone files,
// and the test fails with a confusing diff. This says why, in one line, before anything else runs.
// (the child's answer between markers with a nonce of this call's own, so output from a NODE_OPTIONS preload, even
// one in the marker's form, can't be mistaken for it (#6728); and a child that didn't start or failed is reported as
// that, never as secure mode: Codex and the test review on #6704)
export function assertNodeSees(name: "TMPDIR" | "TZDIR"): void {
  const probe = "/sagebrush-env-probe";
  const nonce = randomUUID();
  // (the nonce as an argument, the marker assembled in the child: a preload that logs process.execArgv, the -e
  // source, prints no complete marker; Codex on #11140)
  const code = `process.stdout.write("<<sb-env-" + process.argv[1] + ":" + String(process.env.${name}) + ">>")`;
  const r = spawnSync(process.execPath, ["-e", code, nonce], {
    env: { ...process.env, [name]: probe },
    encoding: "utf8",
  });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`the probe of ${name} (${process.execPath} -e) exited ${r.status ?? r.signal}: ${String(r.stderr).slice(0, 500)}`);
  const seen = new RegExp(`<<sb-env-${nonce}:([^>]*)>>`).exec(String(r.stdout))?.[1];
  if (seen === undefined) throw new Error(`the probe of ${name} printed no answer: ${String(r.stdout).slice(0, 500)}`);
  if (seen !== probe)
    throw new Error(`${process.execPath} does not see ${name} set for it: this node binary has file capabilities (or is setuid), so glibc strips TZDIR/TMPDIR from its environment; run the tests with a node without setcap`);
}
