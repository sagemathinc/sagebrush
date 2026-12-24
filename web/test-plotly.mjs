// ci: web-runner order=409 chrome
// Real pinned Plotly renderer, from the built product. No mocked renderer and no external service.
//   CHROME=chromium node web/test-plotly.mjs --out /path/to/evidence
// Create the caller-owned --out directory first; without --out, temporary evidence is removed.
import { readFileSync, writeFileSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { serveBuilt } from "./plotly/serve.mjs";
import { accountResponses } from "./plotly/accounting.mjs";
import { browser, sleep } from "./plotly/browser.mjs";
const web = new URL(".", import.meta.url).pathname;
const arg = process.argv.indexOf("--out");
// Explicit evidence directories belong to the caller and must already exist.
if (arg >= 0 && (!process.argv[arg + 1] || !statSync(resolve(process.argv[arg + 1]), { throwIfNoEntry: false })?.isDirectory())) throw new Error("--out must name an existing caller-owned directory; create it before running this test");
const sha = (b) => createHash("sha256").update(b).digest("hex");
const entry = readFileSync(join(web, "dist/sagebrush-plotly.js"));
const out = arg < 0 ? mkdtempSync(join(tmpdir(), "sb-plotly-evidence-")) : resolve(process.argv[arg + 1]);
const checks = [], failures = [];
const check = (ok, name, detail) => { console.log(`${ok ? "ok" : "FAIL"} ${name}`); checks.push({ name, ok: !!ok, ...(detail === undefined ? {} : { detail }) }); if (!ok) failures.push(name); };
const save = (name, value) => writeFileSync(join(out, name), JSON.stringify(value, null, 2) + "\n");
const MIME = "application/vnd.plotly.v1+json";
const PLOTLY_REQUEST = /(?:^|\/)sagebrush-plotly\.js(?:\?|$)/;
let server, b;
const loadFigure = (figure) => b.eval(`sagebrush.notebook.load(${JSON.stringify({ mode: "python", cells: [{ id: "figure", code: "", outputs: [{ output_type: "display_data", data: { [MIME]: figure, "text/plain": "A Plotly figure" }, metadata: { example: "retained" } }] }] })}); true`);
const waitFigure = async () => {
  await b.until('!!sagebrush.notebook.root.querySelector("sb-plotly-output")');
  await b.eval('sagebrush.notebook.imagesReady().then(() => true)', 120_000);
  return b.eval('(async () => { const el = sagebrush.notebook.root.querySelector("sb-plotly-output"), p = el.querySelector(".sb-plotly-live"), i = el.querySelector(".sb-plotly-static"); const image = new Image(); image.src = i.src; await image.decode(); const canvas = document.createElement("canvas"); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight; const ctx = canvas.getContext("2d"); ctx.drawImage(image,0,0); const rgba = ctx.getImageData(0,0,canvas.width,canvas.height).data; let blue = 0, colored = 0; const colors = new Set(); for(let at=0;at<rgba.length;at+=4) {const [r,g,b]=rgba.slice(at,at+3); if(b>r+25 && b>g+25) blue++; if(Math.max(r,g,b)-Math.min(r,g,b)>40) colored++; colors.add((r<<16)|(g<<8)|b);} return { pixels: {width:canvas.width,height:canvas.height,colors:colors.size,blue,colored}, error: el.dataset.error ?? null, traces: p?.data?.map(t => t.type), modules:p?._fullData?.map(t=>t._module?.name), canvases: p?.querySelectorAll("canvas").length, svg: !!p?.querySelector("svg"), image: i?.src.slice(0, 22), png: sagebrush.notebook.snapshot().cells[0].outputs[0].data["image/png"], metadata: sagebrush.notebook.snapshot().cells[0].outputs[0].metadata }; })()');
};
campaign: try {
  server = await serveBuilt(join(web, "dist"));
  b = await browser();
  const navigation = performance.now();
  await b.send("Page.navigate", { url: server.url });
  await b.until("!!window.sagebrush?.notebook?.cells && document.querySelector('#status')?.textContent.startsWith('ready')", 120_000);
  await b.eval('sagebrush.notebook.load({mode:"python",cells:[{id:"plain",code:"2+3",outputs:[]}]}); sagebrush.notebook.runAll().then(() => true)', 120_000);
  check(await b.eval('sagebrush.notebook.cells()[0].out.textContent.trim() === "5"'), "ordinary cold cell completes correctly");
  const firstOutput = performance.now();
  await sleep(5000); // charge the fixed post-output window, including background install/preload requests
  await b.eval('navigator.serviceWorker.ready.then(() => true)', 120_000);
  await b.until("!!navigator.serviceWorker.controller", 60_000);
  await b.attachmentsReady();
  const coldTimings = await b.resourceTimings(), coldBodies = await b.bodyBindings();
  save("cold-resource-timings.json", coldTimings);
  save("cold-body-bindings.json", coldBodies);
  const noPlotly = server.requests.slice();
  check(!noPlotly.some((r) => PLOTLY_REQUEST.test(r.path) || /\/mod-plotly[.]/.test(r.path)), "cold shell, trivial cell and ordinary SW install fetch no Plotly entry");
  const eagerPayloads = noPlotly.filter((r) => r.status === 200 && !r.canonical_artifact.startsWith("fixture:")).filter((r) => {
    const text = readFileSync(join(web, "dist", r.canonical_artifact)).toString("utf8");
    return text.includes("Plotly Technologies") || text.includes("ported from Plotly.js 3.1.0");
  });
  check(!eagerPayloads.length, "cold assets contain no eager Plotly vendor or license payload", eagerPayloads.map(r=>r.path));
  const coldAccounting = accountResponses(noPlotly, b.events, new URL(server.url).origin, coldTimings, coldBodies);
  const boundaries = (rs, first, end) => ({ navigation_ms:navigation, first_output_ms:first, observation_end_ms:end, post_output_window_ms:5000, in_flight_at_first_output:rs.filter(r=>r.started_ms<=first && (!r.ended_ms || r.ended_ms>first)).map(r=>r.sequence), in_flight_at_observation_end:rs.filter(r=>r.started_ms<=end && (!r.ended_ms || r.ended_ms>end)).map(r=>r.sequence) });
  save("plotly-cold-no-plotly.json", { boundaries:boundaries(noPlotly,firstOutput,performance.now()), accounting:coldAccounting, requests:noPlotly, cdp_events:b.events.slice() });
  if (process.argv.includes("--cold-only")) break campaign;
  if (process.argv.includes("--download-all-only")) {
    const build = /^const VERSION = "([0-9a-f]+)";/m.exec(readFileSync(join(web,"dist/sw.js"),"utf8"))?.[1];
    if (!build) throw new Error("built service worker has no pinned version");
    const beforeAll = server.requests.length;
    const result = await b.eval(`new Promise((ok,no)=>{ const c=new MessageChannel(), messages=[], timer=setTimeout(()=>no(new Error("explicit download-all timeout")),180000); c.port1.onmessage=e=>{messages.push(e.data);if(e.data.done||e.data.failed||e.data.error){clearTimeout(timer);c.port1.close();ok({last:e.data,messages});}};navigator.serviceWorker.controller.postMessage({offline:"fetch",build:${JSON.stringify(build)},items:"all"},[c.port2]);})`,200_000);
    const completed = performance.now();
    check(result.last?.done === true && result.last.items?.includes("plotly"),"explicit download all completes and includes Plotly",result.last);
    await sleep(5000);
    await b.attachmentsReady();
    const transfers = server.requests.slice(beforeAll);
    check(transfers.filter(r=>PLOTLY_REQUEST.test(r.path)&&r.status===200).length===1,"only explicit consent fetches the uncached Plotly entry during download all");
    const accounting = accountResponses(server.requests,b.events,new URL(server.url).origin,await b.resourceTimings(),await b.bodyBindings());
    save("plotly-explicit-download-all.json",{boundaries:boundaries(server.requests,completed,performance.now()),result,requests:transfers,cumulative_accounting:accounting});
    break campaign;
  }

  const before = server.requests.length, beforeEvents = b.events.length;
  await loadFigure({ data: [{ type: "scatter", x: [0, 1, 2], y: [1, 3, 2], mode: "lines+markers" }], layout: { title: { text: "Real 2D" } } });
  const twoD = await waitFigure();
  const plotlyFirstOutput = performance.now();
  check(!twoD.error && twoD.svg && twoD.traces?.[0] === "scatter" && twoD.image === "data:image/png;base64,", "first MIME output renders real 2D with a toImage PNG", { ...twoD, png: !!twoD.png });
  check(twoD.pixels.colors > 30 && twoD.pixels.blue > 10, "2D PNG contains actual plotted color pixels", twoD.pixels);
  if (twoD.png) writeFileSync(join(out, "scatter.png"), Buffer.from(twoD.png, "base64"));
  check(twoD.metadata?.example === "retained" && !!twoD.png, "static export keeps custom MIME metadata and adds PNG");
  // (on screen only the live plot: the static copy, made for print and export, is hidden, including over the figure's
  //  own img rule)
  check(await b.eval('(() => { const r = sagebrush.notebook.root; const shown = (e) => !!e && getComputedStyle(e).display !== "none" && e.getBoundingClientRect().height > 0; return shown(r.querySelector(".sb-plotly-live")) && !shown(r.querySelector(".sb-plotly-static")) && !!r.querySelector(".sb-plotly-static")?.src; })()'), "on screen the figure is shown once: its static copy hidden");
  await sleep(5000);
  const first = server.requests.slice(before);
  check(first.filter((r) => PLOTLY_REQUEST.test(r.path) && r.status === 200).length === 1, "first Plotly use fetches exactly one lazy entry");
  const cumulativeAccounting = accountResponses(server.requests, b.events, new URL(server.url).origin, await b.resourceTimings(), await b.bodyBindings());
  save("plotly-cold-first-use.json", { boundaries:boundaries(server.requests,plotlyFirstOutput,performance.now()), cumulative_accounting: cumulativeAccounting, requests: first, cdp_events: b.events.slice(beforeEvents) });
  if (process.argv.includes("--export-only")) break campaign;
  // Classic mode round-trips arbitrary imported counts. Reactive mode assigns a position instead.
  await b.eval("sagebrush.notebook.setReactive(false)");
  for (const count of [3, 0, null]) {
    const doc = { mode: "python", cells: [{ id: "loaded-count", code: "", n: "9", outputs: [{ output_type: "execute_result", execution_count: count, data: { [MIME]: { data:[{type:"scatter",x:[0,1,2],y:[1,3,2]}] }, "image/png":twoD.png }, metadata:{loaded:"retained"} }] }] };
    await b.eval(`sagebrush.notebook.load(${JSON.stringify(doc)});true`);
    check(await b.eval(`sagebrush.notebook.snapshot().cells[0].outputs[0].execution_count === ${JSON.stringify(count)}`), `loaded output count ${count} is preserved immediately`);
    await waitFigure();
    check(await b.eval(`(() => { const o=sagebrush.notebook.snapshot().cells[0].outputs[0];return o.execution_count === ${JSON.stringify(count)} && o.output_type === "execute_result" && o.metadata.loaded === "retained" && !!o.data["image/png"]; })()`), `loaded output count ${count} and metadata survive PNG capture`);
  }
  await b.eval("sagebrush.notebook.setReactive(true)");
  check(await b.eval("sagebrush.notebook.snapshot().cells[0].outputs[0].execution_count === 1"), "reactive figure carries its code position");
  if (!process.argv.includes("--saved-output-controls")) {
  const chargedBeforeSecond = server.requests.filter((r) => PLOTLY_REQUEST.test(r.path)).length;
  await b.eval('sagebrush.notebook.root.querySelector("sb-plotly-output").update({data:[{type:"scatter",x:[1,2],y:[7,9]}],layout:{title:{text:"Updated"}}}).then(() => true)', 120_000);
  check(await b.eval('sagebrush.notebook.root.querySelector(".sb-plotly-live").data[0].y.join(",") === "7,9"'), "repeated update uses real Plotly.react");
  check(await b.eval('sagebrush.notebook.snapshot().cells[0].outputs[0].data["application/vnd.plotly.v1+json"].data[0].y.join(",") === "7,9"'), "updated figure JSON is saved with its new static image");
  await loadFigure({ data: [{ type: "scatter3d", x: [0, 1], y: [0, 1], z: [0, 1], mode: "lines" }], layout: { title: { text: "Real WebGL" }, scene: { camera: { eye: { x: 1.8, y: 0.6, z: 0.4 } } } } });
  const threeD = await waitFigure();
  check(!threeD.error && threeD.canvases > 0 && !!threeD.png, "WebGL scatter3d renders and exports PNG", { ...threeD, png: !!threeD.png });
  check(threeD.pixels.colors > 30 && threeD.pixels.blue > 10, "WebGL PNG contains plotted color pixels", threeD.pixels);
  writeFileSync(join(out, "scatter3d.png"), Buffer.from(threeD.png, "base64"));
  check(server.requests.filter((r) => PLOTLY_REQUEST.test(r.path)).length === chargedBeforeSecond, "second use does not transfer the entry again");

  // Genuine public plotly.py outputs include the full default template. Keep
  // its supported styles, but never render or save the unused subplot defaults.
  const imported = JSON.parse(readFileSync(new URL("../test/fixtures/plotly/imports-7.1.0.json", import.meta.url), "utf8"));
  for (const row of imported.imports) {
    const importedDoc = { mode: "python", cells: [{ id: "imported", code: "", outputs: [{ output_type: "display_data", data: { [MIME]: row.to_dict, "text/plain": "Imported Plotly figure" }, metadata: { imported: true } }] }] };
    check(await b.eval(`sagebrush.notebook.load(${JSON.stringify(importedDoc)}); !Object.hasOwn(sagebrush.notebook.snapshot().cells[0].outputs[0].data[${JSON.stringify(MIME)}].layout.template.layout,"geo")`), `imported ${row.name} is sanitized in the immediate snapshot`);
    const rendered = await waitFigure();
    check(!rendered.error && !!rendered.png && rendered.pixels.colored > 10 && rendered.modules?.includes(row.name === "line" ? "scatter" : "scatter3d"), `genuine plotly 7.1.0 ${row.name} renders with template defaults`, { pixels: rendered.pixels, modules: rendered.modules });
    check(await b.eval('(() => { const e=sagebrush.notebook.root.querySelector("sb-plotly-output"), saved=sagebrush.notebook.snapshot().cells[0].outputs[0].data["application/vnd.plotly.v1+json"]; return [e.figure,e.querySelector(".sb-plotly-live").layout,saved].every(f => !Object.hasOwn(f.template?.layout ?? f.layout?.template?.layout ?? {},"geo") && !Object.hasOwn(f.template?.data ?? f.layout?.template?.data ?? {},"scattergeo")); })()'), `imported ${row.name} never passes dropped defaults to Plotly or saved output`);
    await b.eval(`sagebrush.notebook.root.querySelector("sb-plotly-output").update(${JSON.stringify(row.to_dict)}).then(() => true)`, 120_000);
    check(await b.eval('!Object.hasOwn(sagebrush.notebook.snapshot().cells[0].outputs[0].data["application/vnd.plotly.v1+json"].layout.template.layout,"geo")'), `imported ${row.name} onFigure saves the validated update`);
    await b.eval(`window.importedExport = null; window.originalImportClick = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function() { if(this.download.endsWith(".ipynb")) fetch(this.href).then(r=>r.json()).then(d=>{window.importedExport=d;}); else originalImportClick.call(this); }; document.querySelector('[data-dl="ipynb"]').click(); true`);
    await b.until('!!window.importedExport');
    check(await b.eval('(() => { const d=importedExport.cells[0].outputs[0].data; return d["image/png"].length > 100 && !Object.hasOwn(d["application/vnd.plotly.v1+json"].layout.template.layout,"geo") && !Object.hasOwn(d["application/vnd.plotly.v1+json"].layout.template.data,"scattergeo"); })()'), `imported ${row.name} notebook download contains sanitized JSON and PNG`);
    await b.eval('HTMLAnchorElement.prototype.click = originalImportClick; true');
  }
  if (process.argv.includes("--imports-only")) break campaign;

  const traces = [
    { type: "scatter", x: [0, 1], y: [1, 2] }, { type: "scattergl", x: [0, 1], y: [1, 2] },
    { type: "bar", x: ["a", "b"], y: [1, 2] }, { type: "histogram", x: [1, 2, 2, 3] },
    { type: "heatmap", z: [[1, 2], [3, 4]] }, { type: "contour", z: [[1, 2], [3, 4]] },
    { type: "surface", z: [[1, 2], [3, 4]] }, { type: "scatter3d", x: [0, 1], y: [0, 1], z: [0, 1] },
    { type: "mesh3d", x: [0, 1, 0], y: [0, 0, 1], z: [0, 0, 0], i: [0], j: [1], k: [2] },
  ];
  for (const trace of traces) {
    await loadFigure({ data: [trace], layout: { scene: { camera: { eye: { x: 1.8, y: 0.6, z: 0.4 } } } } });
    const rendered = await waitFigure();
    check(!rendered.error && rendered.traces?.[0] === trace.type && !!rendered.png && rendered.pixels.colors > 20 && rendered.pixels.colored > 10 && rendered.modules?.includes(trace.type), `${trace.type} draws with the vendored renderer`, { canvas: rendered.canvases, svg: rendered.svg, png: !!rendered.png, pixels:rendered.pixels, modules:rendered.modules });
  }
  await loadFigure({ data: [{ type: "scatter", x: [1, 2], y: [1, 2] }, { type: "bar", x: [1, 2], y: [2, 1], xaxis: "x2", yaxis: "y2" }], layout: { grid: { rows: 1, columns: 2, pattern: "independent" } } });
  await waitFigure();
  check(await b.eval('!!sagebrush.notebook.root.querySelector(".sb-plotly-live")._fullLayout.xaxis2'), "subplots draw both axes");
  const originalPng = await b.eval('sagebrush.notebook.snapshot().cells[0].outputs[0].data["image/png"]');
  // (the browser's own print can't wait: the picture it prints follows a zoom by itself, the notebook's saved one unchanged)
  const still = 'sagebrush.notebook.root.querySelector(".sb-plotly-static").src';
  for (const [what, act] of [["a button's update", 'Plotly.update(p, {opacity:0.4}, {"yaxis.range":[0,3]}, [0])'], ["a zoom", 'Plotly.relayout(p, {"xaxis.range":[1.2,1.4]})'], ["a trace hidden from the legend", 'Plotly.restyle(p, {visible:"legendonly"}, [1])']]) {
    const drawn = await b.eval(still);
    await b.eval(`(() => { const p = sagebrush.notebook.root.querySelector(".sb-plotly-live"); return ${act}.then(() => true); })()`);
    let after = drawn;
    for (let k = 0; k < 100 && after === drawn; k++) { await sleep(100); after = await b.eval(still); }
    check(after !== drawn, `after ${what}, the browser's own print has the view shown`);
    check(originalPng === await b.eval('sagebrush.notebook.snapshot().cells[0].outputs[0].data["image/png"]'), `...and ${what} changes nothing saved`);
  }
  // (a page of figures isn't drawn again for each change of the window's size)
  const before2 = await b.eval(still);
  await b.eval(`(() => { const e = sagebrush.notebook.root.querySelector("sb-plotly-output"); e.style.width = "320px"; return true; })()`);
  await b.until('sagebrush.notebook.root.querySelector(".sb-plotly-live")._fullLayout.width <= 320', 10_000);
  await sleep(1500);
  check(before2 === await b.eval(still), "a change of size alone draws no new picture");
  await b.eval(`(() => { sagebrush.notebook.root.querySelector("sb-plotly-output").style.width = ""; return true; })()`);
  await b.eval('Plotly.relayout(sagebrush.notebook.root.querySelector(".sb-plotly-live"), {"title.text":"Print current view"}).then(() => true)');
  await b.eval('sagebrush.notebook.imagesReady().then(() => true)');
  check(originalPng !== await b.eval('sagebrush.notebook.snapshot().cells[0].outputs[0].data["image/png"]'), "export preparation captures the current relayout rather than a stale image");
  // Exercise the real File -> Notebook download and inspect its saved bytes.
  await b.eval(`window.exportedPlotly = null; window.savedAnchorClick = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function() { if(this.download.endsWith(".ipynb")) { fetch(this.href).then(r=>r.json()).then(d=>{window.exportedPlotly=d;}); } else savedAnchorClick.call(this); }; document.querySelector('[data-dl="ipynb"]').click(); true`);
  await b.until('!!window.exportedPlotly');
  check(await b.eval('exportedPlotly.cells[0].outputs[0].data["image/png"].length > 100 && !!exportedPlotly.cells[0].outputs[0].data["application/vnd.plotly.v1+json"]'), "actual notebook download carries figure JSON and static PNG");
  await b.eval('HTMLAnchorElement.prototype.click = savedAnchorClick; true');
  await b.send("Emulation.setEmulatedMedia", { media: "print" });
  check(await b.eval('getComputedStyle(sagebrush.notebook.root.querySelector(".sb-plotly-live")).display === "none" && getComputedStyle(sagebrush.notebook.root.querySelector(".sb-plotly-static")).display !== "none"'), "print uses the static image and hides interactive DOM");
  await b.send("Emulation.setEmulatedMedia", { media: "screen" });
  await b.eval('window.retiredPlot = sagebrush.notebook.root.querySelector(".sb-plotly-live"); sagebrush.notebook.load({mode:"python",cells:[]}); true');
  check(await b.eval('!retiredPlot._fullLayout && !retiredPlot.isConnected'), "clearing an output purges Plotly and disconnects its DOM");

  // The real facade, not just hand-authored figure JSON.
  const publicDoc = { mode: "python", cells: [{ id: "public", code: "import plotly.express as px\npx.line_3d(x=[0,1], y=[2,3], z=[4,5])", outputs: [] }] };
  await b.eval(`sagebrush.notebook.load(${JSON.stringify(publicDoc)}); sagebrush.notebook.runAll().then(() => true)`, 120_000);
  const facadeTypes = await b.eval('sagebrush.notebook.snapshot().cells[0].outputs.flatMap(o => Object.keys(o.data ?? {}))');
  check(facadeTypes.includes(MIME) && !facadeTypes.includes("application/vnd.sagebrush.scene3d+json"), "public line_3d emits Plotly MIME rather than the legacy scene", facadeTypes);
  if (!facadeTypes.includes(MIME)) throw new Error("line_3d migration contract failed before waiting for a renderer");
  const facade = await waitFigure();
  check(facade.traces?.[0] === "scatter3d" && !!facade.png, "existing public line_3d reaches real Plotly renderer");

  for (const row of [
    { name: "mixed missing coordinates", code: 'import plotly.express as px\nf = px.line_3d(x=[0,None,float("nan"),3,4], y=[0,1,2,3,4], z=[0,1,2,3,4])\nf', x: [0,null,null,3,4] },
    { name: "reassigned public coordinates", code: 'import plotly.express as px\nf = px.line_3d(x=[0,1], y=[0,1], z=[0,1])\nf.data[0].x = [3,4]\nf', x: [3,4] },
  ]) {
    const doc = { mode: "python", cells: [{ id: "coordinate-repair", code: row.code, outputs: [] }] };
    await b.eval(`sagebrush.notebook.load(${JSON.stringify(doc)}); sagebrush.notebook.runAll().then(() => true)`, 120_000);
    const emitted = await b.eval(`sagebrush.notebook.snapshot().cells[0].outputs.some(o => !!o.data?.[${JSON.stringify(MIME)}])`);
    check(emitted, `${row.name} emits public Plotly MIME`);
    if (!emitted) throw new Error(`${row.name} did not emit figure JSON`);
    await waitFigure();
    // Avoid looking along the line itself; require actual colored segment
    // pixels after an off-axis camera and a new export of the current view.
    await b.eval('Plotly.relayout(sagebrush.notebook.root.querySelector(".sb-plotly-live"), {"scene.camera.eye":{x:1.8,y:0.6,z:0.4}}).then(() => true)', 120_000);
    const rendered = await waitFigure();
    // (a coordinate may be plotly's typed array, {dtype, bdata}, as plotly 7.1.0 writes a float64 column with missing
    // values: decoded here, NaN read as the gap it is, so every view is compared by its values)
    const coordinates = await b.eval('(() => { const T={f8:Float64Array,f4:Float32Array,i1:Int8Array,u1:Uint8Array,i2:Int16Array,u2:Uint16Array,i4:Int32Array,u4:Uint32Array}; const values=v=>{ if (v && typeof v==="object" && typeof v.bdata==="string") { const s=atob(v.bdata), b=new Uint8Array(s.length); for (let i=0;i<s.length;i++) b[i]=s.charCodeAt(i); v=new T[v.dtype](b.buffer); } return ArrayBuffer.isView(v) ? Array.from(v, x => Number.isNaN(x) ? null : x) : v; }; const el=sagebrush.notebook.root.querySelector("sb-plotly-output"), p=el.querySelector(".sb-plotly-live"); return {validated:values(el.figure.data[0].x),live:values(p.data[0].x),range:p._fullLayout.scene.xaxis.range,saved:values(sagebrush.notebook.snapshot().cells[0].outputs[0].data["application/vnd.plotly.v1+json"].data[0].x)}; })()');
    check([coordinates.validated, coordinates.live, coordinates.saved].every(x => JSON.stringify(x) === JSON.stringify(row.x)), `${row.name} reaches the live plot and saved JSON with the intended values`, coordinates);
    check(!rendered.error && !!rendered.png && rendered.pixels.colored > 10 && coordinates.range[0] <= 3 && coordinates.range[1] >= 4, `${row.name} renders the remaining segment and exports actual color pixels`, { pixels:rendered.pixels,range:coordinates.range });
    if (rendered.png) writeFileSync(join(out, row.name.replaceAll(" ", "-") + ".png"), Buffer.from(rendered.png, "base64"));
  }

  }
  const beforeOffline = server.requests.length;
  server.setOffline(true);
  await b.send("Page.reload", { ignoreCache: false });
  await b.until("!!window.sagebrush?.notebook?.cells && document.querySelector('#status')?.textContent.startsWith('ready')", 120_000);
  await loadFigure({ data: [{ type: "scatter", x: [1, 2], y: [3, 4] }] });
  const reused = await waitFigure();
  check(!reused.error && !!reused.png, "a cached renderer works after offline reload");
  check(!server.requests.slice(beforeOffline).some((r) => PLOTLY_REQUEST.test(r.path) && r.compressed_body_bytes > 0), "SW cache hit transfers zero new Plotly response BODY bytes");
  save("plotly-offline-reuse.json", { requests: server.requests.slice(beforeOffline), reused: { ...reused, png: !!reused.png }, cdp_events: b.events.slice() });
  // A fresh realm cannot reuse the previous module object. Remove only this build's owned Plotly cache item.
  server.setOffline(false);
  const build = /^const VERSION = "([0-9a-f]+)";/m.exec(readFileSync(join(web, "dist/sw.js"), "utf8"))?.[1];
  if (!build) throw new Error("built service worker has no pinned version");
  const removed = await b.eval(`new Promise((ok, no) => {
    const c = new MessageChannel(), timer = setTimeout(() => no(new Error("offline remove timeout")), 15000);
    c.port1.onmessage = (e) => { clearTimeout(timer); c.port1.close(); ok(e.data); };
    navigator.serviceWorker.controller.postMessage({offline:"remove",build:${JSON.stringify(build)},items:["plotly"]},[c.port2]);
  })`);
  check(!removed.error, "remove the cached renderer through the supported offline API", removed);
  await b.send("Network.clearBrowserCache");
  server.setOffline(true);
  await b.send("Page.reload", { ignoreCache: false });
  await b.until("!!window.sagebrush?.notebook?.cells && document.querySelector('#status')?.textContent.startsWith('ready')", 120_000);
  const beforeUncached = server.requests.length;
  await loadFigure({ data: [{ type: "scatter", x: [0, 1], y: [1, 0] }] });
  await b.until('!!sagebrush.notebook.root.querySelector("sb-plotly-output")');
  const refusal = await b.eval('sagebrush.notebook.root.querySelector("sb-plotly-output").ready.then(() => ({unexpectedSuccess:true}), e => ({error:String(e)}))', 120_000);
  check(!!refusal.error && !refusal.unexpectedSuccess, "uncached offline Plotly explicitly fails", refusal);
  check(await b.eval('sagebrush.notebook.root.querySelector("sb-plotly-output").dataset.error === "true"'), "uncached offline failure is visible rather than a hidden fallback");
  const outgoing = b.events.filter((e) => e.method === "Network.requestWillBeSent" && /^https?:/.test(e.params.request.url)).map((e) => e.params.request.url);
  check(outgoing.every((url) => new URL(url).origin === new URL(server.url).origin), "no renderer, fallback or CDN request leaves the local origin", outgoing.filter((url) => new URL(url).origin !== new URL(server.url).origin));
  save("plotly-offline-uncached-negative.json", { expected_refusal: refusal, requests: server.requests.slice(beforeUncached), cdp_events: b.events.slice() });

  const savedDoc = { mode:"python",cells:[{id:"saved-offline",code:"",n:"9",outputs:[{output_type:"execute_result",execution_count:3,data:{[MIME]:{data:[{type:"scatter",x:[0,1,2],y:[1,3,2]}]},"image/png":twoD.png},metadata:{saved:"retained"}}]}] };
  await b.eval(`sagebrush.notebook.load(${JSON.stringify(savedDoc)});true`);
  const savedRefusal = await b.eval('sagebrush.notebook.root.querySelector("sb-plotly-output").ready.then(()=>({unexpectedSuccess:true}),e=>({error:String(e)}))',120_000);
  check(!!savedRefusal.error && !savedRefusal.unexpectedSuccess,"saved PNG does not conceal an uncached offline renderer refusal",savedRefusal);
  const prepared = await b.eval('sagebrush.notebook.imagesReady().then(()=>true,()=>false)',120_000);
  const fallback = await b.eval('(async()=>{const el=sagebrush.notebook.root.querySelector("sb-plotly-output"),i=el.querySelector("img");if(!i)return null;await i.decode();return {visible:getComputedStyle(i).display!=="none"&&i.naturalWidth>0&&i.naturalHeight>0,src:i.src,output:sagebrush.notebook.snapshot().cells[0].outputs[0],error:el.dataset.error};})()');
  check(prepared && fallback?.visible && fallback.src === "data:image/png;base64,"+twoD.png && fallback.output.execution_count===1 && fallback.error==="true","uncached offline output displays its saved PNG, retains count and allows export preparation",{prepared,visible:fallback?.visible,count:fallback?.output.execution_count});
  await b.eval('window.offlineExport=null;window.offlineClick=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){if(this.download.endsWith(".ipynb"))fetch(this.href).then(r=>r.json()).then(d=>window.offlineExport=d);else offlineClick.call(this);};document.querySelector("[data-dl=ipynb]").click();true');
  await b.until('!!window.offlineExport',15_000);
  check(await b.eval(`(() => {const o=offlineExport.cells[0].outputs[0];return o.execution_count===1 && o.metadata.saved==="retained" && o.data["image/png"]===${JSON.stringify(twoD.png)} && !!o.data[${JSON.stringify(MIME)}];})()`),"actual offline notebook download retains saved PNG, figure JSON, metadata and output count");
  await b.eval('HTMLAnchorElement.prototype.click=offlineClick;true');
  await b.eval('sagebrush.notebook.root.querySelector("sb-plotly-output").update({data:[{type:"scatter",x:[7,8],y:[1,2]}]}).catch(()=>{}).then(()=>true)',120_000);
  check(await b.eval('sagebrush.notebook.imagesReady().then(()=>false,()=>true)',120_000),"editing an offline figure cannot reuse an image of the previous figure");

} catch (e) {
  console.error("Plotly campaign failed after", checks.at(-1)?.name ?? "startup", e);
  check(false, "browser campaign completed", e?.stack ?? String(e));
} finally {
  try {
    server?.setOffline(false);
    const events = b?.events ?? [];
    try { await b?.close(); } finally { await server?.close(); }
    save("plotly-browser-results.json", { evidence_kind: "canonical-local-recipe", local_environment_assumptions:["anonymous share capability is null", "sync capability is unavailable", "cloud release version is null"], checks, failures, browser: b?.version, node: process.version, zlib: process.versions.zlib, compression_policy: "gzip-9 / Z_DEFAULT_STRATEGY for every accepted response", requests: server?.requests ?? [], cdp_events: events, groups: b?.groups });
    save("plotly-chunk-bytes.json", { path: "sagebrush-plotly.js", sha256: sha(entry), raw_bytes: entry.length, gzip9_bytes: gzipSync(entry, { level: 9 }).length, metric: "local built artifact; gzip length is a model until matched to actual server response" });
  } finally {
    // A leaked handle must not keep CI alive after all the steps have finished.
    setTimeout(() => {
      console.error("FAIL Plotly process exit timed out after cleanup", process.getActiveResourcesInfo());
      process.exit(1);
    }, 5000).unref();
    if (arg < 0) rmSync(out, { recursive: true, force: true });
  }
}
for (const c of checks) console.log(`${c.ok ? "ok" : "FAIL"} ${c.name}`);
if (failures.length) process.exitCode = 1;
