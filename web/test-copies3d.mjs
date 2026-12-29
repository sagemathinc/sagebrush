// ci: web-runner order=621 chrome
// node web/test-copies3d.mjs (CHROME=google-chrome). No build or server needed.
import { readFileSync } from "node:fs";
import { CHROME_START_MS, devtoolsPort, launchChrome } from "./test-port.mjs";

const viewer = readFileSync(new URL("./viewer3d.js", import.meta.url), "utf8");
const { checkScene, geometry } = new Function("window", viewer + "\nreturn window.SagebrushViewer3d;")({});
let failed = 0;
function ok(c, what, detail) {
  if (!c) failed++;
  console.log(c ? "ok" : "FAIL", what, c ? "" : JSON.stringify(detail));
}
const floats = (a) => Buffer.from(new Float32Array(a).buffer).toString("base64");
const ints = (a) => Buffer.from(new Uint32Array(a).buffer).toString("base64");
const scene = (...objects) => ({ version: 2, lo: [-1, -1, -1], hi: [1, 1, 1], scale: [1, 1, 1], frame: false, axes: false, objects });
const move = (x, s = 1) => [s, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1];
const color = "#f01010";
const of = { type: "mesh2", color, positions: floats([-.7, -.6, 0, .7, -.6, 0, 0, .7, 0]), indices: ints([0, 1, 2]) };
const copies = { type: "copies", of, matrices: floats(move(0)), colors: ints([0x00ff00]) };
const balls = { type: "balls", positions: floats([0, 0, 0]), radius: .32, color };
const positions = floats([-.6, 0, 0, .6, 0, 0]);
const rods = { type: "rods", positions, pairs: ints([0, 1]), radius: .13, color };
const tube = { type: "tube", positions, radii: floats([.08, .24]), sides: 16, color };
const valid = [copies, balls, rods, tube];
for (const o of valid) {
  const why = checkScene(scene(o));
  ok(why === null, o.type + " accepted", why);
}
for (
  const [o, change] of [
    [copies, { of: copies }],
    [copies, { matrices: floats(move(0, 0)) }],
    [copies, { matrices: floats(move(0, 1e-42)) }],
    [copies, { matrices: floats(move(0, NaN)) }],
    [copies, { matrices: floats(move(1e8)) }],
    [copies, { matrices: floats(move(0).with(3, .1)) }],
    [copies, { of: { ...of, indices: ints([0, 1, 3]) } }],
    [copies, { matrices: floats([1, 2]) }],
    [copies, { colors: ints([0, 1]) }],
    [balls, { colors: ints([0x1000000]) }],
    [balls, { material: "ice" }],
    [balls, { radius: 3 }],
    [balls, { opacity: -1 }],
    [rods, { pairs: ints([1, 1]) }],
    [rods, { pairs: ints([0, 2]) }],
    [tube, { sides: 33 }],
    [tube, { sides: 2.5 }],
    [tube, { radii: floats([.1]) }],
    [tube, { radii: floats([0, 1]) }],
    [tube, { positions: floats([0, 0, 0, 0, 0, 0]) }],
  ]
) ok(!!checkScene(scene({ ...o, ...change })), o.type + " refuses bad " + Object.keys(change)[0]);
const many = { ...balls, positions: floats(300000) };
ok(checkScene(scene(many)) === null, "100,000 balls, exactly ten million triangles");
ok(/100000/.test(checkScene(scene(many, rods))), "copy count spans objects");
const repeated = {
  ...copies,
  colors: null,
  of: { ...of, indices: ints(3 * 1001) },
  matrices: floats(Array(10000).fill(move(0)).flat()),
};
ok(/10000000/.test(checkScene(scene(repeated))), "instances times triangles, checked before building");
ok(
  /vertices/.test(checkScene(scene({ ...tube, positions: floats(3 * 50000), radii: floats(new Float32Array(50000).fill(.01)) }))),
  "joint and segment vertices charged before expansion",
);
if (!failed) {
  const g = geometry(scene(many));
  ok(
    g.batches.length === 1 && g.batches[0].pos.length === 52 * 3 && g.batches[0].matrices.length === 16 * 100000,
    "one indexed sphere shared by all copies",
  );
}
const chrome = launchChrome("sb-copies-", [
  "--headless",
  "--no-sandbox",
  "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader",
  "--remote-debugging-port=0",
  "about:blank",
]);
try {
  const port = await devtoolsPort(chrome.profile, CHROME_START_MS, { child: chrome.chrome });
  const tabs = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const ws = new WebSocket(tabs.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  const test = async (scenes) => {
    const results = [];
    for (const s of scenes) {
      const el = document.body.appendChild(document.createElement("div"));
      el.style.width = "360px";
      window.SagebrushViewer3d.mount(el, s);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const canvas = el.querySelector("canvas");
      if (!canvas?.sagebrush) {
        results.push({ error: el.innerText });
        continue;
      }
      const gl = canvas.getContext("webgl2"), pixel = new Uint8Array(4);
      gl.readPixels(canvas.width / 2, canvas.height / 2, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      const hit = canvas.sagebrush.pick(canvas.clientWidth / 2, canvas.clientHeight / 2);
      results.push({ pixel: [...pixel], hit, error: gl.getError() });
    }
    return results;
  };
  const cases = [
    copies,
    balls,
    rods,
    tube,
    { ...balls, material: "metal" },
    { ...balls, material: "film" },
    { ...balls, material: "porcelain" },
    { ...balls, material: "glass" },
    { ...balls, opacity: .5, positions: floats([0, 0, 0, .01, .01, .01]) },
    { ...balls, opacity: .5, positions: floats([0, 0, 0, 0, 0, 0]) },
  ];
  const expression = viewer + "\n(" + test + ")(" + JSON.stringify(cases.map((o) => scene(o))) + ")";
  const result = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("Chrome did not reply")), 30000);
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id === 1) {
        clearTimeout(timer);
        resolve(m.result);
      }
    };
    ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
  });
  ws.close();
  if (result.exceptionDetails) throw Error(result.exceptionDetails.exception.description);
  const r = result.result.value;
  r.forEach(({ pixel, hit, error }, i) =>
    ok(!error && hit?.every(Number.isFinite) && pixel[3] > 0, "draw and pick " + (cases[i].material || cases[i].type), r[i])
  );
  ok(r[0].pixel?.[1] > r[0].pixel?.[0], "per-copy green overrides red", r[0]);
  ok(Math.abs(r.at(-2).pixel?.[3] - 128) < 3, "two translucent balls show only the front layer", r.at(-2));
  ok(Math.abs(r.at(-1).pixel?.[3] - 128) < 3, "coincident translucent balls blend just once", r.at(-1));
} finally {
  await chrome.close();
}
console.log(failed ? failed + " FAILED" : "all passed");
process.exitCode = failed ? 1 : 0;
