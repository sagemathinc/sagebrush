// ci: checks.3 order=131
// Exercise the built worker in a fresh thread per session. Serve its files
// from disk, and mount the actual optional numba shim as notebook files.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { Worker, isMainThread, workerData } from "node:worker_threads";
import { once } from "node:events";

if (isMainThread) {
  for (const test of ["cold", "hot", "missing", "offline", "corrupt"]) {
    const w = new Worker(new URL(import.meta.url), { workerData: test });
    assert.equal((await once(w, "exit"))[0], 0, test);
    console.log("ok   JIT chunk " + test);
  }
} else {
  const bundle = new URL("./dist/sagebrush-worker.js", import.meta.url);
  const shim = new URL("../optional/numba/py/", import.meta.url);
  const files = readdirSync(shim, { recursive: true }).filter(p => p.endsWith(".py"))
    .map(p => ["/work/" + p, new Uint8Array(readFileSync(new URL(p, shim)))]);
  const messages = [];
  let loads = 0, evaluations = 0;
  const read = url => {
    const path = new URL(url);
    const jit = path.pathname.includes("/lib/mod-jit.pre.");
    if (jit) {
      loads++;
      if (workerData === "missing" || workerData === "offline")
        throw Object.assign(new Error("HTTP 404"), { status: 404 });
      if (workerData === "corrupt")
        return new TextEncoder().encode(JSON.stringify("globalThis.unverified = true"));
    }
    return new Uint8Array(readFileSync(path));
  };
  const g = globalThis;
  g.self = g;
  g.location = bundle;
  g.postMessage = m => messages.push(m);
  g.__SAGEBRUSH_FETCH_SYNC__ = read;
  g.fetch = async url => new Response(read(url));
  Object.defineProperty(g.navigator, "onLine", { value: workerData !== "offline" });
  // The minifier may drop the optional "new" on a Function constructor.
  g.Function = new Proxy(Function, {
    apply(target, receiver, args) {
      if (args[0] === "jitHost") evaluations++;
      return Reflect.apply(target, receiver, args);
    },
    construct(target, args) {
      if (args[0] === "jitHost") evaluations++;
      return Reflect.construct(target, args);
    },
  });
  // As in the desktop engine, use browser globals and load the bundle as ESM.
  registerHooks({ load: (url, ctx, next) => url === bundle.href ? { ...next(url, ctx), format: "module" } : next(url, ctx) });
  delete g.process;
  delete g.Buffer;
  await import(bundle.href);
  const send = data => g.onmessage({ data });
  await send({ files });
  await send({ startDir: "/work" });
  await send({ init: { limits: null } });
  let id = 0;
  const cell = async (code, want, sage = false, matlab = false) => {
    await send({ code, sage, matlab, id: ++id });
    const out = messages.filter(m => m.id === id);
    const stream = name => out.filter(m => m.stream === name).map(m => m.text).join("");
    assert.ok(out.some(m => m.done && !m.error), stream("stderr") || code);
    assert.equal(stream("stdout").trim(), want);
  };
  const counts = () => [loads, evaluations];
  if (workerData === "cold") {
    await cell("print(6 * 7)", "42");
    assert.deepEqual(counts(), [0, 0]);
    await cell("print(2^5)", "32", true);
    assert.deepEqual(counts(), [0, 0]);
    await cell("import numba, _njit\n@numba.njit\ndef f(x): return x+1\nprint(_njit.signatures(f))", "[]");
    assert.deepEqual(counts(), [0, 0]);
    await cell('import os\nos.environ["NUMBA_DISABLE_JIT"]="1"\n@numba.jit\ndef plain(x): return x+1\nprint(plain(41))', "42");
    await cell("_njit.enable(False)\nprint(f(41), _njit.stats(f))", "42 (0, 1, 0)");
    assert.deepEqual(counts(), [0, 0]);
  } else {
    const hot = workerData === "hot";
    // (a file with the wrong bytes is asked for once more, and neither answer runs)
    const asked = workerData === "corrupt" ? 2 : 1;
    // (functions this small gain nothing compiled, and are not unless asked)
    await cell("import numba, _njit, numpy as np\n_njit.always(True)\n@numba.njit\ndef f(x): return x+1\n@numba.jit\ndef total(a): return np.sum(a)", "");
    assert.deepEqual(counts(), [0, 0]);
    await cell("print(f(41), _njit.stats(f))", hot ? "42 (1, 0, 0)" : "42 (0, 1, 0)");
    assert.deepEqual(counts(), [asked, +hot]);
    await cell("print(f(2**53-1), total(np.arange(4)), _njit.stats(total))",
      "9007199254740992 6 " + (hot ? "(1, 0, 0)" : "(0, 1, 0)"));
    assert.deepEqual(counts(), [asked, +hot]);
    if (hot) {
      await cell("import math\ndef nested(x): return math.sqrt(f(x))\nnumba.jit_module()\nprint(nested(8), _njit.stats(nested))", "3.0 (1, 0, 0)");
      assert.deepEqual(counts(), [1, 1]);
    }
    // (a MATLAB function marked %#jit: compiled by the same chunk, or run as written without it)
    await cell(`function s = addup(n) %#jit
s = 0; for k = 1:n, s = s + k; end
end
disp(addup(10))`, "55", false, true);
    await cell("import _mjit\nprint(_mjit.report().split(', ')[0])", `addup: ${+hot} compiled calls`);
    assert.deepEqual(counts(), [asked, +hot]);
    assert.equal(g.unverified, undefined);
    if (!hot) await cell("print(_njit.signatures(f), _njit.signatures(total))", "[] []");
    const notices = messages.filter(m => m.offlineMissing);
    assert.equal(notices.length, hot ? 0 : 1);
    const stderr = messages.filter(m => m.stream === "stderr").map(m => m.text).join("");
    if (hot) assert.equal(stderr, "");
    else {
      assert.equal(notices[0].offlineMissing.code, workerData === "offline" ? "SB_OFFLINE_MISSING" : "SB_FETCH_FAILED");
      assert.equal(stderr.match(/running interpreted/g)?.length, 1);
      assert.match(stderr, workerData === "offline" ? /device is offline/ : workerData === "missing" ? /HTTP 404/ : /not the chunk this worker was built with/);
    }
  }
}
