import { spawnSync } from "node:child_process";

// A test that passes TMPDIR or TZDIR to a child node (process.execPath) relies on the child seeing it. glibc's secure
// mode drops such variables (its list of unsafe ones: TMPDIR, TZDIR, LD_*, MALLOC_*, ...) from the environment of a
// program that has file capabilities or is setuid, and some hosts' node binaries have a capability
// (cap_net_bind_service, to bind ports below 1024). There the child silently uses /tmp or the system's zone files,
// and the test fails with a confusing diff. This says why, in one line, before anything else runs.
export function assertNodeSees(name: "TMPDIR" | "TZDIR"): void {
  const probe = "/sagebrush-env-probe";
  const r = spawnSync(process.execPath, ["-e", `process.stdout.write(String(process.env.${name}))`], { env: { ...process.env, [name]: probe }, encoding: "utf8" });
  if (r.stdout !== probe)
    throw new Error(`${process.execPath} does not see ${name} set for it: this node binary has file capabilities (or is setuid), so glibc strips TZDIR/TMPDIR from its environment; run the tests with a node without setcap`);
}
