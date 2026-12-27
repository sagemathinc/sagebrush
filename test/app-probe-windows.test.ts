// The desktop app's self-test, two windows (web/workspace/persist-probe.ts, "windows"): when the second window is never
// heard from, the log says what it did, and the first says whether its file was on disk.
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { persistProbe, wordOnDisk } from "../web/workspace/persist-probe";

const names = ["window", "location", "localStorage", "sessionStorage", "indexedDB"] as const, real = names.map((n) => [n, Object.getOwnPropertyDescriptor(globalThis, n)] as const);
afterEach(() => { for (const [n, d] of real) { if (d) Object.defineProperty(globalThis, n, d); else delete (globalThis as any)[n]; } });

// (the probe as the second window, doc-1, runs it; `create`: what writing its file does)
async function second(create: () => Promise<void>) {
  const none = { getItem: () => null }, values = {
    window: { __TAURI_INTERNALS__: { metadata: { currentWebview: { label: "doc-1" } } } }, location: { origin: "http://127.0.0.1:5" }, localStorage: none, sessionStorage: none,
    indexedDB: { open: () => { const r: any = {}; setTimeout(() => r.onerror(), 0); return r; } },
  };
  for (const n of names) Object.defineProperty(globalThis, n, { value: values[n], configurable: true, writable: true });
  const calls: [string, any][] = [];
  await persistProbe("windows:t", {
    ws: async () => ({ stat: async () => null, create }), mirror: () => ({ drain: async () => true, pending: 0 }),
    invoke: async (c, a) => { calls.push([c, a]); return c === "window_claim" ? "main" : null; },
  });
  return { said: calls.filter(([c]) => c === "app_log").map(([, a]) => a.message), reported: calls.some(([c]) => c === "selftest_report") };
}

test("the second window's steps are in the log, and the report is left to the first", async () => {
  const r = await second(async () => {});
  assert.deepEqual(r.said, ["looks at what it sees", "writes what it saw", "has written it to disk"].map((x) => `self-test: the second window (doc-1) ${x}`));
  assert.equal(r.reported, false);
});

test("what stopped the second window is in the log, never dropped", async () => {
  const r = await second(async () => { throw new Error("no room"); });
  assert.equal(r.said.at(-1), "self-test: the second window failed: windows at http://127.0.0.1:5: no room");
  assert.equal(r.said.some((x) => /has written/.test(x)), false);
  assert.equal(r.reported, false);
});

test("a second window not heard from: its file on disk, not there, or not known", async () => {
  const asked: any[] = [];
  assert.equal(await wordOnDisk(async (c, a) => { asked.push([c, a]); return { size: 1 }; }, "/a.txt"), "its file is on disk, but never reached this window");
  assert.deepEqual(asked, [["disk_stat", { path: "/a.txt" }]]);
  assert.equal(await wordOnDisk(async () => null, "/a.txt"), "its file isn't on disk");
  assert.equal(await wordOnDisk(async () => { throw "refused"; }, "/a.txt"), "whether its file is on disk isn't known (refused)");
});
