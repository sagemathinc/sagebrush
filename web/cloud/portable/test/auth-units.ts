// Unit checks of the built-in sign-in's pieces (web/cloud/portable/auth/): the canonical email, the password rule, the
// verifier (fixed parameters, constant-time, the dummy for absent accounts), one-time passwords, the scrypt gate (one
// at a time, a bounded queue, a bounded wait, busy before computing), and the bounded body reader.
//   bun web/cloud/portable/test/auth-units.ts
import { canonEmail } from "../auth/email.ts";
import { makeOtp, makeVerifier, normalizeOtp, passwordProblem, verify, VERIFIER_V1 } from "../auth/password.ts";
import { Gate } from "../auth/limits.ts";
import { readBounded } from "../auth/body.ts";

let failures = 0, count = 0;
const ok = (c: unknown, what: string) => {
  count++;
  if (!c) {
    failures++;
    console.log("FAIL", what);
  }
};

// ---- canonEmail
const good: [string, string][] = [
  ["Ada@Example.ORG", "ada@example.org"],
  ["  ada@example.org\t", "ada@example.org"],
  ["a.b+tag@sub.example.co", "a.b+tag@sub.example.co"],
  ["x@a-b.c1", "x@a-b.c1"],
];
for (const [i, o] of good) ok(canonEmail(i) === o, `canonEmail(${JSON.stringify(i)}) = ${o}`);
const bad = [
  "", "ada", "ada@", "@example.org", "a@b@example.org", "ada@example", "ada@-ex.org", "ada@ex-.org", "ada@ex..org",
  ".ada@example.org", "ada.@example.org", "a..da@example.org", "\"ada\"@example.org", "a\\da@example.org", "a da@example.org",
  "ádá@example.org", "ada@exämple.org", "ada@xn--exmple-cua.org\u0000", "ada@example.org​", "a".repeat(65) + "@example.org",
  "ada@" + "a".repeat(64) + ".org", "ada@" + Array.from({ length: 60 }, () => "abcd").join(".") + ".org", 42, null, undefined,
];
for (const b of bad) ok(canonEmail(b) === null, `canonEmail refuses ${JSON.stringify(b)?.slice(0, 40)}`);
ok(canonEmail("ada@xn--exmple-cua.org") === "ada@xn--exmple-cua.org", "an A-label (already ASCII) is a plain ASCII domain, kept as given");

// ---- the password rule
ok(passwordProblem("a".repeat(14)) !== null, "14 characters is too short");
ok(passwordProblem("a".repeat(15)) === null, "15 characters is enough");
ok(passwordProblem("é".repeat(15)) === null, "15 code points of two bytes each is enough (code points, not bytes)");
ok(passwordProblem("😀".repeat(14)) !== null, "14 emoji (28 UTF-16 units) is still 14 code points: too short");
ok(passwordProblem("a".repeat(1024)) === null && passwordProblem("a".repeat(1025)) !== null, "at most 1,024 bytes");
ok(passwordProblem("é".repeat(513)) !== null, "513 two-byte characters is over 1,024 bytes");
ok(passwordProblem(undefined) !== null && passwordProblem(12345678901234567) !== null, "a password must be a string");

// ---- verifiers
const v = await makeVerifier("correct horse battery staple");
ok(v.version === VERIFIER_V1 && v.salt.length === 32 && v.key.length === 32, "a v1 verifier: 32-byte salt and key");
ok(await verify("correct horse battery staple", v), "the right password verifies");
ok(!(await verify("correct horse battery staplE", v)), "a different one doesn't");
ok(!(await verify(" correct horse battery staple", v)), "the password is used exactly (no trim)");
const v2 = await makeVerifier("correct horse battery staple");
ok(!v.salt.equals(v2.salt) && !v.key.equals(v2.key), "each verifier has its own salt");
ok(!(await verify("anything", null)), "no verifier (absent account): false");
ok(!(await verify("correct horse battery staple", { ...v, version: 2 })), "an unknown version: false");
ok(!(await verify("correct horse battery staple", { ...v, salt: v.salt.subarray(0, 16) })), "a wrong-size salt: false");
// (the dummy costs as much as a real check: within a factor of two, over a few runs)
const time = async (f: () => Promise<unknown>) => {
  const t = performance.now();
  for (let i = 0; i < 3; i++) await f();
  return performance.now() - t;
};
const tReal = await time(() => verify("x".repeat(20), v)), tNone = await time(() => verify("x".repeat(20), null));
ok(tNone > tReal / 2 && tNone < tReal * 2, `an absent account's check costs as much as a real one (${Math.round(tNone)} vs ${Math.round(tReal)} ms for 3)`);

