#!/usr/bin/env node
// The lease-seed command: the fleet's lease key, made and set in the site Worker, in ONE process (the owner's
// Cloudflare turn, runbook step 6; SEC lane A's condition).
// - It reads 32 random bytes once (the seed) and makes a fresh core id (the lease key's id).
// - It sets both together, LEASE_KEY_ID and LEASE_KEY_SEED, in one `wrangler secret bulk --name <worker>` that reads
//   its JSON on stdin: the seed is never in argv, a file, the environment or the terminal, and no deployed version
//   holds a new seed with an old id, or the reverse.
// - It then prints one line, `sb-lease-key v1 <aud> <id> ed25519 <key>` (core's lease-key line, web/workspace/
//   fleet-lease-line.mjs): the audience, the id and the PUBLIC key. Not a secret; the desktop app's "Pin lease key"
//   takes it.
// Without --apply it's a dry run: it shows the Worker, the audience and the Cloudflare account wrangler is signed in
// to, and makes no seed. A failed `secret bulk` prints no line: nothing was set that a rerun doesn't replace.
// Only --mode dev for now: PROD comes after DEV's smoke test (the runbook's order).
//
//   node web/cloud/site/lease-seed.mjs --mode dev             (the dry run)
//   node web/cloud/site/lease-seed.mjs --mode dev --apply     (makes the seed, sets both secrets, prints the line)
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const MODES = Object.freeze({ dev: { worker: "sagebrush-site-dev", aud: "https://dev.sagebrush.space" } });
export const USAGE = "usage: node web/cloud/site/lease-seed.mjs --mode dev [--apply]";
/** wrangler, pinned to a major: the owner's own login (`npx wrangler login`), never a token from us. */
export const WRANGLER = ["npx", "--yes", "wrangler@4"];

export function parseArgs(argv) {
  const out = { mode: null, apply: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--apply" && !out.apply) out.apply = true;
    else if (a === "--mode" && out.mode === null && i + 1 < argv.length) out.mode = argv[++i];
    else return null;
  }
  return out.mode !== null && Object.hasOwn(MODES, out.mode) ? out : null;
}

/** Run argv with `input` on stdin (or none); resolves { code, stdout } (stderr passes through to the owner's terminal). */
export function realRun(argv, input = null) {
  return new Promise((resolve) => {
    const p = spawn(argv[0], argv.slice(1), { stdio: [input === null ? "ignore" : "pipe", "pipe", "inherit"], cwd: here });
    let stdout = "";
    p.stdout.on("data", (d) => { stdout += d; });
    p.on("error", () => resolve({ code: 127, stdout }));
    p.on("close", (code) => resolve({ code: code ?? 1, stdout }));
    if (input !== null) p.stdin.end(input);
  });
}

async function loadCore() {
  const ws = join(here, "..", "..", "workspace");
  const core = await import(pathToFileURL(join(ws, "fleet", "core", "index.mjs")).href);
  const line = await import(pathToFileURL(join(ws, "fleet-lease-line.mjs")).href);
  core.useCrypto(core.webCrypto());
  return { core, formatLeaseLine: line.formatLeaseLine };
}

/**
 * Whether `wrangler whoami` says it is signed in. Its exit code alone doesn't: Wrangler 4 prints "You are not
 * authenticated" and exits 0. Signed in means exit 0, no "not authenticated" or "not logged in", and the signed-in
 * wording ("You are logged in", "associated with the email").
 */
export function signedIn(who) {
  const t = String(who?.stdout ?? "");
  if (who?.code !== 0 || /not (authenticated|logged in)/i.test(t)) return false;
  return /\byou are logged in\b|associated with the email/i.test(t);
}

/**
 * The command. `deps` (tests): run(argv, input), log(text) (stdout), say(text) (stderr), loaded ({ core,
 * formatLeaseLine }). Resolves the exit code.
 */
export async function leaseSeed(argv, deps = {}) {
  const { run = realRun, log = (t) => process.stdout.write(`${t}\n`), say = (t) => process.stderr.write(`${t}\n`) } = deps;
  const args = parseArgs(argv);
  if (args === null) { say(USAGE); return 2; }
  const { worker, aud } = MODES[args.mode];
  const who = await run([...WRANGLER, "whoami"]);
  if (!signedIn(who)) { say("wrangler isn't signed in: run `npx wrangler login` (your own Cloudflare account), then this again."); return 1; }
  if (!args.apply) {
    say(`Dry run. With --apply this makes a new lease key and sets LEASE_KEY_ID and LEASE_KEY_SEED in the Worker ${worker} (audience ${aud}), in one \`wrangler secret bulk\`, then prints the line to pin.`);
    say("wrangler is signed in as:");
    say(who.stdout.trim());
    return 0;
  }
  const { core, formatLeaseLine } = deps.loaded ?? await loadCore();
  const seed = core.random(32);
  try {
    const id = core.newId();
    const key = core.b64((await core.keyFromSeed(seed)).raw);
    const line = formatLeaseLine(core, { aud, id, key }); // (checked before anything is set)
    const r = await run([...WRANGLER, "secret", "bulk", "--name", worker], JSON.stringify({ LEASE_KEY_ID: id, LEASE_KEY_SEED: core.b64(seed) }));
    if (r.code !== 0) { say(`wrangler secret bulk failed (exit ${r.code}): nothing to pin. Run this again.`); return 1; }
    say(`Set LEASE_KEY_ID and LEASE_KEY_SEED in ${worker}. The line to pin (not a secret):`);
    log(line);
    return 0;
  } finally { seed.fill(0); }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exitCode = await leaseSeed(process.argv.slice(2));
