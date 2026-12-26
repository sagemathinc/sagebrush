// ci: web-sync.10 order=51 chrome
// An open model's Python with My files at /cloud (web/agents/om/py-cloud.ts, py-tools.ts, web/worker.ts {liveRoots}), end to
// end: the built Agents page with My files on, in headless Chromiums of one account, the real /api/cloud/v1 in Miniflare,
// Sagebrush's own Python, and a stand-in for a model's API on this machine that calls run_python with the test's code:
//   - it opens a file another device made, below /cloud and by its address, lists and globs, and imports none of it;
//   - what it writes there is in My files, with the chat's model as who it's by, and on the other device;
//   - what the person doesn't let the chat use, Python doesn't have either, from the next run.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=chromium node web/cloud/sync/test-my-files-python.mjs
import { createServer } from "node:http";
import { checks, PLACE, rig } from "./my-files-rig.mjs";

const A = "a9f1a9f1-0005-4a9f-8a9f-a9f1a9f1b005", J = JSON.stringify, KEY = "sk-or-v1-" + "fedcba9876543210".repeat(4);
const { ok, done } = checks();

// ---- the model: each message's code is run, and its answer given back
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*, authorization", "access-control-allow-methods": "*" };
const CATALOGUE = { data: [{ id: "tiny/agent-1b", name: "Tiny: Agent 1B", context_length: 32768, pricing: { prompt: "0.00000002", completion: "0.00000004" }, supported_parameters: ["tools", "stop"], is_open_weight: true, created: 1766000000 }] };
const chunk = (delta, finish = null) => `data: ${J({ id: "sb", object: "chat.completion.chunk", model: "stand-in", choices: [{ index: 0, delta, finish_reason: finish }], usage: { prompt_tokens: 40, completion_tokens: 5 } })}\n\n`;
const textOf = (m) => (typeof m?.content === "string" ? m.content : (m?.content ?? []).map((c) => c.text ?? "").join(""));
let code = "", answers = [], last = null;
const stub = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    if (req.method === "OPTIONS") return res.writeHead(204, { ...CORS, "access-control-allow-headers": req.headers["access-control-request-headers"] ?? "*" }).end();
    const json = (v) => res.writeHead(200, { ...CORS, "content-type": "application/json" }).end(J(v));
    if (req.url === "/api/v1/models") return json(CATALOGUE);
    if (req.url === "/api/v1/key") return json({ data: { limit: 2, limit_remaining: 1.5, usage: 0.5 } });
    if (req.url !== "/api/v1/chat/completions") return res.writeHead(404, CORS).end();
    last = JSON.parse(body);
    const msgs = last.messages, tool = msgs.at(-1).role === "tool";
    if (tool) answers.push(textOf(msgs.at(-1)));
    res.writeHead(200, { ...CORS, "content-type": "text/event-stream" });
    if (!tool) res.write(chunk({ role: "assistant", content: null, tool_calls: [{ index: 0, id: `c${answers.length}`, type: "function", function: { name: "run_python", arguments: J({ code }) } }] })), res.write(chunk({}, "tool_calls"));
    else res.write(chunk({ role: "assistant", content: `run ${answers.length} answered` })), res.write(chunk({}, "stop"));
    res.end("data: [DONE]\n\n");
  });
});
await new Promise((r) => stub.listen(0, "127.0.0.1", r));

