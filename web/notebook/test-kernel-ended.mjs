// ci: web-browser/board-unit.1 order=27 runner=bun
// A notebook of `sagebrush notebook` whose Python ended without the person's asking (its process died, or the page was
// away too long): the page says so and keeps saying it, what was running or asked is settled, nothing begins again by
// itself, and Restart gives a fresh interpreter. The page's own RemoteWorker (index.html) and WorkerKernel, against a
// stand-in for the server's events stream and its answers.
//   bun web/notebook/test-kernel-ended.mjs
import { readFileSync } from "node:fs";
import { WorkerKernel } from "./worker-kernel.js";

let fails = 0;
const ok = (cond, what, got) => { console.log((cond ? "ok   " : "FAIL ") + what + (cond || got === undefined ? "" : "  " + JSON.stringify(got))); if (!cond) fails++; };
const settle = () => new Promise((r) => setTimeout(r, 20));
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const from = html.indexOf("class RemoteWorker {"), to = html.indexOf("\n}\n", from);
if (from < 0 || to < 0) throw new Error("RemoteWorker not found in index.html");

const WHY = "Python ended (exit SIGSEGV): its variables are gone.", SAID = WHY + " Restart the interpreter to go on.";
function page() {
  const streams = [], posts = [];
  let ids = 0, gone = false;
  class EventSource {
    static CLOSED = 2;
    readyState = 1;
    constructor(url) { this.url = url; streams.push(this); }
    addEventListener(_, f) { queueMicrotask(f); }
    close() { this.readyState = 2; }
    say(m) { if (this.readyState !== 2) this.onmessage?.({ data: JSON.stringify(m) }); }
  }
  const fetch = async (url, o) => { posts.push([url, o.body && JSON.parse(o.body)]); return gone && !url.endsWith("/stop") ? new Response(WHY, { status: 410 }) : new Response("ok"); };
  const RemoteWorker = new Function("EventSource", "fetch", "newId", `${html.slice(from, to + 2)}\nreturn RemoteWorker;`)(EventSource, fetch, () => `s${++ids}`);
  const k = new WorkerKernel({ createWorker: () => new RemoteWorker() }), status = [], restarts = [];
  k.on("status", (t) => status.push(t));
  k.on("restart", () => restarts.push(1));
  k.start();
  streams[0].say({ ready: true, version: "1", interrupt: null });
  return { k, streams, posts, status, restarts, end: () => { gone = true; }, back: () => { gone = false; } };
}
const run = (k, code) => { const r = { out: "", over: null }; k.execute(code, { mode: "python" }, { start() {}, out(t) { r.out += t; }, display() {}, interact() {}, clear() {}, done() { r.over = "done"; }, stopped(m) { r.over = "stopped"; r.out += m; } }); return r; };

for (const [name, begin] of [
  ["idle", () => null],
  ["a completion asked for", (p) => p.k.ask({ complete: "x." }, "python", { matches: "none" })],
  ["a cell running", (p) => run(p.k, "while True: pass")],
]) {
  const p = page(), waits = begin(p);
  await settle();
  p.end();
  p.streams[0].say({ ended: WHY });
  await settle();
  ok(p.status.at(-1) === "error: " + SAID, `${name}: the status says that Python ended, and how to go on`, p.status);
  ok(p.streams.length === 1 && p.streams[0].readyState === 2 && !p.restarts.length, "...nothing begins again by itself, and its stream is closed", [p.streams.length, p.restarts.length]);
  ok(!p.k.ready && p.k.over === SAID && p.k.pending.size === 0, "...the interpreter isn't ready, and nothing waits on it");
  if (name.startsWith("a completion")) ok((await waits)?.matches === "none", "...the completion is answered with none");
  if (name.startsWith("a cell")) ok(waits.over === "stopped" && waits.out.includes(SAID), "...the cell says it", waits);
  // (what the page asks after it)
  const n = p.posts.length, later = run(p.k, "print(x)");
  ok(later.over === "stopped" && later.out.includes(SAID), "...a cell run now says it too, and isn't run", later);
  ok((await p.k.ask({ complete: "y." }, "python", "none")) === "none" && (await p.k.warm("sage")) === null, "...a completion or a language's loading asks nothing");
  p.k.interrupt();
  await settle();
  ok(p.posts.length === n && p.streams.length === 1, "...nor does Stop, and nothing was sent", p.posts.slice(n));
  p.back();
  p.k.restart();
  p.streams[1].say({ ready: true, version: "1", interrupt: null });
  const fresh = run(p.k, "print(1)");
  await settle();
  const sent = p.posts.at(-1);
  ok(p.streams.length === 2 && p.streams[1].url !== p.streams[0].url && p.k.ready && p.k.over === null && sent[1]?.code === "print(1)", "Restart: a session of its own, and cells run", sent);
  p.streams[1].say({ id: sent[1]?.id, start: true });
  p.streams[1].say({ id: sent[1]?.id, done: true, ms: 1 });
  ok(fresh.over === "done", "...to their end");
}
{
  // (a cell sent before the page has heard: the server's refusal says it)
  const p = page();
  await settle();
  p.end();
  const r = run(p.k, "print(x)");
  await settle();
  ok(r.over === "stopped" && r.out.includes(SAID) && p.status.at(-1) === "error: " + SAID && p.streams.length === 1, "a cell sent to a session that has ended: the same", [r, p.status]);
}
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
