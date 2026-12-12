// Real notebook, two wired stores and one fake project per execution. The
// model knows user input and the wire, never the store's private save queue.
import { setup, PATH, nbText, codeOf } from "./fixture.js";
import { CocalcProjectStore, Drafts, memoryKv, wireEntryWrites } from "./all.js";

const paths = { A: PATH, B: "hw/b.ipynb" };
const labels = { Copy: "Save as copy", Overwrite: "Overwrite", Reload: "Reload", Cancel: "Cancel" };
const docs = ["A", "B"];
const decoder = new TextDecoder();
const code = (bytes) => bytes ? codeOf(decoder.decode(bytes)) : null;

// Drive the actual debounce, spacing, retries and polls. A task boundary
// drains promise chains, including a save started by the previous save's
// completion. WebCrypto in fakeSession can span tasks, so await it too.
function clock() {
  const timers = new Map(), wire = new Set();
  let now = 1700000000000, id = 0;
  const original = [Date.now, window.setTimeout, window.clearTimeout];
  Date.now = () => now;
  window.setTimeout = (f, ms = 0, ...args) => {
    timers.set(++id, { at: now + ms, fire: () => f(...args) });
    return id;
  };
  window.clearTimeout = (i) => timers.delete(i);
  async function drain() {
    do {
      await Promise.allSettled([...wire]);
      await scheduler.yield();
    } while (wire.size);
  }
  async function tick(ms, inspect) {
    const end = now + ms;
    await drain();
    await inspect();
    for (;;) {
      let next;
      for (const [i, t] of timers) if (t.at <= end && (!next || t.at < next.at)) next = { i, ...t };
      if (!next) break;
      now = next.at;
      timers.delete(next.i);
      next.fire();
      await drain();
      await inspect();
    }
    if (now !== end) { now = end; await inspect(); }
  }
  return { tick, wire, restore() { [Date.now, window.setTimeout, window.clearTimeout] = original; } };
}