try {
  const r = await rig({ account: A, n: 2, built: true });
  try {
    const W = "window.__pageFiles.w", [a, b] = [await r.tab(0), await r.tab(1)];
    const put = (P, p, t) => P.ev(`${W}.putFile(${J(p)}, new TextEncoder().encode(${J(t)})).then(() => true)`);
    const has = (P, p, t) => P.until(`${W}.read(${J(p)}).then((r) => new TextDecoder().decode(r.content) === ${J(t)}, () => false)`, 30000);
    await put(a, "/data/points.csv", "x,y\n1,2\n3,4\n");
    await has(b, "/data/points.csv", "x,y\n1,2\n3,4\n");
    ok(await b.ev(`crossOriginIsolated`), "the page is cross-origin isolated, as the site serves it");

    // ---- the chat's model, chosen as a person does
    await b.ev(`(localStorage.setItem("sb-open-model-openrouter", ${J(`http://127.0.0.1:${stub.address().port}/api/v1`)}), localStorage.setItem("sb-open-model-keys-v1", ${J(J({ openrouter: KEY }))}), true)`);
    const press = async (sel) => { await b.until(`!!document.querySelector(${J(sel)}) && !document.querySelector(${J(sel)}).disabled`, 20000); await b.ev(`(document.querySelector(${J(sel)}).click(), true)`); };
    await b.ev(`(document.getElementById("who").click(), true)`);
    await press("#who-info .om-who-use"); await press('.om-dlg .om-item[data-id="tiny/agent-1b"]'); await press(".om-dlg .om-use");
    await b.until(`!document.querySelector(".om-dlg") && /Agent 1B/.test(document.getElementById("who").textContent)`);
    /** The person sends a message, whose answer runs `py`: what the model was told of the run. */
    const run = async (py) => {
      code = py;
      const n = answers.length + 1;
      // (the composer is drawn anew as an answer ends)
      await b.until(`!!document.querySelector("#editor textarea, #editor .mb-block")`);
      if (!(await b.ev(`!!document.querySelector("#editor textarea")`))) {
        const [x, y] = await b.ev(`(() => { const r = document.querySelector("#editor .mb-block").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
        for (const type of ["mousePressed", "mouseReleased"]) await b.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
        await b.until(`!!document.querySelector("#editor textarea")`);
      }
      await b.ev(`document.querySelector("#editor textarea").focus()`);
      await b.send("Input.insertText", { text: `run number ${n}` });
      for (const type of ["keyDown", "keyUp"]) await b.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", modifiers: 8, windowsVirtualKeyCode: 13 });
      await b.until(`document.getElementById("log").innerText.includes("run ${n} answered") && document.querySelector("#stop").hidden`, 120000);
      return answers[n - 1];
    };

    let t = await run(`import os, glob\nprint(open("/cloud/My files/data/points.csv").read())\nprint(open("browser:/data/points.csv").readline().strip())\nprint(os.listdir("/cloud"), os.path.getsize("/cloud/My files/data/points.csv"), glob.glob("/cloud/My files/data/*.csv"))\nimport numpy as np\nprint(np.loadtxt("/cloud/My files/data/points.csv", delimiter=",", skiprows=1).sum())`);
    ok(t.includes("x,y\n1,2\n3,4\n\nx,y\n") && t.includes("['My files'] 12 ['/cloud/My files/data/points.csv']") && /^10\.0$/m.test(t), "Python opens a file of My files another device made, by its path and its address; lists, globs, numpy", t);
    const doc = last.tools.find((x) => x.function.name === "run_python").function.description;
    ok(/\/cloud\/My files\//.test(doc) && /browser:\/x\.csv is \/cloud\/My files\/x\.csv/.test(textOf(last.messages.find((m) => m.role === "system"))), "the model is told so", doc);

    t = await run(`import csv\nwith open("/cloud/My files/data/points.csv", "a") as f:\n    csv.writer(f, lineterminator="\\n").writerow([5, 6])\nimport os\nos.makedirs("/cloud/My files/results/one", exist_ok=True)\nwith open("/cloud/My files/results/one/sum.txt", "w") as f:\n    for i in range(20): f.write(str(i) + "\\n")\ntry:\n    os.remove("/cloud/My files/data/points.csv")\nexcept PermissionError as e:\n    print("refused:", e)\nprint(open("/cloud/My files/data/points.csv").read().count("\\n"))`);
    const sum = Array.from({ length: 20 }, (_, i) => i + "\n").join("");
    ok(/refused: /.test(t) && /^4$/m.test(t) && /\[saved: [^\]]*browser:\/data\/points\.csv/.test(t) && /browser:\/results\/one\/sum\.txt/.test(t), "it adds to a file and makes one in a new folder: saved, and said; what was there isn't removed", t);
    await has(b, "/data/points.csv", "x,y\n1,2\n3,4\n5,6\n"); await has(b, "/results/one/sum.txt", sum);
    await has(a, "/data/points.csv", "x,y\n1,2\n3,4\n5,6\n"); await has(a, "/results/one/sum.txt", sum);
    ok((await a.ev(`(${PLACE}).line`)) === "saved", "…and on the other device");

    // ---- the person turns this chat's use of the files to reading, then off
    const chat = await b.ev(`document.querySelector("#threads .thread.on").dataset.thread`), may = (l) => b.ev(`(localStorage.setItem("sb-may-use:" + ${J(chat)}, ${J(J({ at: { browser: l } }))}), true)`);
    await may("read");
    t = await run(`print(len(open("/cloud/My files/results/one/sum.txt").read()))\nopen("/cloud/My files/results/one/sum.txt", "w")`);
    ok(t.includes(` ${sum.length}\n`) && /PermissionError/.test(t) && /may read files there, not change them/.test(t), "read only for the chat: read, and not written", t);
    await may("off");
    t = await run(`import os\nprint(os.listdir("/cloud"), os.path.exists("/cloud/My files/data/points.csv"))\nopen("/cloud/My files/data/points.csv")`);
    ok(/\[\] False\n/.test(t) && /PermissionError/.test(t) && !/5,6/.test(t), "off for the chat: nothing is there", t);
    await has(b, "/results/one/sum.txt", sum);
  } finally { await r.close(); }
} catch (e) {
  console.error(e);
  ok(false, "the run threw: " + String(e?.message ?? e).slice(0, 300) + " " + J(answers.at(-1) ?? "").slice(0, 600));
}
stub.closeAllConnections();
stub.close();
done();
