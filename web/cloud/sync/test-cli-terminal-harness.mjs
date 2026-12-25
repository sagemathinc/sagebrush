// ci: none (the helper test-cli-join-page and test-sign-out-everywhere-page import)
// The terminal's side of adding a command-line device, as `sb cloud login` goes, for the browser tests of the page's side
// (test-cli-join-page.mjs, test-sign-out-everywhere-page.mjs): its own keys, the exchange under the pasted code, its own
// check of the key chain, then a token by its signature.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { useCrypto, webCrypto } from "../../workspace/fleet/core/index.mjs";
import { keyFromSeed, keyId } from "../../workspace/fleet/core/ed25519.mjs";
import { b64 as b64u, idOfBytes, newId, random, unb64 } from "../../workspace/fleet/core/bytes.mjs";
import { canonText } from "../../workspace/fleet/core/canonical.mjs";
import * as E from "../../workspace/e2e/core/index.mjs";
import { cliTokenMessage } from "../../workspace/e2e/cli-token.mjs";
import { CliJoinChannel, readCliCode } from "../../workspace/e2e/cli-join.mjs";

useCrypto(webCrypto());
const ws = join(dirname(fileURLToPath(import.meta.url)), "../../workspace"), J = JSON.stringify;
const sha = (b) => createHash("sha256").update(b).digest("hex");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const build = (file) => execFileSync("bun", ["build", file, "--format", "esm", "--target", "node"], { encoding: "utf8", maxBuffer: 64 << 20 });
const load = async (file) => import("data:text/javascript;base64," + Buffer.from(build(join(ws, file))).toString("base64"));
const [{ parsePhase, phaseText, commitOf, shortCode }, { hpke }] = await Promise.all([load("e2e/enroll-wire.ts"), load("e2e/hpke.ts")]);

/** The terminals of `h` (startCloud's server). */
export function startTerminal(h) {
  let addr = 0;
  const ask = async (token, method, path, json) => {
    const r = await h.fetchAt(h.url, "/api/cloud/v1/" + path, { method, headers: { "cf-connecting-ip": `10.9.${++addr >> 8}.${addr & 255}`, ...(token ? { authorization: "Bearer " + token } : {}), ...(json ? { "content-type": "application/json" } : {}) }, ...(json ? { body: J(json) } : {}) });
    return { status: r.status, ...JSON.parse((await r.text()) || "{}") };
  };
  const until = async (f, ms = 60000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) { const v = await f(); if (v) return v; } return null; };
  async function terminal(pasted, name) {
    const code = await readCliCode(pasted), ctx = { aud: code.aud, account: idOfBytes(Uint8Array.from(Buffer.from(sha("sagebrush-account\n" + code.account).slice(0, 32), "hex"))) };
    const sign = await keyFromSeed(random(32)), kem = await E.newKem(), id = newId(), nN = random(32), wire = new CliJoinChannel(code, "device");
    const rec = { id, name, kind: "cli", sign: b64u(sign.raw), kem: b64u(kem.publicRaw) };
    const first = { account: code.account, session: code.session, access: code.access, msg: await wire.seal(phaseText({ v: 1, account: ctx.account, device: rec, commit: await commitOf(rec, nN) })) };
    const joined = await ask(null, "POST", "device/join", first), t = joined.token;
    const message = (n, ms) => until(async () => { const r = await ask(t, "GET", "device/join/message/" + n); return r.status === 200 ? r.msg : null; }, ms);
    let m2, at, last;
    return {
      id, code, joined, message,
      async digits() {
        m2 = parsePhase(2, await wire.open(await message(2)));
        await ask(t, "POST", "device/join/message/3", { msg: await wire.seal(phaseText({ v: 1, nN: b64u(nN) })) });
        return shortCode(code.session, rec, m2.device, nN, unb64(m2.nE));
      },
      async answer() {
        const m4 = parsePhase(4, await wire.open(await message(4)));
        at = await E.replayFrom((await ask(t, "GET", "device/join/chain?from=0")).entries.map((e) => new TextEncoder().encode(e)), ctx, {});
        const by = at.devices.get(m2.device.id), want = E.nextBody(at, ctx, "add", { device: rec, pop: null });
        if (by?.removed !== null || b64u(by.sign) !== m2.device.sign || at.head !== m2.head.hash || canonText(m4.draft) !== canonText(want)) throw new Error("not this device's add");
        const mac = await E.respond(hpke, kem, unb64(m4.enc), await E.preEntryHash(want)), final = { ...want, pop: { enc: m4.enc, mac: b64u(mac) } };
        const cosig = await sign.sign(E.signedBytes(E.CHAIN_TYPE, E.deviceSigner(m2.device.id, { key: await keyId("ed25519", unb64(m2.device.sign)) }), final));
        last = await ask(t, "POST", "device/join/message/5", { msg: await wire.seal(phaseText({ v: 1, mac: b64u(mac), cosig: b64u(cosig) })) });
        return last.status;
      },
      /** its own add, just after the head it checked; then its own token, and the epoch's secret opened */
      async finish(ms) {
        const news = await until(async () => { const r = await ask(t, "GET", `device/join/chain?from=${at.seq + 1}`); return r.entries?.length ? r.entries : null; }, ms);
        if (!news) return null;
        const state = (await E.applyChainEntry(at, new TextEncoder().encode(news[0]), ctx)).state;
        if (b64u(state.devices.get(id).sign) !== rec.sign) throw new Error("another device's add");
        const { challenge } = await ask(null, "POST", "device/challenge", { account: code.account, device: id });
        const s = await ask(null, "POST", "device/token", { account: code.account, device: id, challenge, sig: b64u(await sign.sign(cliTokenMessage({ ...ctx, challenge, signer: id }))) });
        const w = await ask(s.token, "GET", "device/wrapper");
        const got = await E.openWrapper({ hpke, state, ctx, bytes: new TextEncoder().encode(w.wrapper), me: { kind: "device", id, recipient: kem }, seen: () => false });
        return { token: s.token, opened: got.S.length === 32 };
      },
    };
  }
  return { ask, until, terminal };
}
