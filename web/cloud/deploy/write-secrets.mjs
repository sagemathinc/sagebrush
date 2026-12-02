// The DEV site's secrets file for `cf deploy --secrets-file`, written in the deploy step itself (plan-auto-dev-deploy
// r2 §2): created 0600 (O_EXCL, under umask 077), exactly the four names, each from its environment variable, each a
// non-empty string.  Prints the path only; a failure names the variable, never a value.
//   node web/cloud/deploy/write-secrets.mjs <path>
import { openSync, writeSync, closeSync } from "node:fs";

export const NAMES = ["DEV_AUTH_TOKEN", "SESSION_KEY", "SYNC_ACCOUNTS", "SYNC_URL_KEY"];
const [path] = process.argv.slice(2);
let fd = null;
try {
  if (!path) throw new Error("usage: node web/cloud/deploy/write-secrets.mjs <path>");
  const o = {};
  for (const k of NAMES) {
    const v = process.env[k];
    if (typeof v !== "string" || !v.length) throw new Error(`${k} isn't set`);
    o[k] = v;
  }
  fd = openSync(path, "wx", 0o600);
  writeSync(fd, JSON.stringify(o));
  closeSync(fd);
  console.log(`secrets file: ${path} (${NAMES.length} names)`);
} catch (e) {
  if (fd !== null) try { closeSync(fd); } catch {}
  console.error(`FAILED: ${e.message}`);
  process.exit(1);
}
