// The second copy's public keys in a host's program (host/src/drive/copy-keys.ts): each for one site, one for tests never for the site that people
// use, each the one of its fingerprint; whatever is wrong, there are none, and then no folder can be put away.
//   bun web/cloud/hostdrive/test-copy-keys.mjs
// ci: checks.3 order=62 runner=bun
import { createHash, generateKeyPairSync, sign, verify } from "node:crypto";
import { COPY_HALVES, copyKeys, halvesNo, PEOPLE } from "../../../host/src/drive/copy-keys.ts";
import { openAway } from "../../../host/src/drive/away-work.ts";
import { check } from "../../../host/test/kit.mjs";

const { ok, done } = check("copy-keys");
const DEV = "https://dev.sagebrush.space", sum = (h) => createHash("sha256").update(h).digest("hex");
const pair = () => { const p = generateKeyPairSync("ed25519"), half = Buffer.from(p.publicKey.export({ format: "jwk" }).x, "base64url").toString("base64"); return { ...p, half, sum: sum(half) }; };
const one = (p, more = {}) => ({ half: p.half, sum: p.sum, ...more }), T = { forTests: true }, a = pair(), b = pair(), c = pair();

ok(halvesNo(COPY_HALVES) === null, "what is built in is as it should be", halvesNo(COPY_HALVES));
ok(Object.keys(COPY_HALVES).join() === `${PEOPLE},${DEV}`, "for the two sites, and no other");
// (a half that is built in: these two change with it, in the same commit)
ok(copyKeys(PEOPLE).length === 0 && copyKeys(DEV).length === 0, "none is built in yet");
for (const origin of [PEOPLE, DEV, "https://example.org", null]) ok(openAway({ origin }) === null, `so on ${origin} no folder can be put away`);

const good = { [PEOPLE]: [one(a)], [DEV]: [one(b, T)] }, text = Buffer.from("x");
ok(copyKeys(PEOPLE, good).length === 1 && verify(null, text, copyKeys(PEOPLE, good)[0], sign(null, text, a.privateKey)), "the real one counts for the site that people use");
ok(copyKeys(DEV, good).length === 1 && verify(null, text, copyKeys(DEV, good)[0], sign(null, text, b.privateKey)), "the one for tests for the test site");
ok(!verify(null, text, copyKeys(PEOPLE, good)[0], sign(null, text, b.privateKey)), "and not for the other");
for (const s of ["https://example.org", "https://sagebrush.space/", "http://sagebrush.space", "https://x.sagebrush.space", "constructor", "__proto__", ""]) ok(copyKeys(s, good).length === 0, `none for ${s || "nothing"}`);
ok(copyKeys(PEOPLE, { ...good, [PEOPLE]: [one(a), one(c)] }).length === 2, "two, while one takes the other's place");
for (const [what, all] of [
  ["one for tests on the site that people use", { ...good, [PEOPLE]: [one(c, T)] }], ["one on the test site that isn't said to be for tests", { ...good, [DEV]: [one(b)] }],
  ["the test site's on both", { [PEOPLE]: [one(b)], [DEV]: [one(b, T)] }], ["one twice", { ...good, [PEOPLE]: [one(a), one(a)] }], ["three", { ...good, [PEOPLE]: [one(a), one(c), one(pair())] }],
  ["another's fingerprint", { ...good, [PEOPLE]: [{ half: a.half, sum: c.sum }] }], ["a letter changed", { ...good, [PEOPLE]: [{ half: (a.half[0] === "A" ? "B" : "A") + a.half.slice(1), sum: a.sum }] }],
  ["not in its form", { ...good, [PEOPLE]: [{ half: "x", sum: sum("x") }] }], ["nothing", { ...good, [PEOPLE]: [{ half: "", sum: sum("") }] }],
]) ok(halvesNo(all) !== null && copyKeys(PEOPLE, all).length === 0 && copyKeys(DEV, all).length === 0, `${what}: none at all`, halvesNo(all));
done();
