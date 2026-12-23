// The desktop app's self-test: the output frame it makes (web/workspace/persist-probe.ts probeFrame).  A frame that
// never starts tested nothing, so it is made again; one that started and never answers is the failure the check looks
// for, so it is never given another try.
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { probeFrame } from "../web/workspace/persist-probe";

const real = { document: globalThis.document, location: globalThis.location, add: globalThis.addEventListener, remove: globalThis.removeEventListener };
afterEach(() => { Object.assign(globalThis, { document: real.document, location: real.location, addEventListener: real.add, removeEventListener: real.remove }); });

// (a page whose n-th frame does what `acts[n]` says: "dead" never runs its script, "mute" starts and never answers,
// "ok" starts and answers, "old" answers without saying it started, "other" has another window answer for it)
function page(acts: string[]) {
  const listeners = new Set<(e: any) => void>(), frames: any[] = [];
  const say = (source: any, data: any) => { for (const l of [...listeners]) l({ source, data }); };
  Object.assign(globalThis, {
    location: { origin: "http://127.0.0.1:5" },
    addEventListener: (_: string, l: any) => listeners.add(l),
    removeEventListener: (_: string, l: any) => listeners.delete(l),
    document: {
      createElement: () => ({ contentWindow: {}, style: {}, attrs: {} as any, isConnected: false, setAttribute(k: string, v: string) { this.attrs[k] = v; }, addEventListener() {}, remove() { this.isConnected = false; } }),
      body: { append: (f: any) => {
        const act = acts[frames.length];
        frames.push(f);
        f.isConnected = true;
        setTimeout(() => {
          if (act === "mute" || act === "ok") say(f.contentWindow, { sbProbeStarted: true });
          if (act === "ok" || act === "old") say(f.contentWindow, { sbSignerProbe: "refused: no" });
          if (act === "other") say({}, { sbSignerProbe: "refused: forged" });
        }, 0);
      } },
    },
  });
  return { frames, listeners };
}
const run = async (acts: string[]) => {
  const p = page(acts), logged: string[] = [];
  const said = await probeFrame({ kind: "signer" }, "sbSignerProbe", { answer: 60, start: 60, tries: 3, log: (m) => logged.push(m) });
  return { ...p, said, logged };
};

test("a frame that answers: its answer, one frame, sandboxed as the page's are", async () => {
  const r = await run(["ok"]);
  assert.equal(r.said, "refused: no");
  assert.equal(r.frames.length, 1);
  assert.deepEqual(r.frames[0].attrs, { sandbox: "allow-scripts" });
  assert.deepEqual(r.logged, []);
});
test("a frame that never starts is said in the log and made again", async () => {
  const r = await run(["dead", "ok"]);
  assert.equal(r.said, "refused: no");
  assert.equal(r.frames.length, 2);
  assert.deepEqual(r.logged, ["self-test: output frame 1 of 3 never started (load event: no, still in the page: yes)"]);
});
test("a frame that started and never answers fails, with no other try", async () => {
  const r = await run(["mute", "ok"]);
  assert.equal(r.said, null);
  assert.equal(r.frames.length, 1);
});
test("no frame ever starts: no answer, after three", async () => {
  const r = await run(["dead", "dead", "dead", "ok"]);
  assert.equal(r.said, null);
  assert.equal(r.frames.length, 3);
  assert.equal(r.logged.length, 3);
});
test("an answer from another window counts for nothing; nothing is left behind", async () => {
  const r = await run(["other", "other", "other"]);
  assert.equal(r.said, null);
  assert.equal(r.listeners.size, 0);
  assert.equal(r.frames.every((f) => !f.isConnected), true);
});
test("an answer without the start message is an answer", async () => {
  assert.equal((await run(["old"])).said, "refused: no");
});
