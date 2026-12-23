import { transfers } from "./transfers.mjs";
import { startChrome, startSite } from "../../web/agent-flows/harness.mjs";
import { allowFiles } from "../../web/test-allow.mjs";

// These two functions run in the real notebook page via DevTools.
async function prepare(row) {
  const w = window.sagebrush.workspace, folder = "/" + row.id;
  await w.mkdir(folder);
  for (const [name, text] of Object.entries(row.files ?? {}))
    await w.create(folder + "/" + name, { content: new TextEncoder().encode(text) });
  const cells = row.code.map((code, i) => ({ id: "c" + i, code }));
  const file = await w.create(folder + "/" + row.id + ".ipynb", { content: { name: row.id, mode: "python", cells } });
  return file.ref;
}

export async function runNotebook(row) {
  const { notebook: nb, workspace } = window.sagebrush;
  // Explicit, sequential runs, like Jupyter. Include language selection in first output.
  nb.setReactive(false);
  let start = performance.now(), ready;
  if (row.category === "perf") nb.kernel.on("ready", runtime => {
    if (runtime === "pyodide") ready = performance.now();
  });
  nb.setMode("cpython");
  const cells = [], elapsed_ms = [];
  let stop, first, interrupted = false;
  async function image(data) {
    let bmp;
    try {
      const bytes = typeof data === "string" ? Uint8Array.fromBase64(data) : data;
      bmp = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    } catch (e) {
      // Bad base64 or undecodable pixels are notebook output. Let failures
      // of the capture machinery propagate to the row-level handler.
      if (e.name === "SyntaxError" || e.name === "InvalidStateError") return { invalid: "undecodable PNG" };
      throw e;
    }
    const { width, height } = bmp, ctx = new OffscreenCanvas(width, height).getContext("2d");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bmp, 0, 0);
    bmp.close();
    const pixels = ctx.getImageData(0, 0, width, height).data;
    if (row.id === "scatter") {
      // Solid marker interiors in the left, middle and right thirds of the
      // native plot. Ignore antialiased edges and exact pixel positions.
      const colors = [[255, 0, 0], [0, 128, 0], [0, 0, 255]];
      for (const [third, [r, g, b]] of colors.entries()) {
        const found = pixels.some((v, i) => i % 4 === 0 && v === r && pixels[i + 1] === g &&
          pixels[i + 2] === b && Math.floor(3 * ((i / 4) % width) / width) === third);
        if (!found) return { invalid: "missing scatter marker" };
      }
    }
    return { width, height, nonblank: pixels.some((v, i) => v !== pixels[i % 4]) };
  }
  for (const [i, code] of row.code.entries()) {
    if (i === 1 && (row.restart || row.warm)) {
      first = undefined;
      start = performance.now();
      if (row.restart) {
        ready = undefined;
        nb.kernel.restart();
      }
    }
    const cell = nb.cells()[i];
    if (cell.ta.value !== code || nb.mode !== "cpython") throw Error("Wrong notebook or language");
    const observer = new MutationObserver(() => {
      if (cell.out.textContent || cell.out.querySelector("img")) first ??= performance.now();
      if (row.stop && !stop && cell.out.textContent.includes("running")) {
        stop = setTimeout(() => {
          stopAt = performance.now();
          document.querySelector("#stop").click();
        }, 250);
      }
    });
    let stopAt;
    observer.observe(cell.out, { childList: true, characterData: true, subtree: true });
    const before = performance.now();
    const result = await nb.run(cell);
    elapsed_ms.push(performance.now() - (stopAt ?? before));
    observer.disconnect();
    clearTimeout(stop);
    interrupted = !!result?.interrupted && stopAt !== undefined;
    const out = [];
    for (const o of nb.snapshot().cells[i].outputs) {
      if (o.output_type === "stream") out.push({ [o.name]: o.text });
      else if (o.output_type === "error") out.push({ error: o.ename, message: o.evalue });
      else if (o.data && "image/png" in o.data) out.push({ image: await image(o.data["image/png"]) });
      else out.push(o.data);
    }
    if (!result?.ok || result.interrupted) {
      const text = out.at(-1)?.stderr;
      const last = text?.trimEnd().split("\n").at(-1);
      const match = last?.match(/^(?:[\w.]+\.)?(\w+)(?:: (.*))?$/);
      if (match) {
        // The notebook coalesces stderr with the traceback. Stop can emit
        // just the exception line. Keep even a partial line before the trace.
        const trace = text.search(/Traceback \(most recent call last\):\r?\n/);
        const stderr = text.slice(0, trace < 0 ? text.lastIndexOf(last) : trace);
        out.pop();
        if (stderr) out.push({ stderr });
        out.push({ error: match[1], message: match[2] ?? "" });
      } else if (!out.at(-1)?.error) out.push({ error: "RunFailed" });
    }
    cells.push(out);
    if (!result?.ok || result.interrupted) break;
  }
  const writes = {};
  for (const name of row.writes ?? []) {
    const path = "/" + row.id + "/" + name;
    if (!await workspace.stat(path)) { writes[name] = null; continue; }
    const { content } = await workspace.read(path);
    const bytes = typeof content === "string" ? new TextEncoder().encode(content) : content;
    writes[name] = name.endsWith(".png") ? await image(bytes)
      : new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)).toHex();
  }
  const ms = n => Math.round(n * 1000) / 1000;
  return { cells, writes, elapsed_ms: elapsed_ms.map(ms), first_ms: first == null ? null : ms(first - start),
    ...(row.category === "perf" && !row.warm ? { ready_ms: ready == null ? null : ms(ready - start) } : {}),
    ...(row.stop ? { interrupted } : {}) };
}

