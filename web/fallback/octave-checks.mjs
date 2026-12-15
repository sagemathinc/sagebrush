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
  const literal = await oct("disp('kʹ2'); disp(length('kʹ2'))");
  check(literal.out === "kʹ2\n4\n", "Octave: literal private spelling and UTF-8 length", literal);
  const text = await oct(`disp("a\\"kʹ2"); # kʹ2
disp('it''s kʹ2'); disp('k__sb2__ = text'); disp(kʹ2)`);
  check(text.out === 'a"kʹ2\nit\'s kʹ2\nk__sb2__ = text\n3\n', "Octave: escaped quotes, comments and matching stream text", text);
  const value = await oct("msgʹ2 = 'msg__sb2__ = text'");
  check(value.text.trim() === "msg = msg__sb2__ = text", "Octave: only the displayed name changes", value);
  const matrix = await oct("vecʹ2 = [1 2]");
  check(/^vec =/.test(matrix.text) && matrix.disp[0]?.["text/html"]?.includes("<i>vec<"), "Octave: matrix labels in both display formats", matrix);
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
  const cellNumber = r => Number(/cell\[(\d+)\]/.exec(r.out)?.[1]);
  const prior = await oct("error('prior')");
  await oct("diary review.txt");
  await tab("octave", "linsp", "linspace");
  const diary = await oct("diary off; disp(length(fileread('review.txt')))");
  const next = await oct("error('next')");
  check(diary.out === "0\n", "Octave: Tab leaves the diary empty", diary);
  check(cellNumber(next) === cellNumber(prior) + 3, "Octave: Tab consumes no cell number", [prior, next]);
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
    let seq = 0;
    const request = msg => new Promise(resolve => {
      const id = ++seq;
      waiting.set(id, resolve);
      worker.postMessage({id, ...msg});
    });
    const analyzer = {
      analyze(code, mode, octave) { modes.push(mode); return request({code, mode, octave}); },
      rename: rename => request({rename}).then(r => r.sources),
    };
    const nb = createNotebook(document.body.appendChild(document.createElement("div")), { kernel, reactive: true, analyzer });
    nb.load({ mode: "octave", cells: [{ id:"a", code:"vec = [3 4];" }, { id:"b", code:"disp(sum(vec))" }] });
    const [a, b] = nb.cells();
    await nb.run(a);
    await nb.run(b);
    const before = b.out.textContent.trim();
    nb.setInput(a, "vec = [6 7];");
    await nb.run(a);
    const after = b.out.textContent.trim();
    async function run(codes, edit) {
      nb.load({ mode: "octave", cells: codes.map((code, i) => ({ id: "c" + i, code })) });
      await nb.runAll();
      const outputs = () => nb.cells().map(c => c.out.textContent.trim());
      const initial = outputs();
      if (!edit) return initial;
      const first = nb.cells()[0];
      nb.setInput(first, edit);
      await nb.run(first);
      return [initial, outputs()];
    }
    const collision = await run(["x=1;", "x__sb2__=99;", "x=2;", "disp([x x__sb2__])"]);
    const later = await run(["a=1;", "a=2;", "a__sb2__=8;", "a__sb3__=9;", "disp([a a__sb2__ a__sb3__])"]);
    const separate = await run(["x=10;", "x+=1;", "disp(x)"], "x=20;");
    const together = await run(["x=10; x+=1;", "disp(x)"], "x=20; x+=1;");
    const chain = await run(["x=10;", "x-=2;", "x*=3;", "x/=2;", "++x;", "x++;", "--x;", "x--;", "disp(x)"], "x=20;");
    const indexed = await run(["_v=[1 2];", "_v(2)+=3;", "disp(_v)"], "_v=[3 4];");
    const nested = await run(["v=10;", "y=v++; z=++v;", "disp([v y z])"], "v=20;");
    const syntax = await run(["x=10;", "if !0 && x != 0, x+=1; endif; # comment", "while x<12, x++; endwhile;", ${JSON.stringify(String.raw`printf("x=\"%d\"\n",x)`)}], "x=20;");
    worker.terminate();
    kernel.restart();
    return { modes, before, after, collision, later, separate, together, chain, indexed, nested, syntax };
  })()`, 30000);
  check(reactive.modes.length && reactive.modes.every(m => m === "matlab") && reactive.before === "7" && reactive.after === "13", "Octave: MATLAB analysis, reactive reader reruns", reactive);
  const result = rows => rows.every((v, i) => !v || i === rows.length - 1) && rows.at(-1).replace(/\s+/g, " ");
  check(result(reactive.collision) === "2 99", "Octave: a generated name cannot overwrite an ordinary variable", reactive.collision);
  check(result(reactive.later) === "2 8 9", "Octave: later identifiers also reserve their spellings", reactive.later);
  for (const [name, before, after] of [["separate", "11", "21"], ["together", "11", "21"], ["chain", "12", "27"],
    ["indexed", "1 5", "3 7"], ["nested", "12 10 12", "22 20 22"], ["syntax", 'x="12"', 'x="21"']]) {
    const pair = reactive[name];
    check(result(pair[0]) === before && result(pair[1]) === after, "Octave: reactive Run All and edit, " + name, pair);
  }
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
  const matches = text => text === markdown;
  const recipe = archives.find(a => a.packageSha256);
  check(!matches(markdown.replace(`(${base}source/${recipe.file})`, "")), "Octave: removing a recipe link fails the inventory comparison");
  check(matches(md), "Octave: published recipe and package evidence matches the pinned inventory");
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
