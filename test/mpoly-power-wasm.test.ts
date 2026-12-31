import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// The power of one term with a long coefficient (engine/mpoly, engine/bigint
// checked_pow) through the real WebAssembly engine, where an integer has fewer
// than 2^32 bits: an answer in full, or an error in words.

const module_ = new WebAssembly.Module(readFileSync(join(__dirname, "..", "..", "wasm", "sagebrush-engine.wasm")));

const u32 = (x: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(x); return b; };
const framed = (b: Buffer) => Buffer.concat([u32(b.length), b]);
/** 2^twos * odd as the record's integer: twice the number of 64-bit words plus the sign, and the words. */
function integer(odd: number, twos: number): Buffer {
  const words = Buffer.alloc(8 * ((twos >> 6) + 1));
  words.writeBigUInt64LE(BigInt(Math.abs(odd)) << BigInt(twos % 64), 8 * (twos >> 6));
  return Buffer.concat([u32((words.length / 8) * 2 + (odd < 0 ? 1 : 0)), words]);
}
/** The term num/den * x in the variables x, y, as the front end keeps it. */
function term(num: Buffer, den: Buffer): Buffer {
  const head = Buffer.concat([Buffer.from("MP1"), Buffer.from([1]), u32(2), u32(1)]);
  const one = Buffer.alloc(8), x = Buffer.alloc(8);
  one.writeBigUInt64LE(1n);
  x.writeBigUInt64LE(2n); // one bit a variable, x first
  return Buffer.concat([head, one, den, x, num]);
}
/** (num/den * x)^e: the engine's words, or the bits of the numerator and of the denominator, each with its number of ones. */
function power(num: Buffer, den: Buffer, e: number): string | { num: number[]; den: number[] } {
  const w = new WebAssembly.Instance(module_, { sagebrush: { interrupted: () => 0 } }).exports as any;
  const args = [term(num, den), Buffer.from(String(e))];
  const req = Buffer.concat([framed(Buffer.from("pow")), u32(args.length), ...args.map(framed)]);
  const p = w.sb_alloc(req.length);
  new Uint8Array(w.memory.buffer, p, req.length).set(req);
  const r = w.sb_mp_call(p, req.length) >>> 0;
  const out = Buffer.from(w.memory.buffer, r, w.sb_reply_len() >>> 0);
  if (out.toString("latin1", 0, 2) === "er") return out.toString("utf8", 2);
  // "ok", the number of results, the length; MP1 kind n bits len, den, exponents, coefficients
  let i = 10;
  assert.equal(out.toString("latin1", i, i + 3), "MP1");
  const big = out[i + 3] === 1;
  assert.equal(out.readBigUInt64LE(i + 12), 1n);
  i += 20;
  const read = () => {
    const words = out.readUInt32LE(i) >>> 1;
    i += 4;
    let ones = 0;
    for (let k = 0; k < words; k++, i += 8) for (let x = out.readBigUInt64LE(i); x; x &= x - 1n) ones++;
    return [words ? 64 * words - Math.clz32(out.readUInt32LE(i - 4)) - (out.readUInt32LE(i - 4) ? 0 : Math.clz32(out.readUInt32LE(i - 8))) : 0, ones];
  };
  const d = read();
  i += 8;
  if (big) return { num: read(), den: d };
  let c = out.readBigInt64LE(i), ones = 0;
  if (c < 0n) c = -c;
  const bits = c.toString(2).length;
  for (; c; c &= c - 1n) ones++;
  return { num: [bits, ones], den: d };
}

const one = integer(1, 0), words = /^the power is too large: at least (\d+) bits(?: in its odd part| for a product of two long numbers in its odd part)?, and at most (\d+) can be computed here$/;
/** The refusal's words, with a bound that is below what the power needs. */
const refused = (r: unknown): boolean => {
  const n = typeof r === "string" && words.exec(r);
  return !!n && Number(n[1]) > Number(n[2]);
};

