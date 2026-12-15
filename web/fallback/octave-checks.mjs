// Driven by test-fallback-runtimes.mjs --octave, through the same notebook and trusted Tab events.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PLOTLY, figureJSON } from "../plotly/figure.mjs";
import { sourceManifest } from "../../scripts/octave-sources.mjs";
import pin from "../vendor/octave/manifest.json" with { type: "json" };

export async function octaveChecks({ site, send, ev, ask, tab, check, transferred }) {
  const oct = async (code, opts = {}) => {
    const r = await ev(`exec("octave", ${JSON.stringify(code)}, ${JSON.stringify(opts)})`, 30000);
    r.text = r.out + r.disp.map((b) => b["text/plain"] ?? "").join("");
    return r;
  };
  const base = "/vendor/octave/" + pin.version + "/";
  const paths = Object.values(pin.files).map(({ wire }) => base + wire + ".bin");
  // Resource Timing sees same-origin responses in the parent, including cache hits.
  let previous = 0;
  const bytes = async (label) => {
    const rows = await ev('performance.getEntriesByType("resource").filter(e => e.name.includes("/vendor/octave/")).map(e => [new URL(e.name).pathname, e.encodedBodySize])');
    await ev("performance.clearResourceTimings()");
    const total = transferred() - previous;
    previous += total;
    console.log(`Octave ${label}: ${total} CDP network bytes, ${rows.reduce((a, [, n]) => a + n, 0)} body bytes`);
    check(rows.length === paths.length && paths.every((p) => rows.some(([path]) => path === p)), label + ": every hash-named file", rows);
    return total;
  };
  await tab("octave", "linsp", "linsp    ");
  const first = await oct("disp(1 + 1)");
  check(first.out === "2\n" && !first.info?.error, "Octave: disp(1 + 1) prints 2", first);
  if (first.info?.error) return;
  check(await bytes("cold") > 0, "Octave: cold start reaches the server");
  const v = await oct("x = [1 2; 3 4]\ny = x \\ [5; 6];\nprintf('%.4f\\n', y)");
  check(/x =/.test(v.text) && v.disp[0]?.["text/html"] && v.out === "-4.0000\n4.5000\n" && !v.info?.error, "Octave: matrix display and solve", v);
  const sc = await oct("for k\u02b92 = 1:3, end, k\u02b92");
  check(/^k = 3\s*$/.test(sc.text.trim()) && !sc.info?.error, "Octave: a cell-private name (k\u02b92) runs, and prints as k", sc);
  check((await oct("k = 8; disp(kʹ2)")).out === "3\n", "Octave: ordinary k and private k are independent");
  check((await oct("disp('plain__sb3__')")).out === "plain__sb3__\n", "Octave: unrelated text stays as written");
  const er = await oct("disp('before')\nerror('my:id', 'boom %d', 3)\ndisp('after')");
  check(er.info?.error === true && /^before\n\[err\].*boom 3/s.test(er.out) && !/after/.test(er.out), "Octave: error fails the cell after prior output", er);
  const plt = await oct("t = linspace(0, 2*pi, 50); plot(t, sin(t)); title('sine')");
  const plots = plt.disp.filter((b) => b[PLOTLY]);
  check(plots.length === 1 && !!figureJSON(plots[0][PLOTLY]) && plots[0][PLOTLY].data[0].x.length === 50, "Octave: final sine plot passes the notebook Plotly check", plt);
  await ev("window.answer = '6 * 7'");
  const inp = await oct("v = input('number? ')");
  check(inp.prompt === "number? " && /v = 42/.test(inp.text), "Octave: input() answered", inp);
  await ev("window.answer = 'a'.repeat(65535) + 'é'");
  check((await oct("disp(length(input('text?', 's')))")).out === "65537\n", "Octave: UTF-8 input across chunks");
  check((await oct("disp(version())")).out === "10.3.0\n", "Octave: pinned version");
  await oct("my_long_name = 123; ans = 91;");
  await tab("octave", "answer = linsp", "answer = linspace");
  await tab("octave", "my_lo", "my_long_name");
  check((await ask("octave", "k")).matches?.every(s => s !== "k__sb2__"), "Octave: no private spelling suggested");
  check((await oct("disp(ans)")).out === "91\n", "Octave: completing preserves ans");
  await oct("", { forget: ["my_long_name"] });
  check((await ask("octave", "my_lo")).matches?.length === 0, "Octave: forgotten variable leaves completion");
  await oct("for j=1:501, eval(sprintf('many_%d = 1;',j)); end");
  check((await ask("octave", "many_")).matches?.length === 500, "Octave: at most 500 names");
  const loop = await ev(`(async () => {
    const run = exec("octave", "while true, end");
    await new Promise(r => setTimeout(r, 300));
    const busy = await K.ask({ complete: "linsp" }, "octave", null);
    const start = performance.now();
    K.interrupt();
    return [busy, await run, performance.now() - start];
  })()`, 6000);
  check(loop[0] === null && typeof loop[1].stopped === "string" && loop[2] < 1500, "Octave: busy completion unavailable, Stop restarts", loop);
  const fresh = await oct("disp(exist('k', 'var'))");
  check(fresh.out === "0\n", "Octave: variables gone after Stop", fresh);
  check(await bytes("restart") === 0, "Octave: restart transfers zero runtime bytes");

  // A different notebook gets its own frame and variables but the same cache.
  // Exercise the real MATLAB analysis worker and reactive scheduling too.
  const reactive = await ev(`(async () => {
    const { createNotebook, FallbackKernel } = await import("/kernel.js");
    const kernel = new FallbackKernel(), worker = new Worker("/sagebrush-analyze.js");
    const modes = [], waiting = new Map();
    worker.onmessage = ({data}) => waiting.get(data.id)(data);
    const analyzer = { analyze(code, mode) {
      const id = modes.push(mode);
      return new Promise(resolve => { waiting.set(id, resolve); worker.postMessage({id, code, mode}); });
    } };
    const nb = createNotebook(document.body.appendChild(document.createElement("div")), { kernel, reactive: true, analyzer });
    nb.load({ mode: "octave", cells: [{ id:"a", code:"vec = [3 4];" }, { id:"b", code:"disp(sum(vec))" }] });
    const [a, b] = nb.cells();
    await nb.run(a);
    await nb.run(b);
    const before = b.out.textContent.trim();
    nb.setInput(a, "vec = [6 7];");
    await nb.run(a);
    const after = b.out.textContent.trim();
    worker.terminate();
    kernel.restart();
    return { modes, before, after };
  })()`, 30000);
  check(reactive.modes.length && reactive.modes.every(m => m === "matlab") && reactive.before === "7" && reactive.after === "13", "Octave: MATLAB analysis, reactive reader reruns", reactive);
  check(await bytes("new notebook") === 0, "Octave: new notebook transfers zero runtime bytes");

  check(await ev(`fetch("${paths[0]}", {credentials:"omit"}).then(r => /immutable/.test(r.headers.get("cache-control")))`), "Octave: immutable HTTP caching");
  const links = await ev(`(async () => {
    const html = await fetch("/notebook.html").then(r => r.text());
    const doc = new DOMParser().parseFromString(html, "text/html");
    return Promise.all([...doc.querySelectorAll("#runsdlg #octave-info a")].map(async a => {
      const r = await fetch(a.getAttribute("href"));
      return [new URL(r.url).pathname, r.ok ? await r.text() : ""];
    }));
  })()`);
  const pages = Object.fromEntries(links);
  const sources = base + "source/SOURCES.md", md = pages[sources] ?? "";
  check(pages[base + "LICENSES"]?.includes("GNU GENERAL PUBLIC LICENSE") && pages[base + "LICENSES"].includes(sources), "Octave: About reaches licenses with the source location");
  check(Object.keys(pin.files).every(name => md.includes("| " + name + " |")), "Octave: About reaches the source inventory for every artifact");
  const { archives, markdown } = sourceManifest();
  check(md === markdown, "Octave: published recipe and package evidence matches the pinned inventory");
  for (const { file, sha256 } of archives) {
    const path = base + "source/" + file;
    const hash = await ev(`fetch("${path}").then(async r => r.ok && Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await r.arrayBuffer())), b => b.toString(16).padStart(2, "0")).join(""))`);
    check(hash === sha256 && md.includes(`(${path}) | ${hash} |`), "Octave: published SHA-256 for " + file);
  }

  // Change only gzip's timestamp. Without the hash check this still unpacks and runs.
  await ev("K.restart()");
  await send("Network.clearBrowserCache");
  const file = join(site, paths[0]), bad = readFileSync(file);
  bad[4] ^= 1;
  writeFileSync(file, bad);
  const refused = await oct("disp(42)");
  check(refused.info?.error === true && /SHA-256 mismatch: bin\/xoctave.js/.test(refused.out), "Octave: tampered download refused before start", refused);
}
