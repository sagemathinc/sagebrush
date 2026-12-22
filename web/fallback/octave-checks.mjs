// Driven by test-fallback-runtimes.mjs --octave, through the same notebook and trusted Tab events.
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PLOTLY, figureJSON } from "../plotly/figure.mjs";
import pin from "../vendor/octave/manifest.json" with { type: "json" };

export async function octaveChecks({ sources: inventory, site, send, ev, ask, tab, check, transferred }) {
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
  // GNU Octave 10.3.0, each program in page order, then again with the first cell replaced.
  const updates = [
    ["dynamic field", ["d=1;", "st=struct('a',10);", "f='a';", "st.(f)+=d;", "disp([d st.a])"], "d=5;", "1 11", "5 15"],
    ["field-only reader", ["d=1;", "st=struct('a',10);", "f='a';", "st.(f)+=d;", "disp(st.a)"], "d=5;", "11", "15"],
    ["grouped prefix", ["n=1;", "k=10;", "y=++(k)+n;", "disp([k y])"], "n=2;", "11 12", "11 13"],
    ["same-target prefix", ["x=10;", "x=2*++x;", "disp(x)"], "x=20;", "22", "42"],
    ["matrix prefix", ["g=3;", "ar=[1 ++g];", "disp([ar g])"], "g=8;", "1 4 4", "1 9 9"],
    ["shadowed exist", ["ex=11;", "exist=0;", "ex+=1;", "disp(ex)"], "ex=21;", "12", "22"],
    ["same-target postfix", ["n=2;", "x=10;", "x=n*x++;", "disp(x)"], "n=3;", "20", "30"],
    ["same-target compound", ["n=2;", "x=10;", "x=n*(x+=1);", "disp(x)"], "n=3;", "22", "33"],
    ["field", ["n=1;", "s=struct('a',10);", "s.a+=n;", "disp(s.a)"], "n=2;", "11", "12"],
    ["field prefix", ["n=1;", "s=struct('a',10);", "y=--s.a+n;", "disp([s.a y])"], "n=2;", "9 10", "9 11"],
    ["dynamic postfix", ["n=1;", "s=struct('a',10);", "f='a';", "y=s.(f)+++n;", "disp([s.a y])"], "n=2;", "11 11", "11 12"],
    ["indexed field", ["n=1;", "s=struct('a',[3 4]);", "f='a';", "s.(f)(2)+=n;", "disp(s.a)"], "n=2;", "3 5", "3 6"],
    ["array", ["a=[3 4];", "a(2)+=1;", "disp(a)"], "a=[5 6];", "3 5", "5 7"],
    ["cell", ["a={3 4};", "a{2}+=1;", "disp([a{:}])"], "a={5 6};", "3 5", "5 7"],
    ["array prefix", ["n=1;", "a=[3 4];", "y=++a(2)+n;", "disp([a y])"], "n=2;", "3 5 6", "3 5 7"],
    ["cell postfix", ["n=1;", "a={3 4};", "y=a{2}--+n;", "disp([a{:} y])"], "n=2;", "3 3 5", "3 3 6"],
    ["nested postfix", ["n=1;", "k=10;", "y=(((k)))--+n;", "disp([k y])"], "n=2;", "9 11", "9 12"],
    ["nested compound", ["n=1;", "k=10;", "y=(((k))+=n);", "disp([k y])"], "n=2;", "11 11", "12 12"],
    ["cell prefix", ["n=1;", "g=3;", "ar={n ++g};", "disp([ar{:} g])"], "n=2;", "1 4 4", "2 4 4"],
    ["matrix postfix", ["n=1;", "g=3;", "ar=[n g++];", "disp([ar g])"], "n=2;", "1 3 4", "2 3 4"],
    ["call prefix", ["n=1;", "g=3;", "y=max(n,++g);", "disp([y g])"], "n=6;", "4 4", "6 4"],
    ["call compound", ["n=1;", "g=3;", "y=max(n,(g+=n));", "disp([y g])"], "n=2;", "4 4", "5 5"],
    ["index prefix", ["n=1;", "a=[3 4];", "i=1;", "y=a(++i)+n;", "disp([i y])"], "n=2;", "2 5", "2 6"],
    ["index postfix", ["n=1;", "a=[3 4];", "i=1;", "a(i++)+=n;", "disp([a i])"], "n=2;", "4 4 2", "5 4 2"],
    ["if", ["n=1;", "x=10;", "if n, x++; endif;", "disp(x)"], "n=0;", "11", "10"],
    ["while", ["n=1;", "x=10;", "j=0; while j<n, x--; ++j; endwhile;", "disp(x)"], "n=2;", "9", "8"],
    ["for", ["n=1;", "x=10;", "for j=1:n, x+=j; endfor;", "disp(x)"], "n=2;", "11", "13"],
    ["statement", ["n=1;", "x=10;", "x++; y=n;", "disp([x y])"], "n=2;", "11 1", "11 2"],
    ["expression", ["n=1;", "x=10;", "y=x+++n;", "disp([x y])"], "n=2;", "11 11", "11 12"],
    ["chained compound", ["n=1;", "x=10;", "y=5;", "x+=y+=n;", "disp([x y])"], "n=2;", "16 6", "17 7"],
    ["compound matrix", ["n=1;", "x=3;", "ar=[1 x+=n];", "disp([ar x])"], "n=2;", "1 4 4", "1 5 5"],
    ["compound index", ["n=1;", "i=1;", "a=[3 4 5];", "y=a(i+=n);", "disp([i y])"], "n=2;", "2 4", "3 5"],
    ["postfix call", ["n=1;", "g=3;", "y=max(n,g--);", "disp([g y])"], "n=4;", "2 3", "2 4"],
    ["postfix transpose", ["n=1;", "x=3;", "y=x++'+n;", "disp([x y])"], "n=2;", "4 4", "4 5"],
    ["if test", ["n=1;", "x=3;", "if ++x>n, y=1; else y=0; endif;", "disp([x y])"], "n=4;", "4 1", "4 0"],
    ["while test", ["n=1;", "x=0;", "while x++<n, endwhile;", "disp(x)"], "n=2;", "2", "3"],
    ["for range", ["n=1;", "x=3;", "for j=n:++x, y=j; endfor;", "disp([x y])"], "n=2;", "4 4", "4 4"],
    ["mixed", ["n=1;", "x=3;", "y=x++ + ++x + n;", "disp([x y])"], "n=2;", "5 9", "5 10"],
    ["nested dynamic", ["n=1;", "s=struct('a',struct('b',10));", "f='b';", "y=++((s.a.(f)))+n;", "disp([s.a.b y])"], "n=2;", "11 12", "11 13"],
    ["shadowed both", ["ex=11;", "exist=0; builtin=0;", "ex+=1;", "disp(ex)"], "ex=21;", "12", "22"],
    ["assigned index", ["n=1;", "i=1;", "a=[3 4];", "a(i++)=n;", "disp([a i])"], "n=2;", "1 4 2", "2 4 2"],
    ["spaced postfix", ["n=1;", "x=10;", "y=x ++ + n;", "disp([x y])"], "n=2;", "11 11", "11 12"],
    ["short circuit", ["n=1;", "x=10;", "y=n && x++;", "disp([x y])"], "n=0;", "11 1", "10 0"],
    ["do until", ["n=1;", "x=10;", "do; x++; until x>=10+n;", "disp(x)"], "n=2;", "11", "12"],
    ["update assignment", ["n=1;", "x=10;", "z=1;", "y=(z=++x)+n;", "disp([x y z])"], "n=2;", "11 12 11", "11 13 11"],
    ["index result", ["n=1;", "x=[3 4];", "y=x++(n);", "disp([x y])"], "n=2;", "4 5 3", "4 5 4"],
    ["mixed cell field", ["d=1;", "a={struct('b',10)};", "i=1;", "f='b';", "a{i++}.(f)+=d;", "disp([a{1}.b i])"], "d=5;", "11 2", "15 2"],
    ["edited field key", ["f='a';", "st=struct('a',10,'b',20);", "st.(f)+=5;", "disp([st.a st.b])"], "f='b';", "15 20", "10 25"],
    ["braced compound", ["n=1;", "g=3;", "ar={n g+=n};", "disp([ar{:} g])"], "n=2;", "1 4 4", "2 5 5"],
    ["compound array", ["n=1;", "a=[3 4];", "a(2)+=n;", "disp(a)"], "n=2;", "3 5", "3 6"],
    ["compound cell", ["n=1;", "a={3 4};", "a{2}+=n;", "disp([a{:}])"], "n=2;", "3 5", "3 6"],
    ["compound variants", ["n=2;", "x=4;", "y=[(x+=n) (x-=n) (x*=n) (x/=n) (x\\=8) (x^=2) (x.*=n) (x./=n) (x.\\=8) (x.^=2) (x&=n) (x|=n)];", "disp(y)"], "n=3;", "6 4 8 4 2 4 8 4 2 4 1 1", "7 4 12 4 2 4 12 4 2 4 1 1"],
  ];
  const errors = [
    [["x=1;", "x=2;", "disp(x(2))"], "x(2): out of bound 1"],
    [["x=10;", "h=@(x) ++x;"], "invalid use of operator ++ in anonymous function"],
    [["x=10;", "x=2*x;", "h=@(n) x+++n;"], "invalid use of operator ++ in anonymous function"],
    [["x=10;", "h=@(x) (x+=2);"], "invalid use of operator += in anonymous function"],
  ];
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
    const updated = [], failed = [];
    for (const [, codes, edit] of ${JSON.stringify(updates)}) updated.push(await run(codes, edit));
    for (const [codes] of ${JSON.stringify(errors)}) {
      const { defs } = await analyzer.analyze(codes.at(-1), "matlab", true);
      failed.push({ defs, outputs: await run(codes) });
    }
    const stream = await run(["x=1;", "x=2;", "disp(['x__sb' '2__']); disp(x(2))"]);
    worker.terminate();
    kernel.restart();
    return { updated, failed, stream, modes, before, after, collision, later, separate, together, chain, indexed, nested, syntax };
  })()`);
  check(reactive.modes.length && reactive.modes.every(m => m === "matlab") && reactive.before === "7" && reactive.after === "13", "Octave: MATLAB analysis, reactive reader reruns", reactive);
  const result = rows => rows.every((v, i) => !v || i === rows.length - 1) && rows.at(-1).replace(/\s+/g, " ");
  check(result(reactive.collision) === "2 99", "Octave: a generated name cannot overwrite an ordinary variable", reactive.collision);
  check(result(reactive.later) === "2 8 9", "Octave: later identifiers also reserve their spellings", reactive.later);
  for (const [name, before, after] of [["separate", "11", "21"], ["together", "11", "21"], ["chain", "12", "27"],
    ["indexed", "1 5", "3 7"], ["nested", "12 10 12", "22 20 22"], ["syntax", 'x="12"', 'x="21"']]) {
    const pair = reactive[name];
    check(result(pair[0]) === before && result(pair[1]) === after, "Octave: reactive Run All and edit, " + name, pair);
  }
  updates.forEach(([name, , , before, after], i) => {
    const pair = reactive.updated[i];
    check(result(pair[0]) === before && result(pair[1]) === after, "Octave: update " + name, pair);
  });
  errors.forEach(([codes, message], i) => {
    const { defs, outputs } = reactive.failed[i];
    check(defs && !defs.includes("x") && outputs.slice(0, -1).every(v => !v) && outputs.at(-1).includes(message) && !outputs.at(-1).includes("__sb"),
      "Octave: error for " + codes.at(-1), reactive.failed[i]);
  });
  check(reactive.stream.at(-1).startsWith("x__sb2__\n") && reactive.stream.at(-1).includes("x(2): out of bound 1"),
    "Octave: preserve stream text before a diagnostic", reactive.stream);
  check(await bytes("new notebook") === 0, "Octave: new notebook transfers zero runtime bytes");

  check(await ev(`Promise.all(${JSON.stringify(paths)}.map(path => fetch(path, {credentials:"omit"}).then(r => /immutable/.test(r.headers.get("cache-control"))))).then(rows => rows.every(Boolean))`), "Octave: immutable HTTP caching");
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
  const { archives, markdown } = inventory;
  const lock = JSON.parse(pages[base + "source/lock.json"] ?? "null");
  check(lock?.inputs?.length === 233 && lock.inputs.every(row => row.url && row.sha256), "Octave: About reaches the complete build lock");
  const matches = text => text === markdown;
  const recipe = archives.find(a => a.packageSha256);
  check(!matches(markdown.replace(`(${base}source/${recipe.file})`, "")), "Octave: removing a recipe link fails the inventory comparison");
  check(matches(md), "Octave: published recipe and package evidence matches the pinned inventory");
  for (const { file, sha256 } of archives) {
    const path = base + "source/" + file;
    const hash = await ev(`fetch("${path}").then(async r => r.ok && Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await r.arrayBuffer())), b => b.toString(16).padStart(2, "0")).join(""))`);
    check(hash === sha256 && md.includes(`(${path}) | ${hash} |`), "Octave: published SHA-256 for " + file);
  }

  // One file gone from the site: named in the cell, the other languages' cells as before, and found again once it is back.
  await ev("K.restart()");
  await send("Network.clearBrowserCache");
  const [gone] = Object.keys(pin.files).slice(-1), held = join(site, base + pin.files[gone].wire + ".bin");
  renameSync(held, held + ".gone");
  const missing = await oct("disp(42)");
  check(missing.info?.error === true && missing.out === `[err]MATLAB (GNU Octave) couldn't start: its runtime file ${gone} is missing from this site (HTTP 404)\n`, "Octave: a missing runtime file is named in the cell", missing);
  const python = await ev('exec("cpython", "print(6 * 7)")', 120000);
  check(python.out === "42\n" && !python.info?.error, "Octave: with its file missing, Python (CPython) still runs", python);
  renameSync(held + ".gone", held);
  await ev("K.restart()");
  const back = await oct("disp(42)");
  check(back.out === "42\n" && !back.info?.error, "Octave: the file back, Restart starts it", back);

  // Change only gzip's timestamp. Without the hash check this still unpacks and runs.
  await ev("K.restart()");
  await send("Network.clearBrowserCache");
  const file = join(site, paths[0]), bad = readFileSync(file);
  bad[4] ^= 1;
  writeFileSync(file, bad);
  const refused = await oct("disp(42)");
  check(refused.info?.error === true && /SHA-256 mismatch: bin\/xoctave.js/.test(refused.out), "Octave: tampered download refused before start", refused);
}