export async function measure(corpus, visit) {
  const site = await startSite();
  let page, meter;
  try {
    page = await startChrome();
    const { ev, send, navigate, until } = page;
    const url = site.origin + "/?fallback-runtimes";
    const ready = "window.sagebrush?.kernel?.ready && !!sagebrush.workspace";
    if (!await navigate(url) || !await until(ready)) throw Error("Notebook unavailable");
    const refs = await ev(`(async () => {
      const refs = {};
      for (const row of ${JSON.stringify(corpus)}) refs[row.id] = await (${prepare})(row);
      return refs;
    })()`, 60000);
    await send("Network.enable");
    await send("Network.setBypassServiceWorker", { bypass: true });
    await send("Network.clearBrowserCache");
    // The first two fresh pages share a new profile. Let the first fill the HTTP cache.
    const cold = r => r.category === "cold-start";
    const perf = corpus.filter(r => r.category === "perf");
    const downloads = perf.filter(r => r.budget_bytes != null);
    for (const row of [...corpus.filter(cold), ...perf, ...corpus.filter(r => !cold(r) && r.category !== "perf")]) {
      let actual;
      try {
        if (row === downloads[0]) await send("Network.clearBrowserCache");
        if (!await navigate(url + "&nb=" + encodeURIComponent(refs[row.id])) ||
            !await until(ready + " && document.querySelector('#nbname').value === " + JSON.stringify(row.id)))
          throw Error("Notebook unavailable");
        // Attach after navigation so workers leaving the previous page cannot
        // invalidate this sample as their DevTools sessions disappear.
        if (row.budget_bytes != null) meter = await transfers(page.cdp);
        if (row.writes) await allowFiles(send, ev);
        actual = await ev(`(${runNotebook})(${JSON.stringify(row)})`, row.stop || row.warm ? 30000 : 120000);
        if (row.budget_bytes != null) actual.bytes = meter.read();
      } catch (e) {
        console.error(row.id, e.message);
        actual = { issue: e.message.includes("no answer") ? "timeout" : "notebook setup or capture failed" };
      }
      meter?.close();
      meter = null;
      visit(row, actual);
    }
    return (await send("Browser.getVersion")).result.product;
  } finally {
    meter?.close();
    site.close();
    await page?.close();
  }
}
