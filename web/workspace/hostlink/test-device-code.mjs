// ci: web-hosts.1 order=72 runner=bun
// A new browser's code at a host (device-code.ts): made again here by another way, and how it may be typed.
//   bun web/workspace/hostlink/test-device-code.mjs
import { createHash, randomBytes } from "node:crypto";
import { browserCode, typedCode } from "./device-code.ts";

let fails = 0, n = 0;
const ok = (c, what, seen) => { n++; if (!c) { fails++; console.log(`FAIL ${what}`, seen ?? ""); } };
const len = (b) => { const x = Buffer.alloc(4); x.writeUInt32BE(b.length); return Buffer.concat([x, b]); };
const again = (host, key) => {
  const h = createHash("sha256").update(Buffer.concat([len(Buffer.from("sagebrush-host browser code v1")), len(Buffer.from(host)), len(key)])).digest();
  const bits = [...h.subarray(0, 8)].map((x) => x.toString(2).padStart(8, "0")).join("").slice(0, 60);
  return bits.match(/.{5}/g).map((x) => "0123456789ABCDEFGHJKMNPQRSTVWXYZ"[parseInt(x, 2)]).join("").match(/.{4}/g).join("-");
};
let bad = null; const seen = new Set();
for (let i = 0; i < 500; i++) { const key = randomBytes(32), host = randomBytes(8).toString("hex"), c = browserCode(host, new Uint8Array(key)); seen.add(c); if (c !== again(host, key) || typedCode(c) !== c) bad ??= [host, key.toString("hex"), c]; }
ok(!bad && seen.size === 500, "500 keys: the same code by another way, no two alike", bad);
const key = new Uint8Array(32).fill(7), c = browserCode("host1", key);
ok(/^([0-9A-HJKMNP-TV-Z]{4}-){2}[0-9A-HJKMNP-TV-Z]{4}$/.test(c), "three groups of four", c);
ok(c === "DX0S-VY10-2QQ3", "…always the same", c);
ok(browserCode("host2", key) !== c && browserCode("host1", new Uint8Array(32).fill(8)) !== c, "another host or another key: another code");
ok(typedCode(` ${c.toLowerCase().replaceAll("-", " ")} `) === c && typedCode(c.replaceAll("-", "")) === c && typedCode(c.replaceAll("-", "–")) === c, "typed small, with spaces, without hyphens or with dashes");
ok(typedCode("OIL0-1111-2222") === "0110-1111-2222", "an O for a 0, an I or L for a 1", typedCode("OIL0-1111-2222"));
ok([c.slice(0, 9), `${c}A`, "", "UUUU-UUUU-UUUU", "ÀAAA-AAAA-AAAA"].every((x) => typedCode(x) === ""), "part of it, too much, or other characters: no code");
for (const [h, k] of [["", key], ["host1", new Uint8Array(31)]]) { let no = false; try { browserCode(h, k); } catch { no = true; } ok(no, "no host, or a key of another length: none made"); }
console.log(fails ? `device-code: ${fails} of ${n} FAILED` : `device-code: all ${n} passed`);
process.exit(fails ? 1 : 0);
