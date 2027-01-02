// A model's requests go to its own address only (agents/openmodel/pi.ts fetchFor, words.ts movedOn): an address that
// answers with another one is named to the person, and nothing is sent there. Two made-up servers on this computer.
//   bun host/test/test-openmodel-address.mjs
// ci: checks.1 order=59 runner=bun
import "../../web/own-home.mjs";
import { keyInfoOf, movedOn } from "../src/agents/openmodel/words.ts";
import { catalogue, oneModel } from "../src/agents/openmodel/facts.ts";
import { fetchFor, piOpenAI, runAgentPi } from "../src/agents/openmodel/pi.ts";
import { check } from "./kit.mjs";

const { ok, done } = check("openmodel-address");
process.env.SB_OPENMODEL_RETRY_MS = "20";
const KEY = "xq-Test9ZkLm4Rt7Wv2Yb8Nc3Pd6";
const there = [], here = [];
const other = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(q) { there.push([q.method, await q.text()]); return Response.json({ data: { limit: 1 } }); } });
let status = 307, to = "";
const first = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(q) { here.push(q.method); await q.text(); return new Response("moved", { status, headers: to ? { location: to } : {} }); } });
const base = `http://127.0.0.1:${first.port}/v1`, its = `http://127.0.0.1:${other.port}`;

