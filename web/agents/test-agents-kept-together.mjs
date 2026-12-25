// ci: web-runner-sync.1 order=57 runner=bun
// What several tabs keep in one record of the storage they share (page/kept-together.ts itself, a copy for each tab), with
// a clock and events of the test's own: a write lost to another tab's is made again, whatever was written since; what a
// sign-out took out never is.
//   bun web/agents/test-agents-kept-together.mjs
const out = await Bun.build({
  entrypoints: [new URL("page/kept-together.ts", import.meta.url).pathname], format: "cjs", target: "browser",
  plugins: [{ name: "stubs", setup(b) {
    b.onResolve({ filter: /left$|sign-out$/ }, (a) => ({ path: a.path, namespace: "stub" }));
    b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: 'export const over = false, HOSTS_FORGOTTEN = "forgotten";', loader: "js" }));
  } }],
});
if (!out.success) { console.log("FAIL the module builds", out.logs.join("\n")); process.exit(1); }
const make = new Function("window", "localStorage", "Date", `const module = { exports: {} }, exports = module.exports;\n${await out.outputs[0].text()}\nreturn module.exports;`);
let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail) : "")); if (!c) failures++; };

function browser(n, start) {
  const store = new Map(start ? [["k", start]] : []), tabs = [];
  let clock = 1e6;
  const put = (from, k, v) => { const oldValue = store.get(k) ?? null; if (oldValue === v) return; if (v === null) store.delete(k); else store.set(k, v); for (const t of tabs) if (t !== from) t.inbox.push({ key: k, oldValue, newValue: v }); };
  for (let i = 0; i < n; i++) {
    const t = { inbox: [], on: {}, timers: [], stale: undefined };
    const win = { addEventListener: (k, f) => (t.on[k] ??= []).push(f), setTimeout: (f) => t.timers.push(f) };
    const local = { getItem: (k) => (t.stale !== undefined ? t.stale : store.get(k) ?? null), setItem: (k, v) => { t.stale = undefined; put(t, k, String(v)); }, removeItem: (k) => { t.stale = undefined; put(t, k, null); } };
    t.m = make(win, local, { now: () => clock }); t.m.follow(["k"], () => {});
    t.hear = () => { for (const e of t.inbox.splice(0)) for (const f of t.on.storage) f(e); };
    // (as page/drafts.ts changes a record: what was lost first, then this tab's change on what is stored, said with it)
    t.write = (f, mend = true) => { if (mend) t.m.mend("k"); const text = local.getItem("k"); t.m.writeKept("k", JSON.stringify(f(JSON.parse(text ?? "[]"))), text); };
    t.signOut = () => { put(t, "k", null); for (const f of t.on.forgotten ?? []) f(); };
    tabs.push(t);
  }
  const rest = () => { for (let i = 0; tabs.some((t) => t.inbox.length || t.timers.length); i++) { if (i > 50) throw new Error("never quiet"); for (const t of tabs) { t.hear(); for (const f of t.timers.splice(0)) f(); } } };
  return { tabs, rest, later: (ms) => { clock += ms; }, raw: () => store.get("k") ?? null, now: () => JSON.parse(store.get("k") ?? "[]") };
}
const item = (x) => (l) => [...l, x], without = (x) => (l) => l.filter((y) => y !== x);
{
  const B = browser(2), [a, b] = B.tabs;
  b.stale = null; a.write(item("one")); b.write(item("two")); B.rest();
  ok(B.now().sort().join() === "one,two", "two tabs that write at once: both changes are kept", B.now());
}
{
  const B = browser(2), [a, b] = B.tabs;
  b.stale = null; a.write(item("one")); b.write(item("two")); a.write(item("three"), false); B.rest();
  ok(B.now().sort().join() === "one,three,two", "…also with one more write on top, before either was told", B.now());
}
{
  const B = browser(2), [a, b] = B.tabs;
  a.write(item("one")); B.rest(); b.stale = B.raw(); a.write(without("one")); b.write(item("two")); B.rest();
  ok(B.now().join() === "two", "…and what one took out stays out", B.now());
}
{
  const B = browser(3), [a, b] = B.tabs;
  a.write(item("first")); B.rest(); B.later(7000);
  a.write(without("first")); B.rest(); B.later(1000);
  b.write(item("for a host")); B.rest(); B.later(1000);
  const there = B.now().join();
  a.signOut();
  a.m.mend("k"); B.rest();
  ok(there === "for a host" && B.raw() === null, "signed out in the tab that had emptied the list just before: what another tab wrote since stays gone", { there, now: B.raw() });
  a.write(item("after")); B.rest();
  ok(B.now().join() === "after", "…also once something is written again", B.now());
}
{
  const B = browser(2, '["mine"]'), [a, b] = B.tabs;
  b.write(item("for a host")); a.write(item("more")); B.rest(); b.signOut(); B.rest(); a.write(item("after")); b.write(item("too")); B.rest();
  ok(B.now().sort().join() === "after,too", "signed out in another tab: the same", B.now());
}
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
