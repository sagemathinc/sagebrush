// ci: web-runner-sync.1 order=57 runner=bun
// The page and Code each have a copy of the draft keeper. Run their writes in either order.
//   bun web/agents/test-agents-kept-files.mjs
import { check } from "../../host/test/kit.mjs";
const { ok, done } = check("kept-files");
const bundle = await Bun.build({
  entrypoints: [new URL("page/kept-files.ts", import.meta.url).pathname], format: "cjs", target: "browser",
  plugins: [{ name: "unsigned", setup(b) {
    b.onResolve({ filter: /\/(hosts|sign-out|signed-in)$/ }, (a) => ({ path: a.path, namespace: "unsigned" }));
    b.onLoad({ filter: /.*/, namespace: "unsigned" }, () => ({ contents: `
      export const hostRecords = () => [], filesBound = () => null, filesLocked = () => false, pageSeen = () => ({}), othersSinceKept = () => false;
      export const FILE_KEPT_PREFIX = "sb-host-file-kept:", UNSAVED_PREFIX = "sb-location-unsaved:", HOSTS_FORGOTTEN = "forgotten";
    ` }));
  } }],
});
const load = new Function("globalThis", "window", "document", "navigator", "localStorage", "sessionStorage",
  `const module = { exports: {} }, exports = module.exports;\n${await bundle.outputs[0].text()}\nreturn module.exports;`);

class Store {
  getItem(k) { return this[k] ?? null; }
  setItem(k, v) { this[k] = String(v); }
  removeItem(k) { delete this[k]; }
}
const path = ["browser", "/a.py"], file = "sb-location-unsaved:" + JSON.stringify(path);
const id = "d-before", key = "sb-host-file-kept:" + JSON.stringify([...path, id]), note = "sb-draft-settled:" + id;
const at = Date.now(), latest = { text: "latest", base: "first", at };
function page(local, session = new Store()) {
  const events = [];
  const win = { addEventListener(k, f) { if (k === "pagehide") events.push(f); }, setTimeout: () => 1 };
  win.parent = win;
  const locks = { query: async () => ({}), request: async (...args) => args.at(-1)({}) };
  return { script: () => load(win, win, win, { locks }, local, session), leave: () => events.forEach((f) => f()) };
}

// With room for only the shorter text in localStorage, the last edit is in the tab.
// The main page queues that text again during reclaim. Code saves it before the timer fires.
for (const full of [false, true]) {
  const local = new Store(), tab = new Store();
  local[key] = JSON.stringify({ ...latest, at: at - 1, text: "short", old: 1 });
  tab[file] = JSON.stringify({ ...latest, page: id });
  const p = page(local, tab), main = p.script(), code = p.script();
  await main.settling();
  if (full) {
    local.setItem = (k, v) => { if (k === key) throw Error("full"); Store.prototype.setItem.call(local, k, v); };
    main.flush();
  }
  if (code.takeTab(file)?.text !== latest.text) throw Error("Code didn't take the last edit");
  code.keepFile(file, null);
  delete local.setItem;
  main.flush();
  p.leave();
  const next = page(local).script();
  ok(local[note] === String(at) && !local[key] && !tab[file] && !await next.takeLeft(file, "text"),
    `a saved edit stays settled when the page ${full ? "retries after storage filled" : "flushes its delayed copy"}`, local);
}

// A browser that already has both the note and the stray write. A later edit is still recoverable.
async function restored(atOfCopy) {
  const local = new Store();
  local[note] = String(at);
  local[key] = JSON.stringify({ ...latest, at: atOfCopy });
  return page(local).script().takeLeft(file, "text");
}
ok(!await restored(at) && (await restored(at + 1))?.text === latest.text, "only a later edit of a settled draft can be put back");
done();
