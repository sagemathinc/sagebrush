// The person's terminals on the assembled host (host/src/term/terms.ts, verbs/term.ts), with real shells over the real
// transport: who may open one, whose it is, what is kept, that a cut connection loses and repeats no byte, that typing
// keeps its order over a slow link, the limits, and how each ends.
//   bun host/test/test-term.mjs
// ci: checks.1 order=60 runner=bun
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startHost } from "../src/main.ts";
import { ERR } from "../src/protocol.ts";
import { fingerprint } from "../src/sessions.ts";
import { ALL_MAX, KEEP, OWN_MAX, WINDOW } from "../src/term/terms.ts";
import { connectClient, keyOf, newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("term");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const root = tempHome("sbterm-"), home = join(root, "home"), hostDir = join(home, ".sagebrush-host");
mkdirSync(join(home, "proj"), { recursive: true });
const STUBS = new URL("./stubs/", import.meta.url).pathname;
// (a plain shell with a fixed prompt; and what the host holds that no shell may be given)
Object.assign(process.env, { SHELL: "/bin/sh", PS1: "$ ", SB_RELAY_TOKEN: "relay-token-value", SAGEBRUSH_API_KEY: "api-key-value", SB_PLAIN: "plain-value" });
const logs = [];
const H = startHost({ dir: hostDir, name: "Test Box", work: join(home, "work"), home, port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: (s) => logs.push(s) });
const at = { url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw };
const pair = async (device, kind = "browser", o = {}) => (await pairedClient({ yes: H, ...at, ...o, device }, { kind, code: H.pairingLink().code })).client;
const again = async (device, o = {}) => (await pairedClient({ ...at, ...o, device }, { kind: "browser" })).client;
const D1 = newDevice(), D2 = newDevice();
const A = await pair(D1), B = await pair(D2);
const S = { cols: 100, rows: 30 }, b64 = (s) => Buffer.from(s).toString("base64");
/** A client's output of one terminal as a page keeps it: `skipped` counts bytes the host left out, `odd` any that came twice. */
function screen(c, id, from = 0) {
  const s = { from, at: from, parts: [], ats: [], skipped: 0, odd: 0, seen: 0, ack: true,
    take() {
      for (; s.seen < c.notes.length; s.seen++) {
        const n = c.notes[s.seen];
        if (n.method !== "term.data" || n.params.id !== id) continue;
        const d = Buffer.from(n.params.data, "base64");
        if (n.params.at > s.at) s.skipped += n.params.at - s.at;
        if (n.params.at < s.at) s.odd++;
        s.at = n.params.at + d.length; s.parts.push(d); s.ats.push(n.params.at);
        if (s.ack) void c.call("term.ack", { id, at: s.at });
      }
      return s;
    },
    bytes: () => Buffer.concat(s.take().parts), text: () => s.bytes().toString("utf8") };
  return s;
}
const exits = (c, id) => c.notes.filter((n) => n.method === "term.exit" && n.params.id === id).map((n) => n.params);
const type = (c, id, text) => c.call("term.input", { id, data: b64(text) });
const why = (r) => r.error?.data?.reason;

// ================= who may
{
  const cli = await pair(newDevice(), "cli");
  const names = ["open", "attach", "input", "ack", "resize", "close", "end", "list"].map((n) => `term.${n}`);
  const rs = await Promise.all(names.map((n) => cli.call(n, { id: "main", ...S })));
  ok(rs.every((r) => r.error?.code === ERR.NOT_ALLOWED && /isn't for a cli/.test(r.error.message)), "a paired device that isn't a browser: every term verb refused", rs);
  ok(!H.tools.names().some((n) => /term|shell/i.test(n)), "no agent's tool is a terminal", H.tools.names());
  const { client: X } = await connectClient({ ...at, device: newDevice() });
  void X.call("term.open", { id: "main", ...S });
  ok((await X.closed).code === 4400 && H.terms.list({ key: "" }).length === 0, "before hello: the connection is closed, and nothing was started");
  cli.close();
}

// ================= what's typed and isn't shown; and an echo isn't held up
{
  const D = newDevice(), c = await pair(D), said = () => c.notes.filter((n) => n.method === "term.hidden" && n.params.id === "pw").map((n) => n.params.hidden);
  const o = await c.call("term.open", { id: "pw", ...S, cwd: home }), s = screen(c, "pw");
  const plain = await c.call("term.input", { id: "pw", data: b64("printf 'Password: '; stty -echo; read p; stty echo; echo got=$p\n"), src: "pg", from: 0 });
  ok(plain.result.hidden === undefined && await until(() => said().length === 1) && said()[0] === true, "a program that asks for a password, its prompt written first: the page is told that typing isn't shown", said());
  const joined = await again(D);
  const at = await joined.call("term.attach", { id: "pw", have: 0 });
  ok(o.result.hidden === false && at.result.hidden === true, "…a page that joins then, by the answer", [o, at]);
  joined.close();
  const n = 63, r = await c.call("term.input", { id: "pw", data: b64("pass\n"), src: "pg", from: Buffer.byteLength("printf 'Password: '; stty -echo; read p; stty echo; echo got=$p\n") });
  ok(r.result.hidden === true, "…and the answer to typing says it", r);
  ok(await until(() => said().length === 2) && said()[1] === false && await until(() => s.text().includes("got=pass")), "…and when it's over", { n, said: said() });
  await type(c, "pw", "bash --norc --noprofile\n"); await sleep(500);
  const back = await again(D);
  ok((await back.call("term.attach", { id: "pw", have: 0 })).result.hidden === false, "…and a page that was away meanwhile");
  back.close();
  ok(said().length === 2, "a shell that edits its line, and echoes by itself, isn't taken for one", said());
  await type(c, "pw", "\u0004"); await sleep(200);
  await type(c, "pw", "stty -echo -icanon; cat\n"); await sleep(300); s.take();
  const times = [];
  for (let i = 0; i < 20; i++) { const n = c.notes.length, t0 = performance.now(); void type(c, "pw", "\n"); while (!c.notes.slice(n).some((x) => x.method === "term.data")) await new Promise((r) => setImmediate(r)); times.push(performance.now() - t0); await sleep(20); }
  times.sort((a, b) => a - b);
  // (a wait would hold back every one of them, by 5 ms: a busy machine only some)
  ok(times[4] < 4, "what a program answers to a key goes out at once, not after a wait for more", times.map((x) => +x.toFixed(1)));
  await c.call("term.close", { id: "pw" }); c.close();
}

// ================= params
{
  const refused = async (m, p) => (await A.call(m, p)).error?.code === ERR.BAD_PARAMS;
  ok((await Promise.all([{ run: "id" }, { argv: ["id"] }, { env: { X: "1" } }, { account: "x" }, { signIn: { agent: "claude", id: "a", env: {} } }, { signIn: { agent: "claude", id: "a" }, cwd: "/" }].map((x) => refused("term.open", { id: "t", ...S, ...x })))).every(Boolean), "term.open with a program, arguments, a variable or an unknown field: refused, never ignored");
  ok((await Promise.all([{ id: "../x" }, { id: "" }, { id: "a/b" }, { id: "x".repeat(41) }, { cols: 9 }, { cols: 501 }, { rows: 2 }, { rows: 1.5 }, { cwd: "proj" }, { cwd: "/a\u0007" }].map((x) => refused("term.open", { id: "t", ...S, ...x })))).every(Boolean), "a bad id, size or folder: refused");
  ok(await refused("term.input", { id: "main", data: "A" }) && await refused("term.input", { id: "main", data: b64("x".repeat((64 << 10) + 1)) }), "input that isn't base64, or over 64 KiB: refused");
  const s = await A.call("term.open", { id: "si", ...S, signIn: { agent: "claude", id: "a" } });
  ok(why(s) === "refused", "a sign-in of a program the host was given, which isn't its to change: refused, said plainly", s);
  ok((await A.call("term.list", {})).result?.terminals.length === 0, "none of these started anything");
}

// ================= the shell
const o1 = await A.call("term.open", { id: "main", ...S });
const sA = screen(A, "main");
ok(o1.result?.joined === false && o1.result.cwd === home && o1.result.cols === 100, "the shell opens, in the home folder", o1);
await type(A, "main", "stty -echo; echo pid=$$; env > env.txt; stty size; tty; echo re''ady\n");
ok(await until(() => sA.text().includes("ready")), "it runs what's typed", sA.text());
const shellPid = Number(/pid=(\d+)/.exec(sA.text())?.[1]);
ok(/30 100/.test(sA.text()) && /\/dev\/(pts|tty)/.test(sA.text()), "in a real terminal of the page's size");
const env = readFileSync(join(home, "env.txt"), "utf8");
ok(!/relay-token-value|api-key-value/.test(env) && /SB_PLAIN=plain-value/.test(env) && /TERM=xterm-256color/.test(env), "its environment is the host's without the host's secrets");
await A.call("term.resize", { id: "main", cols: 80, rows: 24 });
await type(A, "main", "stty size\n");
ok(await until(() => sA.text().includes("24 80")), "resized");

// another browser joins it; its screen, and both see what follows
ok((await B.call("term.input", { id: "main", data: b64("echo no\n") })).error?.data?.reason === "gone", "a browser that hasn't joined can't type in it");
const j = await B.call("term.open", { id: "main", ...S });
const sB = screen(B, "main");
ok(j.result?.joined === true && j.result.run === o1.result.run && await until(() => sB.text().includes("ready")), "a second browser joins the same shell and gets what it showed", j);
await type(B, "main", "echo from-b\n");
ok(await until(() => sA.text().includes("from-b") && sB.text().includes("from-b")), "both see what either types");
ok((await A.call("term.list", {})).result.terminals[0].attached === 2, "…and the list says two browsers show it");
await B.call("term.close", { id: "main" });
B.close();
await sleep(50);
ok(alive(shellPid) && (await A.call("term.list", {})).result.terminals[0].attached === 1, "a browser that leaves: the shell goes on");

// ================= typing keeps its order over a slow link (each way held 150 ms, and cut into odd pieces)
const proxies = [];
function slow(ms, piece) {
  const later = (sock, d) => { const b = Buffer.from(d); for (let i = 0; i < b.length; i += piece) { const x = b.subarray(i, i + piece); setTimeout(() => { sock.q = Buffer.concat([sock.q ?? Buffer.alloc(0), x]); flush(sock); }, ms); } };
  const flush = (s) => { if (!s.q?.length || !s.up) return; const n = s.write(s.q); s.q = s.q.subarray(Math.max(0, n)); };
  const p = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: {
    open(c) { c.up = true; c.early = []; void Bun.connect({ hostname: "127.0.0.1", port: H.transport.loopbackPort, socket: { open(h) { h.up = true; h.peer = c; c.peer = h; for (const d of c.early) later(h, d); }, data(h, d) { later(c, d); }, drain: flush, close() { c.end(); } } }); },
    data(c, d) { if (c.peer) later(c.peer, d); else c.early.push(Buffer.from(d)); }, drain: flush, close(c) { c.peer?.end(); } } });
  proxies.push(p);
  return { url: `ws://127.0.0.1:${p.port}/sagebrush` };
}
{
  const C = await again(D1, slow(150, 700));
  await C.call("term.open", { id: "typing", ...S, cwd: join(home, "proj") });
  const sc = screen(C, "typing");
  await type(C, "typing", "stty raw -echo; echo go''on; head -c 6000 > typed.txt; echo al''l\n");
  await until(() => sc.text().includes("goon"));
  const keys = Array.from({ length: 1500 }, (_, i) => String(i % 1000).padStart(3, "0") + ",");
  const t0 = performance.now();
  const answers = [];
  // (as a page does: 60 at a time on their way, the next without waiting for their answers one by one)
  for (let i = 0; i < keys.length; i += 60) answers.push(...(await Promise.all(Array.from({ length: Math.min(60, keys.length - i) / 10 }, (_, k) => type(C, "typing", keys.slice(i + k * 10, i + k * 10 + 10).join(""))))));
  ok(answers.every((r) => r.result) && await until(() => sc.text().includes("all")) && readFileSync(join(home, "proj", "typed.txt"), "utf8") === keys.join(""), `6000 characters in ${answers.length} calls, sent before the answers came, over a link of 300 ms: all, in order (${Math.round(performance.now() - t0)} ms)`);
  await C.call("term.end", { id: "typing" });
  C.close();
}

// ================= a cut connection: no byte lost, none twice, wherever it's cut
{
  const E = "\x1b", piece = `é漢🙂${E}[1;38;2;10;200;30mgreen${E}[0m${E}]0;títle\x07|`;
  const want = Buffer.from(piece.repeat(40));
  writeFileSync(join(home, "proj", "bytes.bin"), want);
  let C = await again(D1);
  const o = await C.call("term.open", { id: "cut", ...S, cwd: join(home, "proj") });
  let sc = screen(C, "cut");
  await type(C, "cut", "stty raw -echo; printf 'BEG''IN'; cat bytes.bin; printf 'EN''D'\n");
  await until(() => sc.text().includes("END"));
  const all = sc.bytes(), start = all.indexOf("BEGIN") + 5, one = Buffer.byteLength(piece);
  ok(all.subarray(start, start + want.length).equals(want), "the bytes come as the program wrote them");
  // (from every byte of one round of it: in the middle of each multi-byte character and of each escape sequence)
  let good = 0;
  for (let k = 0; k < one; k++) {
    const have = start + one * 3 + k, D = k % 8 ? C : ((C.close(), C = await again(D1)));
    const from = D.notes.length;
    const r = await D.call("term.attach", { id: "cut", have, run: o.result.run });
    await until(() => D.notes.slice(from).some((n) => n.method === "term.data" && n.params.at + Buffer.from(n.params.data, "base64").length >= all.length));
    const ds = D.notes.slice(from).filter((n) => n.method === "term.data");
    if (r.result?.total === all.length && ds[0].params.at === have && Buffer.concat([all.subarray(0, have), ...ds.map((n) => Buffer.from(n.params.data, "base64"))]).equals(all)) good++;
  }
  ok(good === one, `taken up again from each of ${one} places, inside characters and escape sequences: the same bytes every time`, good);
  // (output while nobody is connected, then the rest of it)
  await type(C, "cut", "sleep 0.4; printf 'WHILE''-AWAY'\n");
  C.close();
  await sleep(900);
  C = await again(D1);
  const back = await C.call("term.attach", { id: "cut", have: all.length, run: o.result.run });
  sc = screen(C, "cut", all.length);
  ok(back.result?.joined && await until(() => sc.text().includes("WHILE-AWAY")) && !sc.skipped && !sc.odd, "what it wrote with no page connected comes after", sc.text());
  const wrong = await C.call("term.attach", { id: "cut", have: 5, run: "another" });
  const first = C.notes.length;
  await until(() => C.notes.length > first);
  ok(wrong.result?.run === o.result.run && C.notes.slice(first).find((n) => n.method === "term.data")?.params.at === 0, "a count from another run of it says nothing: all that's kept is sent, from its start");
  // (what a program asks with no page connected: the page that was in use may answer it when it's back, for a few seconds)
  await sleep(100);
  const sent = (await C.call("term.attach", { id: "cut", have: 0, run: o.result.run })).result;
  ok(sent.asked === sent.total && sent.lost === undefined, "joined again by the page in use: what was asked in the output it was sent isn't asked again", sent);
  sc = screen(C, "cut"); await until(() => sc.take().at === sent.total);
  await type(C, "cut", "sleep 0.3; printf 'ASK''ING'\n");
  C.close();
  await sleep(700);
  C = await again(D1);
  const soon = (await C.call("term.attach", { id: "cut", have: sent.total, run: o.result.run })).result;
  ok(soon.lost <= sent.total && soon.asked === sent.total && soon.total > sent.total, "its connection broke: from which byte on it may answer what was asked meanwhile", { sent, soon });
  C.close();
  await sleep(5700);
  C = await again(D1);
  const later = (await C.call("term.attach", { id: "cut", have: sent.total, run: o.result.run })).result;
  ok(later.lost === later.total && later.asked === later.total, "seconds later that isn't answered any more: it would be typed into what reads next", later);
  // (5 seconds are 5 seconds, not a half more)
  const t = H.terms.terms.get([...H.terms.terms.keys()].find((k) => k.endsWith("/cut")));
  t.marks = [{ at: 0, ms: performance.now() - 5001 }, { at: 7, ms: performance.now() - 4000 }];
  ok(H.terms.old(t) === 7, "what came over 5 seconds ago is too old, by a millisecond too", t.marks);
  await C.call("term.end", { id: "cut" });
  C.close();
}
{
  // (the shell, in two browsers: one's connection breaks, and the other is the one in use)
  const P = await again(D1), Q = await again(D2);
  await P.call("term.open", { id: "main", ...S });
  await Q.call("term.open", { id: "main", ...S });
  await P.call("term.resize", { id: "main", ...S, use: true });
  P.close();
  ok(await until(() => Q.notes.some((n) => n.method === "term.pages" && n.params.yours)), "one's connection breaks: the other is told it's the one in use", Q.notes.filter((n) => n.method === "term.pages").map((n) => n.params));
  const P2 = await again(D1), r = (await P2.call("term.open", { id: "main", ...S })).result;
  ok(r.joined && r.lost === undefined && r.asked <= r.total, "another page has been in use since: it answers, not the one that's back", r);
  P2.close(); Q.close();
}
{
  // (two pages of one browser: the first's connection breaks, the second comes and breaks too: only the second may answer)
  const M = await again(D1), m = (await M.call("term.open", { id: "tabs", ...S, cwd: home })).result;
  M.close();
  await sleep(200);
  const N = await again(D1), n = (await N.call("term.attach", { id: "tabs", have: 0, run: m.run })).result;
  ok(m.me && n.me && m.me !== n.me && n.by === m.me && n.lost !== undefined, "a page of this browser's that comes is told which page was in use when its connection broke", { m, n });
  N.close();
  await sleep(200);
  const M2 = await again(D1), back = (await M2.call("term.attach", { id: "tabs", have: 0, run: m.run })).result;
  ok(back.by === n.me && back.age >= 400 && back.age < 60_000, "…and the first, back again, that it was the second; and how long ago the shell began", back);
  await M2.call("term.end", { id: "tabs" });
  M2.close();
}

// ================= whose it is
const B2 = await again(D2);
{
  await A.call("term.open", { id: "own", ...S, cwd: join(home, "proj") });
  const s = screen(A, "own");
  await type(A, "own", "echo pid=$$ in=$PWD\n");
  ok(await until(() => s.text().includes(`in=${join(home, "proj")}`)), "a shell in a folder starts there");
  const tries = [await B2.call("term.attach", { id: "own", have: 0 }), await B2.call("term.input", { id: "own", data: b64("x") }), await B2.call("term.resize", { id: "own", ...S }), await B2.call("term.attach", { id: "never", have: 0 })];
  ok(tries.every((r) => why(r) === "gone") && tries[0].error.message === tries[3].error.message, "another browser can't attach, type or resize, and is told the same as for one that never was", tries);
  await B2.call("term.close", { id: "own" });
  const l = (await B2.call("term.list", {})).result.terminals.find((t) => t.id === "own");
  ok(l && l.mine === false && l.device === fingerprint(keyOf(D1)) && Object.keys(l).sort().join() === "attached,device,id,kind,mine,run,since", "the list says it's there, whose and since when, and no more", l);
  const its = (await A.call("term.list", {})).result.terminals.find((t) => t.id === "own");
  ok(its?.mine === true && its.folder === join(home, "proj") && its.run === l.run, "…and to its own browser, the folder", its);
  ok((await B2.call("term.end", { id: "own" })).result?.ended === false, "ending it by its id alone: not this browser's");
  const e = await B2.call("term.end", { id: "own", device: l.device });
  ok(e.result?.ended === true && await until(() => exits(A, "own").length === 1) && /in this or another browser/.test(exits(A, "own")[0].why), "…but the person may end it from another browser, and its page is told", exits(A, "own"));
  const denied = await A.call("term.open", { id: "d", ...S, cwd: hostDir });
  ok(why(denied) === "refused", "a shell in the host's own folder: refused", denied);
  const lost = await A.call("term.open", { id: "l", ...S, cwd: join(home, "nowhere") });
  ok(lost.result?.cwd === home && /isn't there any more/.test(lost.result.note), "a folder that's gone: the home folder, and it says so", lost);
  await A.call("term.close", { id: "l" });
  ok(why(await A.call("term.open", { id: "main", ...S, cwd: join(home, "proj") })) === undefined, "opening the shell while it runs only joins it");
}

// ================= limits
{
  const rs = [];
  for (let i = 0; i <= OWN_MAX; i++) rs.push(await A.call("term.open", { id: `n${i}`, ...S, cwd: home }));
  ok(rs.slice(0, OWN_MAX).every((r) => r.result) && why(rs[OWN_MAX]) === "limit", `at most ${OWN_MAX} of a browser's own`, rs.at(-1));
  // (a program that doesn't read)
  await type(A, "n0", "stty raw -echo; sleep 30\n");
  await sleep(300);
  const big = b64("y".repeat(64 << 10)), ins = [];
  for (let i = 0; i < 20; i++) ins.push(await A.call("term.input", { id: "n0", data: big }));
  ok(ins.filter((r) => r.result).length <= 16 && why(ins.at(-1)) === "busy", "typing into a program that doesn't read: at most 1 MiB waits, then refused", ins.filter((r) => r.result).length);
  // (typing with its place: refused, then sent again; what went in order isn't typed before what was refused)
  const at = (c, id, from, text, src = "p1") => c.call("term.input", { id, src, from, data: b64(text) });
  ok(why(await at(A, "n0", 0, "y".repeat(64 << 10))) === "busy" && why(await at(A, "n0", 64 << 10, "y")) === "busy", "after a refusal, what comes later in the same typing is refused too");
  await type(A, "n1", "stty raw -echo; echo go''on; head -c 12 > once.txt; echo al''l\n");
  const s1 = screen(A, "n1");
  await until(() => s1.text().includes("goon"));
  const rs1 = [await at(A, "n1", 0, "abcd"), await at(A, "n1", 0, "abcd"), await at(A, "n1", 2, "cdef"), await at(A, "n1", 7, "h"), await at(A, "n1", 6, "gh"), await at(A, "n1", 0, "WXYZ", "p2")];
  ok(await until(() => s1.text().includes("all")) && readFileSync(join(home, "once.txt"), "utf8") === "abcdefghWXYZ" && rs1.map((r) => r.result?.typed ?? why(r)).join() === "4,4,6,busy,8,4", "typing sent again after a lost answer goes in once, in its place; another page's is its own", rs1);
  ok((await A.call("term.input", { id: "n1", data: "", src: "p1" })).error?.code === ERR.BAD_PARAMS, "a name for the typing without a place in it: refused");
  // (the first piece of a page's typing refused before it got here, as one that comes too late is: the next isn't its beginning)
  const rest = await at(A, "n2", 5, "echo re''st\n", "p9"), whole = await at(A, "n2", 0, "echo who''le\n", "p9"), sw = screen(A, "n2");
  ok(rest.error?.data?.reason === "refused" && whole.result?.typed === 13 && await until(() => /whole/.test(sw.text())) && !/rest|re''st/.test(sw.text()), "the rest of a line whose beginning never came isn't typed; from its first byte on, it is", { rest, whole });
  // (a program that does read may be typed into without end: more than may wait, in pieces of the size Bun says nothing of)
  await type(A, "n2", "stty raw -echo; echo go''on; exec cat\n");
  const s2 = screen(A, "n2");
  await until(() => s2.text().includes("goon"));
  const from2 = s2.take().at, block = "0123456789abcdef".repeat(256);
  let took = 0;
  for (let i = 0; i < 300; i++) { if (!(await type(A, "n2", block)).result) break; took++; await until(() => s2.take().at >= from2 + (i + 1) * 4096, 3000, 1); }
  ok(took === 300 && s2.at - from2 >= 300 * 4096 && (await type(A, "n2", "!")).result, "1.2 million characters typed into a program that reads them: every call taken, and all of it echoed", { took, at: s2.at - from2 });
  // (…and what waited for one that didn't, in order once it does)
  await type(A, "n3", "stty raw -echo; echo go''on; sleep 1; head -c 600000 | cksum; echo al''l\n");
  const s3 = screen(A, "n3");
  await until(() => s3.text().includes("goon"));
  const much = Buffer.from(Array.from({ length: 600_000 }, (_, i) => 33 + (i * 7 + (i >> 9)) % 90));
  for (let i = 0; i < much.length; i += 60_000) await A.call("term.input", { id: "n3", data: much.subarray(i, i + 60_000).toString("base64") });
  writeFileSync(join(home, "much"), much);
  await until(() => s3.text().includes("all"));
  const sum = Bun.spawnSync(["cksum"], { stdin: readFileSync(join(home, "much")) }).stdout.toString().split(" ")[0];
  ok(s3.text().includes(sum), "600,000 characters typed before the program read any: it gets them all, as typed", { sum, got: s3.text().slice(-60) });
  // (a page's place in its typing isn't lost to the pages after it)
  await type(A, "n1", "stty raw -echo; echo ag''ain; head -c 43 > many.txt; echo do''ne\n");
  await until(() => s1.text().includes("again"));
  await at(A, "n1", 0, "A", "q0");
  for (let i = 1; i <= 40; i++) await at(A, "n1", 0, ".", `q${i}`);
  const re = await at(A, "n1", 0, "A", "q0");
  await at(A, "n1", 1, "XY", "q0");
  ok(re.result?.typed === 1 && await until(() => s1.text().includes("done")) && readFileSync(join(home, "many.txt"), "utf8") === "A" + ".".repeat(40) + "XY", "typing sent again after forty other pages typed: still once");
  for (let i = 0; i < OWN_MAX; i++) await A.call("term.close", { id: `n${i}` });
  ok((await A.call("term.list", {})).result.terminals.length === 1, "closed ones are gone at once");
}
{
  // (a page that stops saying what it has taken gets a window's worth and no more, and slows nobody)
  const P = await again(D1);
  await P.call("term.open", { id: "main", ...S });
  const sP = screen(P, "main"); sP.ack = false;
  // (numbered lines, so what comes can be held against what was written, byte by byte)
  const base = sA.take().at, N = 900_000, lines = Buffer.from(Array.from({ length: N }, (_, i) => `${i + 1}\r\n`).join(""));
  const right = (s) => s.parts.every((d, i) => { const from = s.ats[i] - base; return from + d.length <= 0 || from < 0 || from >= lines.length || d.subarray(0, lines.length - from).equals(lines.subarray(from, from + d.length)); });
  await type(A, "main", `seq ${N}; echo fl''ood-over\n`);
  ok(await until(() => sA.text().includes("flood-over"), 20_000) && right(sA), `${(lines.length / 1e6).toFixed(1)} million bytes at once: a page gets their end, and each piece is what stands at the byte it names`, { skipped: sA.skipped });
  ok(sA.at - (sA.ats.findLast((x, i) => i === 0 || x > sA.ats[i - 1] + sA.parts[i - 1].length) ?? 0) >= KEEP - (64 << 10), "…and the last of it whole, as much as is kept");
  await sleep(100);
  const got = sP.bytes().length;
  ok(got === WINDOW, "a page that takes nothing is sent its window and no more", got);
  sP.ack = true;
  await P.call("term.ack", { id: "main", at: sP.at });
  ok(await until(() => sP.text().includes("flood-over")) && sP.skipped > 0 && right(sP) && sP.bytes().length - got <= KEEP, "once it does, it goes on from what's still kept, and can tell what it missed", { skipped: sP.skipped });
  P.close();
}

// ================= how they end
{
  const G = await again(D1);
  await G.call("term.open", { id: "bye", ...S, cwd: home });
  const s = screen(G, "bye");
  await type(G, "bye", "head -c 700000 /dev/zero | tr '\\0' z; echo la''st; exit 7\n");
  ok(await until(() => { s.take(); return exits(G, "bye").length; }) && exits(G, "bye")[0].code === 7 && s.text().trimEnd().endsWith("last"), "exit: its code, after the last of its output", exits(G, "bye"));
  ok(G.notes.findLastIndex((n) => n.method === "term.data" && n.params.id === "bye") < G.notes.findIndex((n) => n.method === "term.exit" && n.params.id === "bye"), "…and no output after it");
  // (ended while its page had taken nothing: no more than the window at once, then the rest as it takes it, then the end)
  await G.call("term.open", { id: "tail", ...S, cwd: home });
  const st = screen(G, "tail"); st.ack = false;
  await type(G, "tail", "head -c 900000 /dev/zero | tr '\\0' z; echo la''st; exit 4\n");
  await until(() => st.take().at >= WINDOW);
  await sleep(500);
  ok(st.bytes().length === WINDOW && !exits(G, "tail").length, "a page that hasn't taken the output isn't flooded with it at the end", st.bytes().length);
  st.ack = true;
  await G.call("term.ack", { id: "tail", at: st.at });
  ok(await until(() => { st.take(); return exits(G, "tail")[0]?.code === 4; }) && !st.skipped && st.text().trimEnd().endsWith("last"), "…it gets the rest as it takes it, then the end", exits(G, "tail"));
  // (one that ended while its page was away: told when it comes back)
  await G.call("term.open", { id: "away", ...S, cwd: home });
  await type(G, "away", "sleep 0.3; echo res''ult; exit 3\n");
  G.close();
  await sleep(900);
  const G2 = await again(D1);
  const r = await G2.call("term.attach", { id: "away", have: 0 });
  const s2 = screen(G2, "away");
  ok(r.result && await until(() => exits(G2, "away")[0]?.code === 3) && s2.text().includes("result"), "one that ended with no page connected: its output and its code, when the page is back", exits(G2, "away"));
  ok(why(await G2.call("term.attach", { id: "away", have: 0 })) === "gone", "…once");
  // (two pages show it: it has the size of the one in use, which each is told; and an End meant for another run of it ends nothing)
  {
    const P1 = await again(D1), P2 = await again(D1), pages = (c) => c.notes.filter((n) => n.method === "term.pages" && n.params.id === "two").map((n) => `${n.params.yours} ${n.params.attached}`).join(), size = () => { const t = H.terms.terms.get(`${keyOf(D1)}/two`); return `${t.size.cols}x${t.size.rows}`; };
    const o = await P1.call("term.open", { id: "two", ...S, cwd: home });
    await P1.call("term.resize", { id: "two", cols: 90, rows: 25 });
    const own = size();
    await P2.call("term.attach", { id: "two", have: 0 });
    await P2.call("term.resize", { id: "two", cols: 40, rows: 10 });
    ok(own === "90x25" && size() === "90x25" && await until(() => pages(P1) === "true 1,true 2" && pages(P2) === "false 2"), "a second page's size waits while the first is the one in use, and both are told so", { own, now: size(), p1: pages(P1), p2: pages(P2) });
    await P2.call("term.resize", { id: "two", cols: 41, rows: 11, use: true });
    const s1 = screen(P1, "two");
    await type(P2, "two", "stty size\n");
    ok(size() === "41x11" && await until(() => /\b11 41\r/.test(s1.text())) && pages(P1) === "true 1,true 2,false 2" && pages(P2) === "false 2,true 2", "…once it's used it has its size, and answers", { t: s1.text(), now: size(), p1: pages(P1), p2: pages(P2) });
    P2.close();
    ok(await until(() => size() === "90x25" && pages(P1).endsWith("true 1")), "…and when it goes, the other is in use again, at its size", { now: size(), p1: pages(P1) });
    const no = await P1.call("term.end", { id: "two", run: "another" });
    ok(no.result?.ended === false && (await type(P1, "two", "\n")).result && (await P1.call("term.end", { id: "two", run: o.result.run })).result?.ended === true, "End names the run it means: another one goes on", no);
    ok((await P1.call("term.resize", { id: "main", ...S, use: 1 })).error?.code === ERR.BAD_PARAMS, "use is true or false");
    P1.close();
  }
  // (a program that ignores the hang-up is killed)
  H.terms.o.graceMs = 300;
  await G2.call("term.open", { id: "deaf", ...S, cwd: home });
  const s3 = screen(G2, "deaf");
  await type(G2, "deaf", "stty -echo; trap '' HUP; echo pid=$$.; exec sleep 300\n");
  await until(() => /pid=\d+\./.test(s3.text()));
  const deaf = Number(/pid=(\d+)\./.exec(s3.text())?.[1]);
  await G2.call("term.end", { id: "deaf" });
  ok(deaf > 1 && await until(() => !alive(deaf)), "a shell that ignores the hang-up is killed", deaf);
  // (…and so is a program in front in it, in a group of its own, that ignores it; one put in the background to go on does)
  await G2.call("term.open", { id: "front", ...S, cwd: home });
  const sf = screen(G2, "front");
  await type(G2, "front", "stty -echo\nnohup sleep 300 > /dev/null 2>&1 & echo bg=$!.\nsh -c 'trap \"\" HUP; echo fg=$$.; exec sleep 300'\n");
  await until(() => /fg=\d+\./.test(sf.text()));
  const [bg, fg] = ["bg", "fg"].map((x) => Number(new RegExp(`${x}=(\\d+)\\.`).exec(sf.text())?.[1]));
  await G2.call("term.end", { id: "front" });
  ok(fg > 1 && bg > 1 && await until(() => !alive(fg), 3000) && alive(bg), "a program in front that ignores the hang-up is killed; one left to go on in the background goes on", { fg, bg });
  try { process.kill(bg); } catch {}
  // (as many that ended as may be open, their output not taken: it's kept for their page, and a new one is refused)
  const over = (id) => H.terms.terms.get(`${keyOf(D1)}/${id}`)?.over;
  const flood = async (c, id) => { await c.call("term.open", { id, ...S, cwd: home }); await type(c, id, "head -c 500000 /dev/zero | tr '\\0' z; echo COMP''LETE; exit\n"); return until(() => over(id)); };
  const es = Array.from({ length: OWN_MAX }, (_, i) => `e${i}`), kept = () => es.filter(over).join();
  for (const id of es) await flood(G2, id);
  const fifth = await G2.call("term.open", { id: "e9", ...S, cwd: home });
  ok(why(fifth) === "limit" && /one that ended counts/.test(fifth.error.message) && kept() === es.join(), "terminals that ended, their output not taken, count: a new one is refused, and none is thrown away for it", { fifth, kept: kept() });
  ok((await G2.call("term.open", { id: "e1", ...S, cwd: home })).result?.joined === false && !over("e1") && over("e0") && over("e2") && over("e3"), "…one opened again under the same name takes its own place, no other's", kept());
  ok(/isn't kept any more/.test(exits(G2, "e1")[0]?.why ?? ""), "…and the page is told that the old one's output wasn't all of it", exits(G2, "e1"));
  const se = screen(G2, "e0");
  se.take();
  ok(await until(() => { se.take(); return exits(G2, "e0").length; }) && !se.skipped && se.bytes().length > 500_000 && se.text().trimEnd().endsWith("COMPLETE") && exits(G2, "e0")[0].why === undefined, "…its page then gets all of it, and the end", { n: se.bytes().length, x: exits(G2, "e0") });
  await G2.call("term.end", { id: "e1" });
  for (const id of ["e2", "e3"]) await G2.call("term.close", { id });
  // (kept so long from its end, whatever pages come and go; then a page that still hasn't taken it is told)
  H.terms.o.detachedMs = 1500;
  const G3 = await again(D1);
  await flood(G3, "old");
  const t0 = performance.now();
  await sleep(900);
  G3.close();
  await sleep(200);
  await G2.call("term.attach", { id: "old", have: 0 });
  ok(over("old") && await until(() => exits(G2, "old").length, 3000) && performance.now() - t0 < 2100 && /isn't kept any more/.test(exits(G2, "old")[0].why), "one that ended isn't kept longer because pages come and go; its page is told", { ms: performance.now() - t0, x: exits(G2, "old") });
  // (with no page: kept for its device, then ended)
  H.terms.o.detachedMs = 400;
  await G2.call("term.open", { id: "left", ...S, cwd: home });
  const s4 = screen(G2, "left");
  await type(G2, "left", "stty -echo; echo pid=$$.\n");
  await until(() => /pid=\d+\./.test(s4.text()));
  const left = Number(/pid=(\d+)\./.exec(s4.text())?.[1]);
  // (and the shell with no page at all, for longer than that)
  await A.call("term.close", { id: "main" });
  await G2.call("term.open", { id: "main", ...S });
  G2.close();
  await sleep(150);
  ok(alive(left), "a browser's own shell stays while its connection is away");
  ok(await until(() => !alive(left)), "…and ends when nobody came back");
  await sleep(500);
  const back = await A.call("term.open", { id: "main", ...S });
  ok(back.result?.run === o1.result.run && alive(shellPid), "…the same shell when a page comes back, however long after", back);
  H.terms.o.detachedMs = undefined;
}

// ================= sign-ins (the host's part is a stand-in: what it gives is what runs)
{
  const calls = [], ended = [];
  H.terms.o.signIn = async (agent, id) => { calls.push([agent, id]); await sleep(20); return id === "work" ? { argv: ["/bin/sh", "-c", "echo dir=$CLAUDE_CONFIG_DIR token=[$SB_RELAY_TOKEN]; read code; echo got-$code"], env: { CLAUDE_CONFIG_DIR: "/tmp/acct-work" } } : null; };
  H.terms.o.signInEnded = (agent, id) => ended.push([agent, id]);
  ok(why(await A.call("term.open", { id: "si", ...S, signIn: { agent: "claude", id: "nope" } })) === "refused", "a sign-in the host doesn't know: refused");
  const n = logs.length;
  const r = await A.call("term.open", { id: "si", ...S, signIn: { agent: "claude", id: "work" } });
  const s = screen(A, "si");
  ok(r.result?.joined === false && await until(() => s.text().includes("dir=/tmp/acct-work token=[]")), "a sign-in runs exactly what the host gave, with its variable and no host secret", s.text());
  await type(A, "si", "pasted-code-123\n");
  ok(await until(() => exits(A, "si").length) && s.text().includes("got-pasted-code-123") && ended.length === 1 && ended[0].join() === "claude,work", "when it ends the host reads that sign-in's status again, once", ended);
  const said = logs.slice(n).join("\n");
  ok(/sign-in opened/.test(said) && /ended/.test(said) && !/work|pasted|acct|echo/.test(said), "the log says one opened and ended: not which, nor what it showed or was typed", said);
  // (closed, or its page gone, while the host still looks it up: nothing starts)
  let ran = 0;
  H.terms.o.signIn = async () => { await sleep(150); ran++; return { argv: ["/bin/sh", "-c", "echo sta''rted; sleep 30"] }; };
  const p1 = A.call("term.open", { id: "shut", ...S, signIn: { agent: "claude", id: "x" } });
  await sleep(20);
  await A.call("term.close", { id: "shut" });
  const Q = await again(D1);
  void Q.call("term.open", { id: "left2", ...S, signIn: { agent: "claude", id: "x" } });
  await sleep(20);
  Q.close();
  const shut = await p1;
  await until(() => ran === 2);
  await sleep(100);
  ok(why(shut) === "gone" && ![...H.terms.terms.values()].some((t) => ["shut", "left2"].includes(t.id)), "a sign-in closed, or its page gone, before it started: it never does", shut);
  // (two pages of one browser ask for the same one: closed in one of them, the other still gets it)
  const Q2 = await again(D1), pa = A.call("term.open", { id: "two", ...S, signIn: { agent: "claude", id: "x" } }), pb = Q2.call("term.open", { id: "two", ...S, signIn: { agent: "claude", id: "x" } });
  await sleep(50);
  await A.call("term.close", { id: "two" });
  const [ra, rb] = await Promise.all([pa, pb]);
  ok(why(ra) === "gone" && rb.result?.id === "two" && await until(() => screen(Q2, "two").text().includes("started")), "a sign-in two pages asked for, closed in one: the other gets it", { ra, rb });
  await Q2.call("term.end", { id: "two" });
  // (ended, not only closed: none of its pages gets it)
  const pc = A.call("term.open", { id: "three", ...S, signIn: { agent: "claude", id: "x" } }), pd = Q2.call("term.open", { id: "three", ...S, signIn: { agent: "claude", id: "x" } });
  await sleep(50);
  const E = await again(D2), elsewhere = await E.call("term.end", { id: "three" }), other = await A.call("term.end", { id: "three", run: "another" }), e3 = await A.call("term.end", { id: "three" }), [rc, rd] = await Promise.all([pc, pd]);
  ok(elsewhere.result?.ended === false && other.result?.ended === false && e3.result?.ended === true && why(rc) === "gone" && why(rd) === "gone" && ![...H.terms.terms.values()].some((t) => t.id === "three"), "a sign-in ended while it's being opened, by its own browser: it starts for none of its pages", { elsewhere, other, e3, rc, rd });
  Q2.close(); E.close();
  // (its browser removed while the host still looks it up: nothing starts)
  H.terms.o.signIn = async () => { await sleep(200); return { argv: ["/bin/sh", "-c", `touch ${join(home, "started")}; sleep 30`] }; };
  const D3 = newDevice(), R = await pair(D3);
  await R.call("term.open", { id: "rem", ...S, cwd: home });
  const sr = screen(R, "rem");
  await type(R, "rem", "stty -echo; echo pid=$$.\n");
  await until(() => /pid=\d+\./.test(sr.text()));
  const pid = Number(/pid=(\d+)\./.exec(sr.text())?.[1]);
  await R.call("term.open", { id: "main", ...S });
  void R.call("term.open", { id: "late", ...S, signIn: { agent: "claude", id: "x" } });
  await sleep(50);
  await A.call("device.remove", { key: keyOf(D3) });
  ok((await R.closed).code === 4403 && pid > 1 && await until(() => !alive(pid), 2000), "a removed browser: its connection and its own shell end at once");
  // (…and one that signs out)
  const L = await pair(newDevice());
  await L.call("term.open", { id: "left", ...S, cwd: home });
  const sl = screen(L, "left");
  await type(L, "left", "stty -echo; echo pid=$$.\n");
  await until(() => /pid=\d+\./.test(sl.text()));
  const pid2 = Number(/pid=(\d+)\./.exec(sl.text())?.[1]);
  void L.call("device.leave", {});
  ok((await L.closed).code === 4403 && pid2 > 1 && await until(() => !alive(pid2), 2000), "a browser that signs out: its own shell ends at once too");
  await sleep(300);
  ok(!existsSync(join(home, "started")) && alive(shellPid) && !H.terms.list({ key: "" }).some((t) => t.device === fingerprint(keyOf(D3)) && t.kind !== "shell"), "…a sign-in it had asked for never starts, and the shell goes on");
}

// ================= the host's own limit, and its stop
{
  const devs = [];
  let n = 0, refusal = null;
  while (n < ALL_MAX + 1 && !refusal) {
    if (n % OWN_MAX === 0) devs.push(await pair(newDevice()));
    const r = await devs.at(-1).call("term.open", { id: `z${n}`, ...S, cwd: home });
    if (r.error) refusal = r; else n++;
  }
  ok(n === ALL_MAX - 1 && why(refusal) === "limit", `at most ${ALL_MAX} on the host, one place always the shell's`, { n, refusal });
  // (the host exits right after stop(): so what ignores the hang-up must be gone when it returns)
  await A.call("term.open", { id: "main", ...S });
  const sz = screen(A, "main");
  await type(A, "main", "sh -c 'trap \"\" HUP; echo last=$$.; exec sleep 300'\n");
  await until(() => /last=\d+\./.test(sz.text()));
  const last = Number(/last=(\d+)\./.exec(sz.text())?.[1]), stop = H.terms.stop.bind(H.terms), t0 = performance.now();
  // (timed by itself: the rest of the host's stop writes files, which takes as long as the disk does)
  let ms = null;
  H.terms.stop = () => { const at = performance.now(); stop(); ms ??= performance.now() - at; };
  H.stop();
  const all = performance.now() - t0, state = /\) (\S)/.exec((() => { try { return readFileSync(`/proc/${last}/stat`, "utf8"); } catch { return ""; } })())?.[1];
  ok(last > 1 && !["S", "R", "D"].includes(state), "stop() returns with a program that ignored the hang-up already killed", { last, state, ms, all });
  ok(ms !== null && ms < 1200, "…and the terminals don't hold the host's stop up", { ms, all });
  ok(await until(() => !alive(shellPid)), "the host stops: the shell with it");
  ok(await until(() => /host is stopping/.test(exits(A, "main").at(-1)?.why ?? "")), "…and its page is told why", exits(A, "main"));
  ok(!logs.some((l) => /from-b|flood-over|proj/.test(l)), "nothing typed or shown is ever in the log");
}

// ================= a second host: its shell ends with no page there, and it stops right after a shell was ended
{
  const H2 = startHost({ dir: join(home, "h2"), name: "Box 2", work: join(home, "work"), home, port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, release: { version: "1.2.3", keys: [], service: false, exit: () => {} }, log: () => {} });
  const at2 = { url: `ws://127.0.0.1:${H2.transport.loopbackPort}/sagebrush`, hostId: H2.transport.keys.id, hostKey: H2.transport.keys.noise.raw }, D = newDevice();
  const C1 = (await pairedClient({ ...at2, device: D }, { kind: "browser", code: H2.pairingLink().code })).client;
  const count = async (c) => { const r = (await c.call("host.status", {})).result; return r && ("terminals" in r ? r.terminals : "none"); }, n0 = await count(C1);
  const o = await C1.call("term.open", { id: "main", ...S });
  await C1.call("term.open", { id: "f", ...S, cwd: home });
  const n2 = await count(C1);
  await C1.call("term.end", { id: "f" });
  ok(n0 === "none" && n2 === 2 && (await count(C1)) === 1, "the host's status says how many run, and nothing when none does", { n0, n2 });
  await type(C1, "main", "head -c 500000 /dev/zero | tr '\\0' z; echo by''e; exit 5\n");
  await until(() => H2.terms.terms.get("main")?.over);
  await sleep(100);
  const c1 = screen(C1, "main"); c1.ack = false;
  const had = c1.take().at;
  C1.close();
  await sleep(300);
  const C2 = (await pairedClient({ ...at2, device: D }, { kind: "browser" })).client;
  const r = await C2.call("term.attach", { id: "main", have: had, run: o.result.run }), s = screen(C2, "main", had);
  ok(r.result && await until(() => exits(C2, "main")[0]?.code === 5) && had > 0 && !s.skipped && !s.odd && s.text().trimEnd().endsWith("bye"), "the shell ended, and its page's connection was cut before it had all: the rest and the code when the page is back", { had, r, x: exits(C2, "main") });
  const again2 = await C2.call("term.open", { id: "main", ...S });
  await type(C2, "main", `stty -echo; echo pid=$$.; exec nohup sh -c 'echo > ${join(home, "going")}; sleep 5; echo done > ${join(home, "completed")}'\n`);
  await until(() => existsSync(join(home, "going")));
  const pid = Number(/pid=(\d+)\./.exec(s.text())?.[1]);
  await C2.call("term.end", { id: "main" });
  const left = alive(pid);
  H2.stop();
  await until(() => !alive(pid), 2000);
  ok(again2.result?.joined === false && left && !existsSync(join(home, "completed")) && !alive(pid), "a shell ended, and the host stopped right after: what ignored the hang-up is killed by then", { left, pid, done: existsSync(join(home, "completed")) });
}
for (const p of proxies) p.stop(true);
await done();