// ---- one-time passwords
const otps = new Set(Array.from({ length: 200 }, () => makeOtp()));
ok(otps.size === 200, "one-time passwords don't repeat");
const o = makeOtp();
ok(/^[0-9A-HJKMNP-TV-Z]{5}(-[0-9A-HJKMNP-TV-Z]{5}){3}-[0-9A-HJKMNP-TV-Z]{6}$/.test(o) && normalizeOtp(o).length === 26, `the shape: 26 Crockford characters, grouped (${o})`);
ok(normalizeOtp(o.toLowerCase().replace(/-/g, " ")) === normalizeOtp(o), "case, dashes and spaces don't matter");
ok(normalizeOtp("oil") === "011", "Crockford's look-alikes: O is 0, I and L are 1");
const ov = await makeVerifier(normalizeOtp(o));
ok(await verify(normalizeOtp(o.toLowerCase()), ov), "a one-time password typed in lowercase verifies");

// ---- the scrypt gate
{
  const g = new Gate(1, 2, 200);
  let running = 0, peak = 0;
  const work = (ms: number) => async () => {
    running++;
    peak = Math.max(peak, running);
    await Bun.sleep(ms);
    running--;
    return true;
  };
  const four = [g.run(work(60)), g.run(work(60)), g.run(work(60)), g.run(work(60))];
  const out = await Promise.all(four);
  ok(peak === 1, `concurrency: one computation at a time (peak ${peak})`);
  ok(out.filter((x) => x === true).length === 3 && out[3] === null, `queue: one running and two waiting are served; the fourth is busy at once (${JSON.stringify(out)})`);
  // (the wait: a waiter behind a computation longer than waitMs is busy, and its work never runs)
  let ranLate = false;
  const t0 = performance.now();
  const [long, late] = await Promise.all([g.run(work(400)), g.run(async () => ((ranLate = true), true))]);
  const waited = performance.now() - t0;
  ok(long === true && late === null && !ranLate, "timeout: a waiter past its wait is busy (null), and its work never runs");
  ok(waited >= 390, `…the long computation itself finished (${Math.round(waited)} ms)`);
  // (after a timeout the gate is whole again: the next run gets the slot)
  ok((await g.run(async () => 7)) === 7, "after a timeout the next run is served");
  // (a busy gate answers verify and makeVerifier with null, computing nothing)
  const held = new Gate(1, 0, 10);
  let release!: () => void;
  const hold = held.run(() => new Promise<void>((r) => (release = r)));
  ok((await verify("x".repeat(20), null, held)) === null && (await makeVerifier("x".repeat(20), held)) === null, "a busy gate: verify and makeVerifier answer null (busy)");
  release();
  await hold;
  ok((await verify("x".repeat(20), null, held)) === false, "…and once free, verify runs again");
}

// ---- the bounded body reader: whatever Content-Length says, never more than max bytes read
{
  const streamOf = (total: number, chunk: number, stats: { pulled: number; cancelled: boolean }) => new ReadableStream<Uint8Array>({
    pull(c) {
      if (stats.pulled >= total) return c.close();
      const n = Math.min(chunk, total - stats.pulled);
      stats.pulled += n;
      c.enqueue(new Uint8Array(n).fill(97));
    },
    cancel() {
      stats.cancelled = true;
    },
  });
  const req = (body: ReadableStream<Uint8Array> | string | null, len?: string) =>
    new Request("http://x/", { method: "POST", body, headers: len === undefined ? {} : { "content-length": len }, duplex: "half" } as RequestInit);
  let st = { pulled: 0, cancelled: false };
  ok((await readBounded(req(streamOf(1 << 20, 1000, st)), 4096)) === null && st.cancelled && st.pulled <= 4096 + 1000, `no length (chunked), 1 MiB: refused, the stream cancelled after ${st.pulled} bytes`);
  st = { pulled: 0, cancelled: false };
  ok((await readBounded(req(streamOf(1 << 20, 1000, st), "10"), 4096)) === null && st.pulled <= 4096 + 1000, `a length that lies (10), 1 MiB sent: refused after ${st.pulled} bytes`);
  st = { pulled: 0, cancelled: false };
  ok((await readBounded(req(streamOf(1 << 20, 1000, st), "5000"), 4096)) === null && st.pulled <= 1000, `a length past max: refused before reading (${st.pulled} bytes: only the stream's own first pull)`);
  ok((await readBounded(req(streamOf(1 << 20, 1000, st), "4096x"), 4096)) === null, "a malformed length: refused");
  st = { pulled: 0, cancelled: false };
  ok((await readBounded(req(streamOf(4096, 1000, st)), 4096))?.byteLength === 4096, "exactly max bytes: read whole");
  ok((await readBounded(req("a=1&b=2", "7"), 4096))?.byteLength === 7, "an ordinary small form: read whole");
  ok((await readBounded(req(null), 4096))?.byteLength === 0, "no body: empty");
}

console.log(`${count - failures}/${count} checks passed`);
process.exit(failures ? 1 : 0);