async function replay(actions, initial = "A") {
  const time = clock();
  let t, off, root, b;
  try {
    t = await setup();
    const { project, nb } = t;
    project.touch(paths.B, nbText("B0"));
    const kv = memoryKv();
    const drafts = (d) => new Drafts({ kv, project: project.session.projectId, tab: "test", path: paths[d] });
    t.store.drafts = drafts("A");
    await t.store.drafts.startSession();
    b = new CocalcProjectStore({ files: project.files, session: project.session, path: paths.B, drafts: drafts("B") });
    root = document.body.appendChild(document.createElement("div"));
    off = wireEntryWrites({ store: b, notebook: nb, root, doc: document });
    const stores = { A: t.store, B: b };
    const disk = (d) => code(project.disk.get(paths[d])?.bytes);
    const latest = {}, outside = {}, faults = {}, typedAt = {}, visits = { A: 0, B: 0 };
    const checked = { A: "read", B: "new" }, failures = new Map(), readText = { A: null, B: null };
    const count = { A: 0, B: 0 }, attached = {}, input = [];
    let wanted = "A", visible = "A", loading = false, edits = 0, changes = 0;
    const fail = (key, expected, actual) => {
      if (!failures.has(key)) failures.set(key, { expected, actual });
    };
    const checkFile = (path, bytes) => {
      const value = code(bytes);
      if (value == null || /can't open|nothing here is saved/i.test(value))
        fail(path === PATH ? "placeholder-original" : "placeholder-copy", "only notebook content", { path, value });
    };
    for (const d of docs) {
      const files = stores[d].files;
      const client = { ...files };
      for (const [method, op] of Object.entries({ versions: "version", read: "read", writeIfUnchanged: "write", create: "write" })) {
        client[method] = async (...args) => {
          const visit = visits[d], fault = faults[op];
          delete faults[op];
          const delay = () => new Promise((resolve) => setTimeout(resolve, fault));
          // Hold writes before CAS. Hold reads after taking the snapshot, so
          // that a second outside edit can overtake a reply.
          if (fault && op === "write") await delay();
          try {
            if (fault === 0) throw Object.assign(new Error("offline"), { code: "OFFLINE" });
            const p = files[method](...args);
            time.wire.add(p);
            let r;
            try { r = await p; } finally { time.wire.delete(p); }
            if (op === "write") checkFile(args[0], args[1]);
            if (fault && op !== "write") await delay();
            if (op === "read") {
              // (what a read of this visit returned: a Reload must show that version, or a newer one)
              if (visit === visits[d]) { checked[d] = "read"; readText[d] = code(r.bytes); }
              else if (checked[d] === "unchecked") checked[d] = "old-reply";
            }
            return r;
          } catch (e) {
            if (visit === visits[d] && op !== "write" && checked[d] !== "read") checked[d] = "failed";
            throw e;
          }
        };
      }
      stores[d].files = client;
    }
    const button = (d, label) => d === "A" ? t.button(label)
      : [...root.querySelectorAll(".sb-disk-changed button")].find((x) => x.textContent.startsWith(label));
    const enabled = (d, label) => {
      const x = button(d, label);
      return x && !x.disabled;
    };
    let request = 0, thrown;
    function attach(d) {
      const ticket = ++request;
      wanted = d;
      loading = true;
      visits[d]++;
      checked[d] = "unchecked";
      readText[d] = null;
      // A delayed attach must not serialize the next switch behind it.
      nb.attach(stores[d]).then(() => {
        // (only an attach that shows its document: one overtaken by a later attach may resolve without showing it)
        if (nb.store === stores[d]) visible = d;
        if (ticket === request) loading = false;
      }, (e) => { thrown = e; });
    }
    async function inspect() {
      if (thrown) throw thrown;
      await preserved(false, { A: disk("A"), B: disk("B") });
      // (every dialog, the one shown or not, and while a switch is under way: no Reload or Overwrite on a version not
      //  read on this visit)
      for (const d of docs) {
        if (!loading && d === visible) continue;
        const shownButtons = ["Reload", "Overwrite"].filter((label) => enabled(d, label));
        if (shownButtons.length && checked[d] !== "read")
          fail("unsafe-" + checked[d], "disabled until a fresh read", { doc: d, buttons: shownButtons, loading, disk: disk(d) });
      }
      if (loading) return;
      const value = t.editor();
      if (nb.store !== stores[wanted] || (wanted === "B" ? /^(x = 1|A)/ : /^B/).test(value))
        fail("editor", wanted, { visible, value });
      const buttons = ["Reload", "Overwrite"].filter((label) => enabled(visible, label));
      if (buttons.length && checked[visible] !== "read")
        fail("unsafe-" + checked[visible], "disabled until a fresh read", { buttons, editor: value, disk: disk(visible) });
    }
    if (initial === "B") { attach("B"); await time.tick(0, inspect); }
    for (const action of actions) {
      if (docs.includes(action)) {
        if (action !== wanted) attach(action);
      } else if (typeof action === "number" && Number.isSafeInteger(action) && action >= 0) {
        input.push(action);
        await time.tick(action, inspect);
        continue;
      } else if (/^type[AB]$/.test(action)) {
        const d = action.at(-1);
        if (visible !== d || nb.cells()[0]?.type !== "code") continue;
        input.push(action);
        attached[d] = nb.store === stores[d];
        typedAt[d] = Date.now();
        edits++;
        latest[d] = d + ++count[d];
        t.type(latest[d]);
      } else if (action === "outside" || action === "delete") {
        outside.A = true;
        if (action === "delete") project.disk.delete(PATH);
        else project.touch(PATH, nbText("A-ext" + ++changes));
      } else if (Object.hasOwn(labels, action)) {
        // (a choice the page offers can be clicked, a switch under way or not)
        if (!enabled(visible, labels[action])) continue;
        const before = t.editor();
        button(visible, labels[action]).click();
        if (action === "Reload" && t.editor() !== before) {
          delete latest[visible];
          if (checked[visible] !== "read" && t.editor() !== disk(visible))
            fail("stale-reload-" + checked[visible], disk(visible), t.editor());
          // (read on this visit: what Reload shows is that version, or the disk's now, never an older reply's)
          else if (readText[visible] != null && t.editor() !== readText[visible] && t.editor() !== disk(visible))
            fail("stale-reload-read", readText[visible], { editor: t.editor(), disk: disk(visible) });
        }
      } else {
        const m = /^(read|version|write)!(\d+)$/.exec(action);
        if (!m) throw new Error("unknown action " + action);
        input.push(action);
        faults[m[1]] = Number(m[2]);
      }
      await time.tick(0, inspect);
    }
    // Enough for every requested delay, every edit to take a full write
    // interval, and a poll and retry. Never flush the store by hand.
    const delays = actions.reduce((sum, x) => sum + Number(String(x).split("!")[1] || 0), 0);
    await time.tick(delays + 15000 + 5000 * edits, inspect);
    if (loading) throw new Error("attach still outstanding");
    const files = { A: disk("A"), B: disk("B") };
    await preserved(true, files);
    // Check the draft even between saves. An edit still being typed has
    // until debounce or detach. Report persistent and transient gaps apart.
    async function preserved(quiet, files) {
      for (const d of docs) {
        const edit = latest[d];
        if (!edit || files[d] === edit || (!quiet && d === visible && t.editor() === edit && Date.now() - typedAt[d] <= 500)) continue;
        if (quiet && !outside[d]) fail("quiet-" + d, edit, files[d]);
        const saved = stores[d].drafts;
        await saved.queue;
        const draft = (await kv.get(saved.key))?.doc.cells[0].code ?? null;
        const recovery = (await kv.get(saved.recoveryKey))?.doc.cells[0].code ?? null;
        const copies = [...project.disk].filter(([path]) => !Object.values(paths).includes(path)).map(([, f]) => code(f.bytes));
        if (![files[d], draft, recovery, ...copies].includes(edit))
          fail((quiet ? "lost-" : "gap-") + d + (attached[d] ? "" : "-loading"), edit, { disk: files[d], draft, recovery, copies, editor: t.editor() });
      }
    }
    for (const key of failures.keys()) if (key.startsWith("lost-")) failures.delete(key.replace("lost-", "gap-"));
    return { files, failures, input };
  } finally {
    off?.(); b?.close(); root?.remove(); t?.done();
    time.restore();
  }
}

// Mulberry32. Mix free walks with bursts biased around the debounce, write
// interval and poll. Delays are milliseconds, zero injects an error.
function generate(seed, steps) {
  const pick = (...xs) => {
    let z = seed += 0x6d2b79f5;
    z = Math.imul(z ^ (z >>> 15), z | 1);
    z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
    return xs[Math.floor((((z ^ (z >>> 14)) >>> 0) / 2 ** 32) * xs.length)];
  };
  const actions = [];
  let doc = "A";
  const add = (...xs) => { for (const x of xs) { actions.push(x); if (docs.includes(x)) doc = x; } };
  const choice = () => pick(...Object.keys(labels));
  const check = () => pick("read", "version");
  const wait = () => pick(1, 499, 500, 700, 1000, 5000, 10000);
  const family = pick("queue", "return", "race", "poll", "retry", "walk", "walk", "clean");
  if (family === "queue") {
    add("write!" + pick(1400, 2000, 3000), "typeA", 500, "typeA", pick(500, 700), "B", "A",
      "typeA", "B", pick(2000, 3000), "A", pick("outside", "delete", 500), 5000, choice());
  } else if (family === "return" || family === "poll") {
    add("outside", "typeA", pick(500, 700), "B");
    if (family === "poll") add(check() + "!" + pick(500, 2000), 9600);
    add(pick("outside", "outside", "delete", 1));
    if (family === "return") add(check() + "!" + pick(0, 0, 700));
    add("A", pick(0, 100, 2500), pick("Reload", choice()));
  } else if (family === "race") {
    add("B", check() + "!" + pick(100, 700, 2000), "A", pick("B", "typeB"), "typeB", wait());
  } else if (family === "retry") {
    add("write!" + pick(21000, 30000), "typeA", 700, "outside", 9500, pick("Reload", "Copy"),
      "B", pick("delete", check() + "!0"), "A", "outside", 10000, choice());
  }
  while (actions.length < steps) {
    const other = doc === "A" ? "B" : "A";
    const basic = [other, other, "type" + doc, "type" + doc, wait(), wait()];
    if (family === "clean") add(pick(...basic));
    else add(pick(...basic, "outside", "delete", choice(), pick("read", "version", "write") + "!" + pick(0, 200, 5100)));
  }
  return actions.slice(0, steps);
}

async function check(actions, compare = true) {
  const { files, failures, input } = await replay(actions);
  let controls = 0;
  // Project the edits actually made and waits onto each file. A delayed
  // switch read has no target in a single-document run, so it can at most
  // delay a poll. Exclude outside changes, errors and write faults where
  // a choice or fault could affect a different edit without the switches.
  if (compare && actions.includes("B") && !actions.some((x) => /^(outside|delete|write!)|!0$/.test(x))) {
    for (const d of docs) {
      if (!input.includes("type" + d)) continue;
      const control = await replay(input.filter((x) => !/^type/.test(x) || x === "type" + d), d);
      controls++;
      if (control.files[d] !== files[d]) failures.set("control-" + d, { expected: control.files[d], actual: files[d] });
    }
  }
  return { failures, controls };
}

window.fuzz = async (seed, steps, trace) => {
  const actions = trace ?? generate(seed, steps);
  const cache = new Map();
  async function run(xs, compare = true) {
    const key = JSON.stringify([compare, xs]);
    if (!cache.has(key)) cache.set(key, await check(xs, compare));
    return cache.get(key);
  }
  const first = await run(actions), failures = [];
  for (const property of first.failures.keys()) {
    // Fixed point: no single action can be removed while still witnessing
    // this same property. Try large chunks first to drop irrelevant tails.
    const compare = property.startsWith("control-");
    let xs = actions;
    for (let size = Math.ceil(xs.length / 2); size; size = Math.floor(size / 2)) {
      for (let i = 0; i + size <= xs.length;) {
        const shorter = xs.slice(0, i).concat(xs.slice(i + size));
        if ((await run(shorter, compare)).failures.has(property)) { xs = shorter; i = 0; }
        else i++;
      }
    }
    failures.push({ property, trace: xs, ...(await run(xs, compare)).failures.get(property) });
  }
  return { failures, controls: first.controls };
};
