// ci: web-sync.11 order=61
// The lease-seed command (lease-seed.mjs), against a fake wrangler:
// - usage: only --mode dev, with --apply at most once; anything else is 2 and runs nothing;
// - not signed in: 1, and no secret is set; the dry run sets nothing and makes no seed;
// - --apply: ONE `secret bulk --name sagebrush-site-dev`, the id and the seed together on its stdin (never in argv);
//   the printed line parses for DEV, names the id that was set, and its key is the seed's public key (a lease signed
//   with the seed verifies against it); the seed appears nowhere in the output; each run makes a new seed and id;
// - a failed `secret bulk` prints no line.
//
//   node web/cloud/site/test-lease-seed.mjs
import * as core from "../../workspace/fleet/core/index.mjs";
import { formatLeaseLine, parseLeaseLine } from "../../workspace/fleet-lease-line.mjs";
import { WRANGLER, leaseSeed, parseArgs, signedIn } from "./lease-seed.mjs";

core.useCrypto(core.webCrypto());
let failures = 0, count = 0;
const ok = (c, what) => { count++; if (!c) (failures++, console.log("FAIL", what)); };
const DEV = "https://dev.sagebrush.space";

/** A fake wrangler: whoami answers `who`; secret bulk answers `bulk`; every call recorded. */
function fake({ who = 0, bulk = 0, whoOut = "You are logged in as owner@example.com" } = {}) {
  const calls = [], out = [], err = [];
  const run = async (argv, input = null) => {
    calls.push({ argv, input });
    const sub = argv.slice(WRANGLER.length);
    if (sub[0] === "whoami") return { code: who, stdout: whoOut };
    if (sub[0] === "secret") return { code: bulk, stdout: "" };
    return { code: 99, stdout: "" };
  };
  return { calls, out, err, deps: { run, log: (t) => out.push(t), say: (t) => err.push(t), loaded: { core, formatLeaseLine } } };
}

// ---- usage
for (const argv of [[], ["--mode"], ["--mode", "prod"], ["--mode", "dev", "--apply", "--apply"], ["--mode", "dev", "--mode", "dev"], ["--mode", "dev", "--seed", "x"], ["--apply"]]) {
  const f = fake();
  ok(await leaseSeed(argv, f.deps) === 2 && f.calls.length === 0, `usage ${JSON.stringify(argv)}: 2, nothing run`);
}
ok(parseArgs(["--apply", "--mode", "dev"])?.apply === true, "--apply in either place");

// ---- not signed in; the dry run
{
  const f = fake({ who: 1 });
  ok(await leaseSeed(["--mode", "dev", "--apply"], f.deps) === 1, "not signed in: 1");
  ok(f.calls.length === 1 && f.out.length === 0, "not signed in: only whoami, no line");
}
// (Wrangler 4.169.1's own answer when signed out: exit 0, and the words say it. Neither the dry run nor --apply passes)
for (const apply of [false, true]) {
  const f = fake({ who: 0, whoOut: "\n ⛅️ wrangler 4.169.1\n───────────────────\nGetting User settings...\nYou are not authenticated. Please run `wrangler login`.\n" });
  ok(await leaseSeed(["--mode", "dev", ...(apply ? ["--apply"] : [])], f.deps) === 1, `signed out with exit 0 (apply ${apply}): 1`);
  ok(f.calls.length === 1 && f.out.length === 0, `signed out with exit 0 (apply ${apply}): only whoami, no bulk, no line`);
  ok(!f.err.join("\n").includes("signed in as"), `signed out with exit 0 (apply ${apply}): never 'signed in as'`);
}
ok(signedIn({ code: 0, stdout: "You are logged in with an OAuth Token, associated with the email owner@example.com." }), "the OAuth wording is signed in");
ok(!signedIn({ code: 0, stdout: "Getting User settings..." }), "no signed-in wording is not signed in");
ok(!signedIn({ code: 0, stdout: "You are not logged in." }), "'not logged in' is not signed in");
{
  const f = fake();
  ok(await leaseSeed(["--mode", "dev"], f.deps) === 0, "the dry run: 0");
  ok(f.calls.length === 1 && f.calls[0].argv.at(-1) === "whoami" && f.out.length === 0, "the dry run: whoami only, no secret, no line");
  ok(f.err.join("\n").includes("sagebrush-site-dev") && f.err.join("\n").includes(DEV), "the dry run names the Worker and the audience");
}

// ---- --apply
const applied = [];
for (let i = 0; i < 2; i++) {
  const f = fake();
  ok(await leaseSeed(["--mode", "dev", "--apply"], f.deps) === 0, "--apply: 0");
  const bulk = f.calls.filter((c) => c.argv.slice(WRANGLER.length)[0] === "secret");
  ok(bulk.length === 1, "one secret bulk");
  ok(JSON.stringify(bulk[0].argv.slice(WRANGLER.length)) === JSON.stringify(["secret", "bulk", "--name", "sagebrush-site-dev"]), "secret bulk --name sagebrush-site-dev");
  const sent = JSON.parse(bulk[0].input);
  ok(Object.keys(sent).sort().join() === "LEASE_KEY_ID,LEASE_KEY_SEED", "the id and the seed, together, on stdin");
  ok(core.isId(sent.LEASE_KEY_ID) && sent.LEASE_KEY_SEED.length === 43 && core.unb64(sent.LEASE_KEY_SEED, 32).length === 32, "a core id and a canonical 43-character seed");
  ok(!bulk[0].argv.some((a) => a.includes(sent.LEASE_KEY_SEED)), "the seed is never in argv");
  ok(f.out.length === 1, "one line printed");
  const p = parseLeaseLine(core, f.out[0], DEV);
  ok(p.id === sent.LEASE_KEY_ID, "the line names the id that was set");
  const k = await core.keyFromSeed(core.unb64(sent.LEASE_KEY_SEED, 32));
  ok(core.b64(k.raw) === p.key, "the line's key is the seed's public key");
  const msg = core.enc("a lease");
  ok(await core.verifyStrict(p.raw, msg, await k.sign(msg)), "a signature with the seed verifies against the line's key");
  ok(![...f.out, ...f.err].some((t) => t.includes(sent.LEASE_KEY_SEED)), "the seed appears nowhere in the output");
  applied.push(sent);
}
ok(applied[0].LEASE_KEY_SEED !== applied[1].LEASE_KEY_SEED && applied[0].LEASE_KEY_ID !== applied[1].LEASE_KEY_ID, "each run: a new seed and a new id");

// ---- a failed secret bulk
{
  const f = fake({ bulk: 1 });
  ok(await leaseSeed(["--mode", "dev", "--apply"], f.deps) === 1 && f.out.length === 0, "secret bulk failed: 1, no line");
}

console.log(`lease-seed: ${count - failures}/${count} passed`);
process.exit(failures ? 1 : 0);