test("a power of one term that no integer holds is refused in words", () => {
  const rows: [string, Buffer, Buffer, number][] = [
    ["(4*x)^(2^31)", integer(1, 2), one, 2 ** 31],
    ["(4*x)^(2^31 + 1)", integer(1, 2), one, 2 ** 31 + 1],
    ["(16*x)^(2^30)", integer(1, 4), one, 2 ** 30],
    ["(4*x)^(2^31 - 16), one step past the longest", integer(1, 2), one, 2 ** 31 - 16],
    ["(-4*x)^(2^31)", integer(-1, 2), one, 2 ** 31],
    ["(2^(2^20)*x)^4096", integer(1, 2 ** 20), one, 4096],
    ["(3*2^(2^20)*x)^4096", integer(3, 2 ** 20), one, 4096],
    ["(2^65537*x)^65536", integer(1, 65537), one, 65536],
    ["(x/2^(2^20))^4096", one, integer(1, 2 ** 20), 4096],
    ["(x/4)^(2^31)", one, integer(1, 2), 2 ** 31],
    ["(x/4)^(2^31 + 1)", one, integer(1, 2), 2 ** 31 + 1],
    ["(9*x)^1400000000", integer(9, 0), one, 1400000000],
    ["(3*x)^2800000000", integer(3, 0), one, 2800000000],
    ["(3*x)^350000000", integer(3, 0), one, 350000000],
  ];
  const wrong = rows.flatMap(([name, num, den, e]) => {
    let r;
    try {
      r = power(num, den, e);
    } catch (err) {
      r = `the engine ended: ${(err as Error).message}`;
    }
    return refused(r) ? [] : [`${name}: ${JSON.stringify(r)}`];
  });
  assert.deepEqual(wrong, []);
  // one step past the longest power of 3: the last square has two factors of 2^23 words of 32 bits, one word more than can be
  const past = power(integer(3, 0), one, 338727792);
  assert.equal(past, "the power is too large: at least 536870912 bits for a product of two long numbers in its odd part, and at most 536870880 can be computed here");
  assert.ok(refused(past));
});

test("the powers that fit are right", () => {
  const bits = (n: number) => [n + 1, 1]; // 2^n
  assert.deepEqual(power(integer(1, 2), one, 2 ** 20), { num: bits(2 ** 21), den: bits(0) });
  assert.deepEqual(power(integer(1, 2 ** 20), one, 16), { num: bits(2 ** 24), den: bits(0) });
  assert.deepEqual(power(one, integer(1, 2 ** 20), 16), { num: bits(0), den: bits(2 ** 24) });
  assert.deepEqual(power(one, one, 2 ** 31), { num: bits(0), den: bits(0) });
  const p = 3n ** 100000n, text = p.toString(2);
  assert.deepEqual(power(integer(3, 0), one, 100000), { num: [text.length, text.replace(/0/g, "").length], den: bits(0) });
  assert.deepEqual(power(integer(-3, 1), one, 100000), { num: [text.length + 100000, text.replace(/0/g, "").length], den: bits(0) });
});

test("in Sage mode the refusal is a MemoryError", () => {
  const cli = join(__dirname, "..", "src", "cli.js");
  const source = [
    "R.<x,y> = QQ[]",
    "four = ((4*x^2 + 4*x*y)*(x - y)) // ((x + y)*(x - y))",
    "nine = ((9*x^2 + 9*x*y)*(x - y)) // ((x + y)*(x - y))",
    "for f, e in [(four, 2^31), (four, 2^31 + 1), (four/16, 2^31), (four/16, 2^31 + 1), (nine, 1400000000)]:",
    "    try:",
    "        f^e",
    "        print('answered', f, e)",
    "    except MemoryError as err:",
    "        print(f, str(err).startswith('the power is too large: at least '))",
    "print((four/4)^(2^31), (four^20)/4^20)",
  ].join("\n");
  const run = spawnSync(process.execPath, [cli, "--sage", "-c", source], { encoding: "utf8", env: { ...process.env, SAGEBRUSH_ENGINE: "wasm" } });
  assert.equal(run.stdout, "4*x True\n4*x True\n1/4*x True\n1/4*x True\n9*x True\nx^2147483648 x^20\n", run.stderr);
});