for (const openrouter of [false, true]) for (const s of [301, 302, 303, 307, 308]) {
  status = s; to = `${its}/v2/secret-abc/chat/completions?token=abc`; here.length = 0;
  const spec = piOpenAI({ base, key: () => KEY, model: "m", openrouter });
  const r = await runAgentPi(spec, { call: async () => ({ text: "" }) }, "a private question", { maxSteps: 5, maxTokens: 1000, signal: new AbortController().signal, system: "S", specs: [] });
  const why = r.errors.at(-1) ?? "";
  ok(r.stop === "error" && there.length === 0 && here.length === 1 && why.includes(`another address, ${its}. `) && !/v2|token|abc/.test(why) && (openrouter || /If you trust it, enter/.test(why)), `${s}, ${openrouter ? "OpenRouter" : "an own address"}: nothing goes to the other address, asked once, and it's named`, [r.stop, there, here, why]);
}
// (the same computer by another name or port, and http to https, are other addresses too)
let knocks = 0;
const door = Bun.listen({ port: 0, hostname: "127.0.0.1", socket: { open(c) { knocks++; c.end(); }, data() {} } });
for (const [what, l] of [["another port", `http://127.0.0.1:${door.port}/v1/chat/completions`], ["another name", `http://localhost:${door.port}/v1/chat/completions`], ["https", `https://127.0.0.1:${door.port}/v1/chat/completions`]]) for (const openrouter of [false, true]) {
  status = 307; to = l; here.length = 0;
  const r = await runAgentPi(piOpenAI({ base, key: () => KEY, model: "m", openrouter }), { call: async () => ({ text: "" }) }, "a private question", { maxSteps: 5, maxTokens: 1000, signal: new AbortController().signal, system: "S", specs: [] });
  ok(r.stop === "error" && knocks === 0 && here.length === 1 && r.errors.at(-1).includes(`another address, ${new URL(l).origin}. `), `to ${what}${openrouter ? ", OpenRouter" : ""}: not even a connection, and it's named`, [knocks, here, r.errors]);
}
door.stop(true);
for (const ms of [null, 5000]) {
  status = 308; to = its;
  const r = await fetchFor(`${base}/x`, { method: "POST", body: "private" }, ms);
  ok(r.status === 308 && there.length === 0, `fetchFor gives the 3xx back (${ms === null ? "no limit" : "with a limit"})`, [r.status, there]);
}
status = 302; to = its;
ok(await keyInfoOf(base, KEY) === null && there.length === 0, "what's asked about a key isn't sent on either", there);
ok(/another address, http:\/\/h\. /.test(movedOn("http://h/v1/chat/completions", "/v2/chat/completions", true)) && /https:\/\/new\.example\. /.test(movedOn("http://h/v1", "https://me:pw@new.example/v1/?k=1#x", true)) && !/me|pw|v1/.test(movedOn("http://h/v1", "https://me:pw@new.example/v1", true).split(". ")[0]), "a path alone, a sign-in, a query: only the origin is named");
ok([null, "", "javascript:alert(1)", "http://[bad"].every((l) => /doesn't name.*Check this model's address/.test(movedOn("http://h/v1", l, true))), "no address, or no web address: said so");
// ================= every place that asks a model's address, each code: one request at the first server, none at the other. Its answer's
// text never ends here: whoever read it would wait for ever
{
  const hits = [], got = [];
  const end = (host) => Bun.serve({ port: 0, hostname: host, async fetch(q) { got.push([host, q.method, [...q.headers.keys()], await q.text()]); return Response.json({ data: [{ id: "a/m" }] }); } });
  const ends = ["127.0.0.1", "127.0.0.2", "::1"].flatMap((h) => { try { return [end(h)]; } catch { return []; } }); // (the person's own computer, by its other addresses)
  let code = 307, loc = "";
  const open = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 0, async fetch(q) { hits.push(q.method); await q.text(); return new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{"error":{"message":"bodytoken-3333')); } }), { status: code, headers: { location: loc } }); } });
  const from = `http://127.0.0.1:${open.port}/pathtoken-1111/v1`, soon = (p) => Promise.race([p, new Promise((r) => setTimeout(() => r("still waiting"), 3000))]);
  const secret = /pathtoken|loctoken|bodytoken|1111|2222|3333|user|pass|xq-Test/;
  for (const e of ends) for (code of [301, 302, 303, 307, 308]) {
    const host = e.url.host;
    loc = `http://user:pass@${host}/loctoken-2222/v1?key=loctoken-2222#loctoken-2222`;
    for (const openrouter of [false, true]) {
      hits.length = 0;
      const r = await soon(runAgentPi(piOpenAI({ base: from, key: () => KEY, model: "m", openrouter }), { call: async () => ({ text: "" }) }, "a private question", { maxSteps: 5, maxTokens: 1000, signal: new AbortController().signal, system: "S", specs: [] }));
      const why = r.errors?.join("\n") ?? "";
      ok(r.stop === "error" && hits.length === 1 && got.length === 0 && why.includes(`http://${host}. `) && !secret.test(why), `${code} to ${host}${openrouter ? ", OpenRouter" : ""}: ends at once, one request here, none there, and only the origin is said`, [r, hits, got]);
    }
    for (const ms of [null, 2000]) {
      hits.length = 0;
      const r = await soon(fetchFor(`${from}/chat/completions`, { method: "POST", body: "private", headers: { authorization: `Bearer ${KEY}`, "x-api-key": KEY } }, ms));
      ok(r.status === code && hits.length === 1 && got.length === 0, `${code} to ${host}: fetchFor (${ms === null ? "no limit" : "with a limit"}) sends no header and no text there`, [r.status, hits, got]);
      void r.body?.cancel().catch(() => {});
    }
    for (const [what, ask] of [["the key", () => keyInfoOf(from, KEY)], ["the list of models", () => catalogue(from)], ["one model", () => oneModel(from, "a/m")]]) {
      hits.length = 0;
      const r = await soon(ask().catch((x) => String(x)));
      ok(r === null && hits.length === 1 && got.length === 0, `${code} to ${host}: ${what}, one request here, none there, nothing known`, [r, hits, got]);
    }
  }
  ok(ends.length >= 1 && (await (await fetch(ends[0].url)).json()).data.length === 1 && got.length === 1, "the other server does answer, when it's asked");
  open.stop(true); for (const e of ends) e.stop(true);
}
// ================= with a proxy set: an address with http:// is asked directly, on this computer or another, by everything that asks a
// model's address; one with https:// goes by the proxy, as the computer is set
{
  // (`via`: the first line of every request that the made-up proxy gets)
  const via = [], P = Bun.listen({ port: 0, hostname: "127.0.0.1", socket: { data(c, b) { via.push(b.toString().split("\r\n")[0]); c.end("HTTP/1.1 502 Bad Gateway\r\ncontent-length: 5\r\nconnection: close\r\n\r\nproxy"); } } });
  let n = 0; const S = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(q) { n++; await q.text(); return new Response("server"); } });
  const set = ["HTTP_PROXY", "http_proxy", "HTTPS_PROXY", "https_proxy", "ALL_PROXY", "all_proxy"], names = [...set, "NO_PROXY", "no_proxy"], was = names.map((k) => process.env[k]);
  for (const k of names) delete process.env[k];
  for (const k of set) process.env[k] = `http://127.0.0.1:${P.port}`;
  const asks = (base, ms) => [["a chat", () => fetchFor(`${base}/chat/completions`, { method: "POST", body: "private", headers: { authorization: `Bearer ${KEY}` }, signal: AbortSignal.timeout(ms) }, null)], ["a chat, with a limit", () => fetchFor(`${base}/chat/completions`, { method: "POST", body: "private" }, ms)],
    ["the key", () => keyInfoOf(base, KEY, AbortSignal.timeout(ms))], ["the list of models", () => Promise.race([catalogue(base), Bun.sleep(ms)])], ["one model", () => Promise.race([oneModel(base, "a/m"), Bun.sleep(ms)])]];
  try {
    for (const h of ["127.0.0.1", "localhost"]) for (const [what, ask] of asks(`http://${h}:${S.port}/v1`, 2000)) { n = 0; const r = await ask().catch((e) => String(e)), t = r instanceof Response ? await r.text() : "server"; ok(t === "server" && n === 1 && via.length === 0, `a proxy is set: ${what} at ${h} is asked directly`, [t, n, via]); }
    for (const h of ["10.99.98.97:8000", "192.168.213.97", "model.example", "[fd00::97]:8000"]) for (const [what, ask] of asks(`http://${h}/v1`, 300)) { via.length = 0; await ask().catch(() => {}); ok(via.length === 0, `…and ${what} at http://${h}, in the person's own network, directly`, via); }
    for (const [what, ask] of asks("https://model.example/v1", 2000)) { via.length = 0; await ask().catch(() => {}); ok(via.length > 0 && via.every((l) => l.startsWith("CONNECT model.example:443 ")), `…${what} at an address with https:// by the proxy, as the computer is set`, via); }
  } finally { names.forEach((k, i) => { if (was[i] === undefined) delete process.env[k]; else process.env[k] = was[i]; }); P.stop(true); S.stop(true); }
}
first.stop(true); other.stop(true);
done();
