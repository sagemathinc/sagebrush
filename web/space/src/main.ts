// A space in 3D (/space/): a board you can walk through. Loads a foo.space.json (format.md); objects keep the positions
// written in it, and only those without one are placed (layout.js). What an object shows depends on how near it is
// (semantic zoom): far, a block in its group's color under the group's landmark label; nearer, its title; near, its
// face (title and first lines). A click shows its sharp text in an overlay; the search panel finds any text and goes
// there; Back returns; Float and Ground show it in the air or on the ground.
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
// (notes: the site's own Markdown, web/markdown.ts: raw HTML limited to formatting, no pictures from other sites, and
//  math marked for KaTeX; a space is the agent's or anyone's text, shown on the site's origin)
import { render as markdown } from "../../markdown.ts";
import { decorateSky } from "./scenery.ts";
import { layout } from "./layout.ts";
import { texToText } from "./tex.ts";
import { drawCode, editor, codeRuns } from "./code.ts";
import { run, sceneObject, SCENE } from "./run.ts";
import { focusLights, linkInk, standShadows } from "./effects.ts";
import { qualityControl, soundControl } from "./preferences.ts";
import { waypoint } from "./waypoint.ts";
import { navigation } from "./navigation.ts";
import { sizeOf } from "./sizes.ts";
import { theme as siteTheme, THEME_KEY } from "../../workspace/theme.ts";
import { treeRoom, resolveImport } from "./treeroom.ts";
import { checkSpace, readText, readable, sameSite, utf8Bytes, validRunTime, ROOM_TEXT, LIMITS } from "./read.ts";
import { clearOutput, editSpace, hasOutput } from "./edit.ts";
import { createAgent } from "./agent.ts";
import { startDemoAgent } from "./demo-agent.ts";
import { conversation, type AgentSession } from "./session.ts";
import { sceneTools } from "./space-tools.ts";
import { hostWriter, readOwn, type Own, type WriteSpace } from "./files.ts";
import { travel } from "./travel.ts";
import { mathObjects, seconds } from "./math.ts";
import { textures } from "./textures.ts";
import { preset, defaults } from "./patterns.ts";
import { EDIT, keepEdit } from "./keep.ts";
import { LOOK, NOT_RUN } from "./look.ts";
import { supported as xrSupported } from "../../xr-input.js";
import { groundPlan, placedOnGround, moundFor, supportAt as blockAt, EYE, SIGN, STEP } from "./ground.ts";
// (the languages whose files are entered: by their names; each parser loaded the first time one of its files is)
const CODE = { py: "python", sage: "python", js: "js", mjs: "js", cjs: "js", jsx: "js", ts: "js", mts: "js", cts: "js", tsx: "js" };
const codeOf = (p) => CODE[/\.([a-z]+)$/i.exec(String(p))?.[1]?.toLowerCase()] ?? null;
// (a file's room by its language; at most ROOM_TEXT bytes of text (UTF-8) are parsed, so a long file's parse can't hold
//  the page)
async function codeRoom(text, path, scope = null, lang = null) {
  if (utf8Bytes(text) > ROOM_TEXT) throw new Error("it's too long to enter here");
  const k = codeOf(path) ?? (lang === "sage" || lang === "python" ? "python" : null);
  if (k === "js") { const { jsRoom } = await import("./jsroom.ts"); return checkSpace(jsRoom(text, { path, scope })); }
  const { pythonRoom } = await import("./pyroom.ts");
  return checkSpace(pythonRoom(text, { path, sage: /\.sage$/.test(path) || lang === "sage", scope: scope?.[0] ?? null }));
}
// The viewer's own root (its page's one [data-space3d] element) and its parts, each found once inside the root by its
// name (data-c): nothing is looked up in the rest of the document, so another page's #dims or #status is never ours.
const root = document.querySelector<HTMLElement>("[data-space3d]");
if (!root) throw new Error("the 3D view needs its root element ([data-space3d])");
const part = <T extends HTMLElement = HTMLElement>(name: string): T => {
  const el = root.querySelector<T>(`[data-c="${name}"]`);
  if (!el) throw new Error(`the 3D view's page lacks its part "${name}"`);
  return el;
};
const ui = {
  view: part("view"), panel: part("panel"), title: part("title"), back: part<HTMLButtonElement>("back"), fwd: part<HTMLButtonElement>("fwd"),
  home: part<HTMLButtonElement>("home"), move: part<HTMLButtonElement>("move"), dims: part<HTMLButtonElement>("dims"), fs: part<HTMLButtonElement>("fs"), vr: part<HTMLButtonElement>("vr"), ar: part<HTMLButtonElement>("ar"),
  runall: part<HTMLButtonElement>("runall"), theme: part<HTMLButtonElement>("theme"), quality: part<HTMLSelectElement>("quality"), fold: part<HTMLButtonElement>("fold"), helpbtn: part<HTMLButtonElement>("helpbtn"),
  space: part<HTMLSelectElement>("space"), tour: part<HTMLSelectElement>("tour"), q: part<HTMLInputElement>("q"), results: part<HTMLUListElement>("results"),
  aim: part("aim"), target: part("target"), openkey: part("openkey"), keys: part("keys"),
  settings: part<HTMLDetailsElement>("settings"), walkhint: part("walkhint"), invert: part<HTMLInputElement>("invert"),
  hover: part("hover"), status: part("status"), overlay: part("overlay"), tourpill: part("tourpill"), fade: part("fade"), helpcard: part("helpcard"),
};

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// ---------------------------------------------------------------- the scene
// (alpha: in AR the room shows where the space has no background)
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
// (Auto gone flat for speed: the same redraw as choosing a quality, and a line saying why)
const quality = qualityControl(ui.quality, renderer, () => {
  paintGround();
  layers?.quality();
  autoLow.hidden = !quality.flat();
});
const autoLow = part("autolow");
const lowLook = () => ui.quality.value === "low" || quality.flat();
const chime = soundControl(part<HTMLButtonElement>("sound"));
renderer.setSize(innerWidth, innerHeight);
const canvas = renderer.domElement;
canvas.tabIndex = 0;
canvas.setAttribute("aria-label", "3D view. Press Enter for mouse look, Escape to release.");
ui.view.appendChild(canvas);
const scene = new THREE.Scene();
// the theme: light (a white space), or dark; Auto follows the site's setting (workspace/theme.ts), and that the system
const THEMES = {
  light: { bg: 0xffefe4, edge: 0x2762bc, edgeOpacity: 0.75, label: "rgba(255, 255, 255, 0.85)", labelFg: "#1f2328", code: "#f6f8fa", plot: "#eef1f5",
    fg: "#1f2328", fileL: 0.86, sideL: 0.72, out: "#dff3e6", outFg: "#116329" },
  dark: { bg: 0x393456, edge: 0x59e1ff, edgeOpacity: 0.75, label: "rgba(14, 17, 22, 0.55)", labelFg: "#f0f4fa", code: "#1d2330", plot: "#20262f",
    fg: "#e8eef7", fileL: 0.25, sideL: 0.3, out: "#0b3d2a", outFg: "#9ff0c1" },
};
const darkQuery = matchMedia("(prefers-color-scheme: dark)");
let themeSetting = (() => { try { const v = localStorage.getItem("space3d:theme"); return ["light", "dark"].includes(v) ? v : "auto"; } catch { return "auto"; } })();
const siteDark = () => { const t = siteTheme(); return t === "system" ? darkQuery.matches : t === "dark"; };
const themeName = () => (themeSetting === "auto" ? (siteDark() ? "dark" : "light") : themeSetting);
let T = THEMES[themeName()];
root.dataset.theme = themeName();
const background = new THREE.Color(T.bg), fog = new THREE.Fog(T.bg, 60, 400);
scene.background = background;
scene.fog = fog;
const WALK_FOV = 55;
const camera = new THREE.PerspectiveCamera(WALK_FOV, innerWidth / innerHeight, 0.1, 5000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.screenSpacePanning = true;
scene.add(new THREE.AmbientLight(0xffffff, 0.75));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(26, 60, 22);
scene.add(sun);
const shadows = standShadows(scene, sun), focus = focusLights(), ink = linkInk();
addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// ---------------------------------------------------------------- the ground
// A floor below everything, a little under the lowest object, reaching to the horizon (the fog fades it): something to
// stand on, which a person needs in a headset (src/xr.js walks on it and teleports along it), and a horizon on the screen.
const ground = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial());
ground.name = "ground";
ground.renderOrder = -1;
scene.add(ground);
// Inside a distant sphere, so looking around moves the sky but walking never gets you closer to it.
const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24),
  new THREE.MeshBasicMaterial({ side: THREE.BackSide, fog: false, depthWrite: false }));
sky.visible = false;
sky.name = "sky";
sky.renderOrder = 2;
scene.add(sky);
let math: ReturnType<typeof mathObjects>;
let layers: ReturnType<typeof textures>;
const patternsPanel = part<HTMLDetailsElement>("patterns");
const skyStyle = decorateSky(sky.material);
function paintGround() {
  const dark = themeName() === "dark";
  ground.material.color.set(ground.material.map ? (dark ? 0xbac9ef : 0xffffff) : (dark ? 0x171d26 : 0xe2e7ee));
  skyStyle(dark, T.bg);
}
let floorY = -10;
// (the floor: on the ground (ground.js), at 0; floating, under the lowest object of the space, by 1.5 units at least;
//  centred under it)
function placeGround() {
  if (!space || !positions) return;
  let lo = Infinity, cx = 0, cz = 0;
  space.nodes.forEach((n, i) => { const [, h] = sizeOf(n); lo = Math.min(lo, positions[3 * i + 1] - h / 2); cx += positions[3 * i]; cz += positions[3 * i + 2]; });
  if (!Number.isFinite(lo)) lo = 0;
  floorY = onGround() ? 0 : lo - 1.5;
  ground.position.set(cx / Math.max(1, space.nodes.length), floorY, cz / Math.max(1, space.nodes.length));
}
// On the ground (the default) or floating, as before: the Float / Ground button; a space can ask to float
// (`layout: "floating"`), a space of 3D plots, say, which are seen from all sides.
let groundPref = (() => { try { return localStorage.getItem("space3d:layout") !== "float"; } catch { return true; } })();
const onGround = () => editing.active || (groundPref && space?.layout !== "floating");
// (the ground's shape: a room's terraces and stairs, the mounds under objects placed high, and their slopes; blocks of
//  floor and ramps, a mesh of each)
let blocks = [], terraces = null;
const terraceMat = new THREE.MeshStandardMaterial({ roughness: 0.95 });
function paintTerraces() { terraceMat.color.set(T.fg !== "#1f2328" ? 0x232c38 : 0xd3dae4); }
// (a ramp's shape: a unit block whose top falls from 1 at its back (-z) to 0 at its front (+z))
const WEDGE = (() => {
  const g = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), a = g.attributes.position;
  for (let k = 0; k < a.count; k++) if (a.getY(k) > 0.5) a.setY(k, 0.5 - a.getZ(k));
  g.computeVertexNormals();
  return g;
})();
function buildTerraces() {
  if (terraces) { scene.remove(terraces); for (const m of terraces.children) m.dispose(); terraces = null; }
  if (!blocks.length) return;
  terraces = new THREE.Group();
  terraces.name = "terraces";
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  for (const ramp of [false, true]) {
    const bs = blocks.filter((b) => !!b.ramp === ramp);
    if (!bs.length) continue;
    const mesh = new THREE.InstancedMesh(ramp ? WEDGE : UNIT_BOX, terraceMat, bs.length);
    bs.forEach((b, k) => mesh.setMatrixAt(k, m.compose(v.set((b.x0 + b.x1) / 2, ramp ? 0 : b.y / 2, (b.z0 + b.z1) / 2), q, sc.set(b.x1 - b.x0, b.y, b.z1 - b.z0))));
    mesh.computeBoundingSphere();
    terraces.add(mesh);
  }
  terraces.visible = onGround();
  scene.add(terraces);
}
// (how high the ground is where you are: a terrace, a mound, or the floor)
const groundAt = (x, z) => (onGround() && terraces?.visible ? blockAt(blocks, x, z, floorY) : floorY);
// (what you can stand on, and point at to go to: the floor, and the terraces)
const walkable = () => (terraces?.visible ? [ground, ...terraces.children] : [ground]);

// ---------------------------------------------------------------- objects
const hue = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return (h % 360) / 360; };
const groupColor = (nd) => new THREE.Color().setHSL(hue(nd.group ?? nd.kind), 0.5, 0.45);

function canvasFor(nd, px) {
  const [w, h] = sizeOf(nd);
  const c = document.createElement("canvas");
  c.width = Math.round(w * px); c.height = Math.round(h * px);
  return c;
}
const bgOf = (nd) => nd.kind === "note" ? "#f4ecd8" : nd.kind === "code" ? T.code : nd.kind === "plot3d" ? T.plot : "#" + new THREE.Color().setHSL(hue(nd.group ?? nd.kind), 0.45, T.fileL).getHexString();
const fgOf = (nd) => nd.kind === "note" ? "#2b2a26" : T.fg;
const summaryBand = () => (T.fg === "#1f2328" ? "rgba(31, 111, 235, 0.10)" : "rgba(88, 166, 255, 0.16)");
const sideColor = (nd) => new THREE.Color().setHSL(hue(nd.group ?? nd.kind), 0.35, nd.kind === "note" ? 0.75 : T.sideL);
// (a title as drawn on a face: its math as text, texToText; the drawer typesets it)
const shortTitle = (nd) => (nd.kind === "file" ? nd.title.split("/").pop() : nd.kind === "dir" || ROOM_KINDS.has(nd.kind) ? String(nd.title) : texToText(nd.title));
// (the objects of a room, read from a parse: their titles are code, never math)
const ROOM_KINDS = new Set(["fn", "class", "block", "import"]);
function texture(c) {
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
function wrap(g, text, maxW) {
  const words = String(text).split(/\s+/), lines = [];
  let line = "";
  for (const w of words) {
    const t = line ? line + " " + w : w;
    if (g.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}

// the middle distance: the title alone, large (readable from further than the face's small text)
function titleTexture(nd) {
  const c = canvasFor(nd, 64), g = c.getContext("2d");
  g.fillStyle = bgOf(nd); g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "#" + groupColor(nd).getHexString(); g.fillRect(0, 0, c.width, Math.max(4, c.height * 0.05));
  g.fillStyle = fgOf(nd);
  let size = c.height * (nd.kind === "file" ? 0.26 : 0.17);
  g.font = `600 ${size}px system-ui, sans-serif`;
  const lines = wrap(g, shortTitle(nd), c.width * 0.9).slice(0, nd.summary ? 2 : 3);
  // (with a summary: the title above, the summary's first lines below it, readable from the middle distance)
  const ss = size * 0.48, sum = nd.summary ? (g.font = `italic ${ss}px system-ui, sans-serif`, wrap(g, texToText(nd.summary).replace(/\*\*|`/g, "").replace(/\s+/g, " "), c.width * 0.9).slice(0, 3)) : [];
  const total = lines.length * size * 1.2 + (sum.length ? size * 0.4 + sum.length * ss * 1.3 : 0);
  const y0 = (c.height - total) / 2 + size;
  g.font = `600 ${size}px system-ui, sans-serif`;
  lines.forEach((l, i) => g.fillText(l, c.width * 0.05, y0 + i * size * 1.2, c.width * 0.9));
  g.font = `italic ${ss}px system-ui, sans-serif`;
  sum.forEach((l, i) => g.fillText(l, c.width * 0.05, y0 + lines.length * size * 1.2 + size * 0.2 + i * ss * 1.3, c.width * 0.9));
  return texture(c);
}

// near: the title and the first lines (still small: the overlay gives the sharp text)
function faceTexture(nd) {
  const c = canvasFor(nd, nd.figure ? 220 : nd.kind === "file" ? 160 : 140), g = c.getContext("2d");
  g.fillStyle = bgOf(nd); g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "#" + groupColor(nd).getHexString(); g.fillRect(0, 0, c.width, Math.max(6, c.height * 0.04));
  const pad = c.width * 0.05, fg = fgOf(nd);
  let y = pad + c.height * 0.06;
  g.fillStyle = fg;
  const titleSize = nd.kind === "file" ? c.height * 0.12 : c.height * 0.085;
  g.font = `600 ${titleSize}px system-ui, sans-serif`;
  g.fillText(shortTitle(nd), pad, y + titleSize * 0.8, c.width - 2 * pad);
  y += titleSize * 1.5;
  if (nd.kind === "file") {
    g.font = `${c.height * 0.07}px system-ui, sans-serif`;
    g.globalAlpha = 0.75;
    g.fillText(nd.title.includes("/") ? nd.title.slice(0, nd.title.lastIndexOf("/")) : String(nd.group ?? ""), pad, y, c.width - 2 * pad);
    g.globalAlpha = 1;
    y += c.height * 0.1;
  }
  // (what it is for, before what it says: the summary, in a band of its own)
  if (nd.summary) {
    const ss = c.height * (nd.kind === "file" ? 0.062 : 0.05);
    g.font = `italic ${ss}px system-ui, sans-serif`;
    const rows = wrap(g, texToText(nd.summary).replace(/\*\*|`/g, "").replace(/\s+/g, " "), c.width - 2.4 * pad).slice(0, nd.kind === "file" ? 4 : 5);
    g.fillStyle = summaryBand(); g.fillRect(pad * 0.6, y - ss * 0.9, c.width - 1.2 * pad, rows.length * ss * 1.3 + ss * 0.5);
    g.fillStyle = fg;
    for (const r of rows) { g.fillText(r, pad, y + ss * 0.15); y += ss * 1.3; }
    y += ss * 0.9;
  }
  const mono = nd.kind !== "note";
  const fs = mono ? c.height * (nd.kind === "file" ? 0.05 : 0.04) : c.height * 0.045;
  // (a figure's face (`figure`: an agent's plot): the picture, as large as it fits; its code is in the drawer)
  if (nd.figure) {
    if (!nd.svg && !nd.png) {
      g.font = `italic ${c.height * 0.05}px system-ui, sans-serif`; g.globalAlpha = 0.6;
      g.fillText(nd.outputError ? "it failed: open it to see why" : "Run to see the plot", pad, y + c.height * 0.05); g.globalAlpha = 1;
      return texture(c);
    }
    const img = new Image(), top = y, tex = { ref: null };
    img.onload = () => {
      const hh = c.height - top - pad, ww = c.width - 2 * pad, k = Math.min(ww / img.width, hh / img.height), w = img.width * k, h = img.height * k;
      g.fillStyle = "#ffffff"; g.fillRect(pad, top, ww, hh);
      g.drawImage(img, pad + (ww - w) / 2, top + (hh - h) / 2, w, h);
      // (not if the texture was let go meanwhile: it would be uploaded again, with no owner)
      if (tex.ref && !tex.ref.userData.gone) tex.ref.needsUpdate = true;
    };
    img.src = nd.svg ? "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(nd.svg))) : "data:image/png;base64," + nd.png;
    const t = texture(c);
    tex.ref = t;
    return t;
  }
  // (code: highlighted, in the theme's colours, line by line as it fits)
  if (mono && nd.kind !== "plot3d" && nd.text) {
    g.font = `${fs}px ui-monospace, Menlo, monospace`;
    for (const runs of codeRuns(nd.text, nd.lang ?? "", T.fg !== "#1f2328", 120)) {
      if (y > c.height - pad) break;
      let x = pad;
      for (const r of runs) {
        if (x > c.width - pad) break;
        g.fillStyle = r.color ?? fg;
        g.fillText(r.text, x, y);
        x += g.measureText(r.text).width;
      }
      y += fs * 1.35;
    }
  } else for (const raw of String(nd.kind === "plot3d" ? "" : nd.kind === "note" ? texToText(nd.text).replace(/\n\s*\n(\s*\n)+/g, "\n\n") : nd.text ?? "").split("\n")) {
    if (y > c.height - pad) break;
    let line = raw, size = fs, weight = "";
    if (!mono && /^#+\s/.test(raw)) { line = raw.replace(/^#+\s/, ""); size = fs * 1.3; weight = "600 "; }
    g.font = `${weight}${size}px ${mono ? "ui-monospace, Menlo, monospace" : "Georgia, serif"}`;
    g.fillStyle = fg;
    // (a note's paragraph wrapped to the face, never squeezed; code keeps its lines)
    const parts = mono ? [line] : wrap(g, line.replace(/\*\*|`/g, ""), c.width - 2 * pad);
    for (const part of parts.length ? parts : [""]) {
      if (y > c.height - pad) break;
      g.fillText(part, pad, y, c.width - 2 * pad);
      y += size * 1.35;
    }
  }
  if (nd.svg) {
    // (a figure the code made: drawn in the lower part once its image has loaded)
    const img = new Image(), top = Math.min(y + fs, c.height * 0.45), tex = { ref: null };
    img.onload = () => {
      const h = c.height - top - pad, w = Math.min(c.width - 2 * pad, h * img.width / img.height);
      g.fillStyle = "#ffffff"; g.fillRect(pad, top, w, h);
      g.drawImage(img, pad, top, w, h);
      if (tex.ref) tex.ref.needsUpdate = true;
    };
    img.src = "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(nd.svg)));
    const t = texture(c);
    tex.ref = t;
    return t;
  }
  if (nd.kind === "code" && nd.output) {
    y = Math.min(y + fs * 0.6, c.height - pad - fs * 1.4);
    g.fillStyle = T.out; g.fillRect(pad * 0.6, y - fs, c.width - 1.2 * pad, fs * 1.7);
    g.fillStyle = T.outFg; g.font = `${fs}px ui-monospace, monospace`;
    g.fillText(nd.output.split("\n")[0], pad, y + fs * 0.4, c.width - 2 * pad);
  }
  return texture(c);
}

// a plot3d: its surface as a mesh, colored by height
function surfaceMesh(nd) {
  const S = nd.surface, nx = S.x.length, ny = S.y.length;
  let zmin = Infinity, zmax = -Infinity;
  for (const row of S.z) for (const v of row) { if (v < zmin) zmin = v; if (v > zmax) zmax = v; }
  const pos = new Float32Array(nx * ny * 3), col = new Float32Array(nx * ny * 3), c = new THREE.Color();
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i, t = (S.z[j][i] - zmin) / (zmax - zmin || 1);
    pos[3 * k] = (i / (nx - 1) - 0.5) * 4.6; pos[3 * k + 1] = (j / (ny - 1) - 0.5) * 4.6; pos[3 * k + 2] = 0.2 + t * 2.4;
    c.setHSL(0.7 - 0.7 * t, 0.75, 0.5);
    col[3 * k] = c.r; col[3 * k + 1] = c.g; col[3 * k + 2] = c.b;
  }
  const idx = [];
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i; idx.push(a, a + 1, a + nx, a + 1, a + nx + 1, a + nx); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.55, metalness: 0.05 }));
  mesh.add(new THREE.LineSegments(new THREE.WireframeGeometry(geo), new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.18 })));
  return mesh;
}

let space = null, objects = [], pickables = [], edgeLines = null, positions = null, P3 = null, PG = null;
// (the post each object stands on, on the ground, and its foot: shared shapes, stretched to the height)
const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const POST = new THREE.BoxGeometry(0.22, 1, 0.22).translate(0, -0.5, 0), FOOT = new THREE.BoxGeometry(1.3, 0.12, 0.8).translate(0, 0.06, 0);
// Repeat across the thin edges and back, leaving the front's text coordinates alone.
function repeatSides(box, w, h, d) {
  const { uv, normal } = box.attributes;
  for (let i = 0; i < uv.count; i++) {
    if (normal.getZ(i) > 0) continue;
    const unit = normal.getZ(i) < 0 ? 1.4 : Math.max(d, 0.4);
    const x = normal.getX(i) ? d : w, y = normal.getY(i) ? d : h;
    uv.setXY(i, uv.getX(i) * Math.max(1, Math.round(x / unit)), uv.getY(i) * Math.max(1, Math.round(y / unit)));
  }
}
const postUV = POST.attributes.uv;
for (let i = 0; i < postUV.count; i++) postUV.setY(i, postUV.getY(i) * 10);
const postMat = new THREE.MeshStandardMaterial({ color: 0x8b96a5, roughness: 0.6, metalness: 0.2 });
postMat.userData.shared = true;
let landmarks = [];

function makeObject(nd) {
  const [w, h, d] = sizeOf(nd);
  const group = new THREE.Group();
  // (the face starts plain: its textures are made only when the object is near enough to need them)
  const face = new THREE.MeshBasicMaterial({ color: groupColor(nd) });
  const side = new THREE.MeshStandardMaterial({ color: sideColor(nd), roughness: 0.8 });
  const box = new THREE.BoxGeometry(w, h, d);
  repeatSides(box, w, h, d);
  // The four edges use the same material. Submit their consecutive triangles in one draw.
  box.clearGroups();
  box.addGroup(0, 24, 0);
  box.addGroup(24, 6, 1);
  box.addGroup(30, 6, 0);
  const slab = new THREE.Mesh(box, [side, face]);
  slab.userData.node = nd;
  group.add(slab);
  pickables.push(slab);
  group.userData = { node: nd, face, side, level: 0, tex: [], plot: null };
  const post = new THREE.Mesh(POST, postMat), foot = new THREE.Mesh(FOOT, postMat);
  post.visible = foot.visible = false;
  group.add(post, foot);
  group.userData.post = [post, foot];
  const gl = glyph(nd);
  // (in a room, small and at the top left corner: the arrows arrive at the top's middle)
  if (space?.directed) { gl.scale.setScalar(0.5); gl.position.set(-w / 2 + 0.35, h / 2 + 0.45, 0); }
  else gl.position.set(0, h / 2 + 0.9, 0);
  group.add(gl);
  group.userData.glyph = gl;
  if (nd.kind === "math") return group;
  if (nd.scene) setPlot(group, sceneObject(nd.scene));
  else if (nd.kind === "plot3d" && nd.surface) setPlot(group, surfaceMesh(nd));
  return group;
}
// Each object's own shape, above its slab: chosen by its id, so the same file has the same shape every time, in its
// group's colour; something to hold on to while learning where things are (and pointed at, it selects the object)
const GLYPHS = [
  () => new THREE.TetrahedronGeometry(0.55), () => new THREE.OctahedronGeometry(0.55), () => new THREE.IcosahedronGeometry(0.55),
  () => new THREE.DodecahedronGeometry(0.55), () => new THREE.TorusGeometry(0.4, 0.14, 10, 24), () => new THREE.ConeGeometry(0.42, 0.85, 6),
  () => new THREE.CylinderGeometry(0.36, 0.36, 0.7, 6), () => new THREE.BoxGeometry(0.6, 0.6, 0.6), () => new THREE.CapsuleGeometry(0.25, 0.45, 4, 10),
  (r) => new THREE.TorusKnotGeometry(0.33, 0.1, 64, 8, 2 + (r % 3), 3 + (r % 2)), () => new THREE.SphereGeometry(0.45, 6, 4),
  () => new THREE.TorusGeometry(0.42, 0.07, 6, 5),
];
const glyphGeo = new Map();
function glyph(nd) {
  let h = 2166136261;
  for (const ch of String(nd.id)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  const kind = h % GLYPHS.length, r = (h >>> 8) % 6, key = kind + ":" + (kind === 9 ? r : 0);
  if (!glyphGeo.has(key)) glyphGeo.set(key, GLYPHS[kind](r));
  const c = new THREE.Color().setHSL(hue(nd.group ?? nd.kind), 0.55, 0.42 + ((h >>> 16) % 5) * 0.05);
  const m = new THREE.Mesh(glyphGeo.get(key), new THREE.MeshStandardMaterial({ color: c, roughness: 0.45, metalness: 0.1, flatShading: true }));
  m.rotation.set(((h >>> 4) % 7) * 0.4, 0, ((h >>> 12) % 5) * 0.3);
  m.userData.node = nd;
  m.userData.spin = 0.25 + ((h >>> 20) % 5) * 0.08;
  pickables.push(m);
  return m;
}
// (the shapes turn slowly: the near ones only, which are the ones you'd see turning)
function stepGlyphs(dt) {
  const e = eye();
  for (const o of objects) {
    const g = o.userData.glyph;
    if (g && o.position.distanceToSquared(e) < 3600) g.rotation.y += g.userData.spin * dt;
  }
}
// an object's 3D content (a surface, or a scene a run made), standing on the front of its slab
function setPlot(group, obj) {
  const nd = group.userData.node, [, , d] = sizeOf(nd);
  if (group.userData.plot) {
    group.remove(group.userData.plot);
    dispose(group.userData.plot);
    group.userData.plot.traverse((m) => { const k = pickables.indexOf(m); if (k >= 0) pickables.splice(k, 1); });
  }
  if (!obj) { group.userData.plot = null; return; }
  obj.position.z = d / 2;
  obj.traverse((m) => { if (m.isMesh) { m.userData.node = nd; pickables.push(m); } });
  group.add(obj);
  group.userData.plot = obj;
}

// A surface stands at the object's centre, with Sage's z axis pointing up.
// Grids generally have different topology. Fade the previous drawables out
// from their current opacities, including when a third pass arrives mid-fade.
const fading = new Map();
function attachMath(o, plot) {
  const u = o.userData;
  if (!u.plot) {
    for (const m of [o.children[0], u.glyph]) {
      m.visible = false;
      pickables.splice(pickables.indexOf(m), 1);
    }
  }
  plot.traverse((m) => {
    if (m.isMesh) { m.userData.node = u.node; pickables.push(m); }
  });
  o.add(plot);
  u.plot = plot;
}
function showMath(o, scene) {
  const u = o.userData;
  const plot = sceneObject(scene, Math.min(...sizeOf(u.node)), true);
  plot.rotation.x = -Math.PI / 2;
  const previous = fading.get(o)?.old ?? [];
  if (u.plot) previous.push(u.plot);
  attachMath(o, plot);
  if (!previous.length) return;
  const materials = [];
  for (const g of [...previous, plot]) g.traverse((m) => {
    const mat = m.material;
    if (!mat) return;
    const from = g === plot ? 0 : mat.opacity, to = g === plot ? mat.opacity : 0;
    materials.push({ mat, from, to, transparent: mat.transparent });
    mat.opacity = from;
    mat.transparent = true;
    mat.depthWrite = false;
    mat.needsUpdate = true;
  });
  fading.set(o, { old: previous, materials, progress: 0 });
}
// Move the live mesh and any unfinished cross-fade before disposing the old slab.
function moveMath(from, to) {
  const fade = fading.get(from);
  if (fade) {
    fading.set(to, fade);
    for (const old of fade.old) attachMath(to, old);
  }
  attachMath(to, from.userData.plot);
}
function stepMath(dt) {
  for (const [o, fade] of fading) {
    const t = fade.progress = Math.min(1, fade.progress + dt / 0.3);
    for (const { mat, from, to, transparent } of fade.materials) {
      mat.opacity = from + (to - from) * t;
      if (t === 1) { mat.transparent = transparent; mat.depthWrite = true; mat.needsUpdate = true; }
    }
    if (t < 1) continue;
    for (const old of fade.old) {
      old.traverse((m) => { const i = pickables.indexOf(m); if (i >= 0) pickables.splice(i, 1); });
      o.remove(old);
      dispose(old);
    }
    fading.delete(o);
  }
}

// semantic zoom: 0 far (a block in its group's color), 1 its title, 2 its face; textures made lazily, a few a frame
const LEVEL_DIST = { file: [14, 45], note: [26, 90], code: [26, 90], plot3d: [26, 90], fn: [16, 50], class: [18, 60], block: [16, 50], import: [10, 32], dir: [16, 55] };
// (where you see from: the camera's place in the world, which in a headset is your head's)
const eyeV = new THREE.Vector3();
const eye = () => camera.getWorldPosition(eyeV);
function stepZoom() {
  const cam = eye().clone(), pending = [];
  for (const o of objects) {
    if (o.userData.node.kind === "math" && o.userData.plot) continue;
    if (o.userData.pattern) {
      if (o.userData.level !== 3) setLevel(o, 3);
      continue;
    }
    const nd = o.userData.node, [nearD, midD] = nd.figure ? [120, 240] : LEVEL_DIST[nd.kind] ?? LEVEL_DIST.file;
    const d = cam.distanceTo(o.position);
    const want = d < nearD ? 2 : d < midD ? 1 : 0;
    if (want === o.userData.level) continue;
    if (want > 0 && !o.userData.tex[want]) pending.push([d, o, want]);
    else setLevel(o, want);
  }
  // (the textures still to make, the nearest first: what you are looking at sharpens first)
  pending.sort((a, b) => a[0] - b[0]);
  for (const [, o, want] of pending.slice(0, 6)) {
    o.userData.tex[want] = want === 2 ? faceTexture(o.userData.node) : titleTexture(o.userData.node);
    setLevel(o, want);
  }
}
function setLevel(o, want) {
  const f = o.userData.face;
  f.map = want === 3 ? o.userData.pattern : want ? o.userData.tex[want] : null;
  f.transparent = want === 3;
  f.color.set(want ? 0xffffff : groupColor(o.userData.node));
  f.needsUpdate = true;
  o.userData.level = want;
}

// landmarks: a big label above each group (a directory, a topic), seen from afar and hidden from inside it
function landmarkSprite(text) {
  const c = document.createElement("canvas"), g = c.getContext("2d");
  const size = 64;
  g.font = `600 ${size}px system-ui, sans-serif`;
  c.width = Math.ceil(g.measureText(text).width + size); c.height = Math.ceil(size * 1.6);
  g.font = `600 ${size}px system-ui, sans-serif`;
  g.fillStyle = T.label;
  g.beginPath(); g.roundRect(0, 0, c.width, c.height, size * 0.4); g.fill();
  g.fillStyle = T.labelFg; g.textBaseline = "middle";
  g.fillText(text, size / 2, c.height / 2);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture(c), transparent: true, depthWrite: false, fog: false }));
  sprite.userData.aspect = c.width / c.height;
  sprite.renderOrder = 10;
  return sprite;
}
function buildLandmarks() {
  for (const l of landmarks) { scene.remove(l.sprite); dispose(l.sprite); }
  landmarks = [];
  // (a group's own label, and one for each top-level directory over all of its subdirectories: from afar the big
  // ones show, and the finer ones as you come closer, as the screen has room for them)
  const groups = new Map();
  const add = (g, i) => { if (!groups.has(g)) groups.set(g, new Set()); groups.get(g).add(i); };
  space.nodes.forEach((n, i) => {
    const g = n.group ?? "";
    add(g, i);
    const parts = g.split("/");
    if (parts.length > 2) add(parts.slice(0, 2).join("/"), i);
  });
  // (a room labels only the groups it names: its levels are its order, and a label over all its functions would float
  //  in the middle of them)
  const only = space.room ? new Set(space.room.labels ?? []) : null;
  for (const [g, set] of groups) {
    const members = [...set];
    if (!g || members.length < 2 || (only && !only.has(g))) continue;
    const sprite = landmarkSprite(g.replace(/^web\//, "") + "  (" + members.length + ")");
    scene.add(sprite);
    landmarks.push({ g, members, sprite, center: new THREE.Vector3(), radius: 1 });
  }
  placeLandmarks();
}
function placeLandmarks() {
  for (const l of landmarks) {
    const c = new THREE.Vector3();
    for (const i of l.members) c.add(new THREE.Vector3(positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]));
    c.divideScalar(l.members.length);
    let r = 0;
    for (const i of l.members) r = Math.max(r, c.distanceTo(new THREE.Vector3(positions[3 * i], positions[3 * i + 1], positions[3 * i + 2])));
    l.center.copy(c); l.radius = Math.max(r, 3);
    l.sprite.position.copy(c).add(new THREE.Vector3(0, l.radius * 0.6 + 2, 0));
  }
}
function stepLandmarks() {
  // (each label: faded in as the camera leaves its cluster, sized to stay readable; then, the biggest groups first,
  // a label that would overlap one already placed on the screen is left out)
  const placed = [], v = new THREE.Vector3(), pxPerUnit = innerHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
  const order = [...landmarks].sort((a, b) => b.members.length - a.members.length);
  for (const l of order) {
    const d = eye().distanceTo(l.center);
    const a = THREE.MathUtils.clamp((d - l.radius * 1.2) / (l.radius * 1.5), 0, 1);
    // (smaller in a headset, where you're among them rather than looking at a screen)
    const h = Math.max(1.6, d * 0.03) * Math.min(1.5, 0.8 + Math.sqrt(l.members.length) / 10) * (renderer.xr.isPresenting ? 0.45 : 1);
    l.sprite.scale.set(h * l.sprite.userData.aspect, h, 1);
    let show = a > 0.02;
    if (show) {
      v.copy(l.sprite.position).project(camera);
      if (v.z > 1) show = false;
      else {
        const x = (v.x + 1) / 2 * innerWidth, y = (1 - v.y) / 2 * innerHeight, dist = eye().distanceTo(l.sprite.position);
        const hh = h * pxPerUnit / dist, ww = hh * l.sprite.userData.aspect;
        const r = [x - ww / 2, y - hh / 2, x + ww / 2, y + hh / 2];
        if (placed.some((q) => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1])) show = false;
        else placed.push(r);
      }
    }
    l.sprite.material.opacity = a;
    l.sprite.visible = show;
  }
}

// (everything a space made on the GPU is freed with it: rooms come and go with every Enter and Back. The glyphs'
//  shared shapes and the arrows' head stay)
function dispose(obj) {
  const shared = new Set(glyphGeo.values()).add(HEAD).add(POST).add(FOOT).add(UNIT_BOX).add(WEDGE);
  obj.traverse((m) => {
    if (m.geometry && !shared.has(m.geometry) && !m.isSprite) m.geometry.dispose(); // (sprites share three's one quad)
    for (const mat of [].concat(m.material ?? [])) { if (mat.userData.shared) continue; if (mat.map && mat.map !== ink) { mat.map.userData.gone = true; mat.map.dispose(); } mat.dispose(); }
  });
  for (const t of obj.userData?.tex ?? []) if (t) { t.userData.gone = true; t.dispose(); }
}
function clear() {
  focus.clear();
  hovered = null; ui.hover.textContent = ""; renderer.domElement.style.cursor = "";
  for (const o of objects) {
    o.userData.side.map = null; // (the palette belongs to the viewer, shared across rooms)
    fading.delete(o);
    scene.remove(o); dispose(o);
  }
  for (const l of landmarks) { scene.remove(l.sprite); dispose(l.sprite); }
  if (edgeLines) { scene.remove(edgeLines); dispose(edgeLines); }
  if (floorEdges) { scene.remove(floorEdges); dispose(floorEdges); }
  if (arrowHeads) { scene.remove(arrowHeads); arrowHeads.material.dispose(); arrowHeads.dispose(); }
  objects = []; edgeLines = null; floorEdges = null; landmarks = []; arrowHeads = null;
}

// Arrows, in a space whose links have a direction (`directed`: a room's calls and imports): each link runs from the
// edge of one slab to the edge of the other, with a head where it arrives.  The selected object's links stand out:
// what it calls in orange, what calls it in blue.
let arrowHeads = null;
const HEAD = new THREE.ConeGeometry(0.15, 0.5, 10).translate(0, -0.25, 0); // (its tip at the origin, pointing up +y)
function buildArrows(pairs) {
  arrowHeads = new THREE.InstancedMesh(HEAD, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, fog: true }), Math.max(1, pairs.length));
  arrowHeads.count = pairs.length;
  arrowHeads.frustumCulled = false;
  scene.add(arrowHeads);
}
// (where the segment from a slab's centre towards `dir` leaves it: the slab's face rectangle, as seen from in front)
function exitDist(i, dx, dy) {
  const [w, h] = sizeOf(space.nodes[i]);
  const tx = Math.abs(dx) > 1e-6 ? (w / 2) / Math.abs(dx) : Infinity, ty = Math.abs(dy) > 1e-6 ? (h / 2) / Math.abs(dy) : Infinity;
  return Math.min(tx, ty, 50);
}
const EDGE_COLOR = { out: new THREE.Color(0xe8590c), in: new THREE.Color(0x1c7ed6) };
function edgeColors() {
  if (!edgeLines) return;
  const pairs = edgeLines.userData.pairs, kinds = edgeLines.userData.kinds, col = edgeLines.geometry.attributes.color, fcol = floorEdges?.geometry.attributes.color;
  const base = new THREE.Color(T.edge), bg = new THREE.Color(T.bg), c = new THREE.Color();
  const sel = selected === null ? -1 : space.nodes.findIndex((n) => n.id === selected);
  pairs.forEach(([i, j], e) => {
    c.copy(i === sel ? EDGE_COLOR.out : j === sel ? EDGE_COLOR.in : base);
    // (a use, not a call: fainter, when nothing selected marks it)
    if (i !== sel && j !== sel && kinds[e] === "uses") c.lerp(bg, 0.45);
    if (editing.edge >= 0 && edgeLines.userData.indices[e] === editing.edge) c.setHex(0xff5429);
    col.setXYZ(2 * e, c.r, c.g, c.b); col.setXYZ(2 * e + 1, c.r, c.g, c.b);
    if (fcol) for (let k = e * RIBBON_V; k < (e + 1) * RIBBON_V; k++) fcol.setXYZ(k, c.r, c.g, c.b);
    if (arrowHeads) arrowHeads.setColorAt(e, c);
  });
  col.needsUpdate = true;
  if (fcol) { fcol.needsUpdate = true; floorEdges.material.opacity = sel >= 0 ? 1 : 0.9; }
  if (arrowHeads?.instanceColor) arrowHeads.instanceColor.needsUpdate = true;
  edgeLines.material.opacity = sel >= 0 || space.directed ? 1 : T.edgeOpacity;
}

function place(P) {
  positions = P;
  objects.forEach((o, i) => o.position.set(P[3 * i], P[3 * i + 1], P[3 * i + 2]));
  placeGround();
  // (on the ground, the links run along the floor; in the air, or while the objects move, straight between them)
  const onFloor = !!floorEdges && onGround() && !morph;
  if (edgeLines) edgeLines.visible = !onFloor;
  if (floorEdges) floorEdges.visible = onFloor;
  if (onFloor) routeFloorEdges(P);
  else if (edgeLines) {
    const a = edgeLines.geometry.attributes.position, m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    const A = new THREE.Vector3(), B = new THREE.Vector3(), d = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    edgeLines.userData.pairs.forEach(([i, j], e) => {
      A.set(P[3 * i], P[3 * i + 1], P[3 * i + 2]); B.set(P[3 * j], P[3 * j + 1], P[3 * j + 2]);
      if (arrowHeads) {
        // (from slab edge to slab edge, the head's tip on the edge it arrives at)
        d.subVectors(B, A);
        const len = d.length();
        if (len > 1e-6) {
          d.divideScalar(len);
          const s = exitDist(i, d.x, d.y), t = exitDist(j, d.x, d.y);
          if (s + t < len) { A.addScaledVector(d, s); B.addScaledVector(d, -t); }
        }
        q.setFromUnitVectors(up, d.lengthSq() ? d : up);
        arrowHeads.setMatrixAt(e, m.compose(B, q, one));
      }
      edgeLines.geometry.attributes.uv.setX(2 * e + 1, Math.max(1, A.distanceTo(B) / 6));
      a.setXYZ(2 * e, A.x, A.y, A.z);
      a.setXYZ(2 * e + 1, B.x, B.y, B.z);
    });
    a.needsUpdate = true;
    edgeLines.geometry.attributes.uv.needsUpdate = true;
    edgeLines.geometry.computeBoundingSphere();
    if (arrowHeads) arrowHeads.instanceMatrix.needsUpdate = true;
  }
  if (landmarks.length) placeLandmarks();
  placePosts();
}
// Links on the floor: a flat ribbon from the foot of one object's post to the foot of the other's, draped over the
// terraces and slopes between them (a few samples along the way), with its arrowhead on the floor, pointing in.
const RIBBON_SEGS = 24, RIBBON_V = RIBBON_SEGS * 6, RIBBON_W = 0.13;
let floorEdges = null;
function buildFloorEdges(pairs) {
  const geo = new THREE.BufferGeometry(), n = Math.max(1, pairs.length) * RIBBON_V;
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  floorEdges = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: ink, vertexColors: true, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  floorEdges.frustumCulled = false;
  floorEdges.renderOrder = 1;
  floorEdges.visible = false;
  scene.add(floorEdges);
}
function routeFloorEdges(P) {
  const a = floorEdges.geometry.attributes.position, pts = [], m = new THREE.Matrix4(), q = new THREE.Quaternion(), d = new THREE.Vector3();
  const lift = 0.06, headScale = new THREE.Vector3(1.8, 1.8, 1.8), B = new THREE.Vector3();
  edgeLines.userData.pairs.forEach(([i, j], e) => {
    let ax = P[3 * i], az = P[3 * i + 2], bx = P[3 * j], bz = P[3 * j + 2];
    const len = Math.hypot(bx - ax, bz - az), ux = len > 1e-6 ? (bx - ax) / len : 0, uz = len > 1e-6 ? (bz - az) / len : 0;
    // (from beside the first foot to short of the second, where the head is)
    const s = Math.min(0.7, len * 0.2), t = Math.min(arrowHeads ? 1.6 : 0.7, len * 0.3);
    ax += ux * s; az += uz * s; bx -= ux * t; bz -= uz * t;
    pts.length = 0;
    // (each point on the highest ground near it, so the ribbon goes over a step's edge rather than into it)
    const hx = (bx - ax) / RIBBON_SEGS / 2, hz = (bz - az) / RIBBON_SEGS / 2;
    for (let k = 0; k <= RIBBON_SEGS; k++) {
      const x = ax + (bx - ax) * k / RIBBON_SEGS, z = az + (bz - az) * k / RIBBON_SEGS;
      pts.push([x, Math.max(groundAt(x, z), groundAt(x - hx, z - hz), groundAt(x + hx, z + hz)) + lift, z]);
    }
    const px = -uz * RIBBON_W, pz = ux * RIBBON_W;
    const repeats = Math.max(1, len / 6), uv = floorEdges.geometry.attributes.uv;
    let v = e * RIBBON_V;
    for (let k = 0; k < RIBBON_SEGS; k++) {
      const [x0, y0, z0] = pts[k], [x1, y1, z1] = pts[k + 1];
      const u0 = k * repeats / RIBBON_SEGS, u1 = (k + 1) * repeats / RIBBON_SEGS;
      for (const [x, y, z, u] of [[x0 - px, y0, z0 - pz, u0], [x0 + px, y0, z0 + pz, u0], [x1 + px, y1, z1 + pz, u1],
        [x0 - px, y0, z0 - pz, u0], [x1 + px, y1, z1 + pz, u1], [x1 - px, y1, z1 - pz, u1]]) {
        uv.setX(v, u);
        a.setXYZ(v++, x, y, z);
      }
    }
    if (arrowHeads) {
      const [x9, y9, z9] = pts[RIBBON_SEGS], [x8, y8, z8] = pts[RIBBON_SEGS - 1];
      d.set(x9 - x8, y9 - y8, z9 - z8);
      if (d.lengthSq() < 1e-9) d.set(ux, 0, uz);
      d.normalize();
      // (the head's tip a little past the ribbon's end, lying on the floor)
      B.set(x9, y9 + 0.12, z9).addScaledVector(d, 1.2);
      q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
      arrowHeads.setMatrixAt(e, m.compose(B, q, headScale));
    }
  });
  a.needsUpdate = true;
  floorEdges.geometry.attributes.uv.needsUpdate = true;
  if (arrowHeads) arrowHeads.instanceMatrix.needsUpdate = true;
}
// (on the ground, each object on its post, down to what is under it; none while it moves between layouts)
function placePosts() {
  const show = onGround() && !morph;
  objects.forEach((o, i) => {
    const [post, foot] = o.userData.post, [, h] = sizeOf(space.nodes[i]);
    const len = show && space.nodes[i].kind !== "math" ? o.position.y - h / 2 - groundAt(o.position.x, o.position.z) : 0;
    post.visible = foot.visible = len > 0.3;
    if (!post.visible) return;
    post.position.y = -h / 2; post.scale.y = len;
    foot.position.y = -h / 2 - len;
  });
  shadows(objects, show && ground.visible);
}

// the positions written in the file (position, or position2d for the plane); the layout only for those without
function positionsOf(nodes, edges, d) {
  const key = d === 3 ? "position" : "position2d";
  const spacing = nodes.length > 60 ? 5 : 9;
  if (nodes.every((n) => Array.isArray(n[key]))) {
    const P = new Float64Array(nodes.length * 3);
    nodes.forEach((n, i) => { P[3 * i] = n[key][0]; P[3 * i + 1] = n[key][1]; P[3 * i + 2] = d === 3 ? n[key][2] ?? 0 : 0; });
    return { P, laid: false };
  }
  return { P: layout(nodes.map((n) => ({ ...n, position: n[key] })), edges, { dims: d, spacing }), laid: true };
}

// Only the authored objects and links belong to the file. Append the directory for display
// so the indices of editable objects stay the same in the file and on screen.
let directory = null;
function display(doc, room = directory) {
  return room ? { ...room, ...doc, tree: room.tree, nodes: [...(doc.nodes ?? []), ...room.nodes],
    edges: [...(doc.edges ?? []), ...room.edges] } : doc;
}

// (`data`: the space itself, as the page around an embedded one sends it; `again`: the same space written again (by
//  an agent), so the camera, the selection and Back stay as they are)
// (`opts.room`: a room being entered or left (rooms.js below): Back's history is kept, and `opts.P` gives the places
//  the space had, so a room left is as it was)
async function load(name, data = null, again = false, opts: { room?: boolean; edit?: boolean; write?: WriteSpace; P?: Float64Array | null } = {}) {
  // (why an object wasn't entered stays said when the space is written again)
  const refused = again && !opts.edit && refusal !== null && ui.status.textContent === refusal;
  ui.status.textContent = "loading " + name + "…";
  let next = checkSpace(data ?? JSON.parse(await readText(sameSite(name, { space: true }))));
  const opening = !opts.edit && !opts.room;
  if (opening) {
    // Resolving imports annotates the tree it receives. Keep those annotations out of the file.
    const room = next.tree && !next.room ? treeRoom(structuredClone(next.tree)) : null;
    const doc = room && !next.nodes ? { ...next, nodes: [] } : next;
    if (!Array.isArray(doc.nodes)) throw new Error(name + " has no objects");
    next = checkSpace(display(doc, room));
    forgetDrafts();
    if (editing.loading) editing.busy(false);
    directory = room;
    editing.reset(doc, name, opts.write);
  } else if (opts.edit) next = display(next);
  else if (next.tree && !next.room) next = checkSpace(display(next, treeRoom(structuredClone(next.tree))));
  if (!Array.isArray(next.nodes)) throw new Error(name + " has no objects");
  if (!opts.edit) stopAgent();
  growing = null;
  // (the file written again while you are inside one of its rooms: it is what you'll come back out to)
  if (LOOK && again && !opts.room && scopes.length) again = false; // (another version, looked at from in a room: out of it, to that)
  if (again && scopes.length && !opts.room) {
    if (tour && tour.space === scopes[0].space) { refreshTour(next); renderTours(); }
    scopes[0].space = next; scopes[0].P = null;
    ui.status.textContent = refused ? refusal : "the space was written again: Back out of the rooms to see it";
    return;
  }
  const view = again && space ? { pos: camera.position.clone(), target: controls.target.clone(), sel: selected } : null;
  // (on the way somewhere, as after Back: the flight goes on in the new copy)
  const going = view ? flight : null;
  if (!opts.room) { scopes.length = 0; spaceName = name; }
  // (the same space written again, on a tour of it: the tour goes on in the new copy, if it is still there)
  if (view && tour && tour.space === space) refreshTour(next);
  if (runAll) runAll.stop = true;
  if (!opts.edit || runningNode?.kind !== "math") runAbort?.abort();
  const running = opts.edit && runningNode?.kind === "math" ? runningNode : null;
  layers?.close();
  if (!opts.edit) {
    math?.close();
    math = mathObjects({ show: showMath, status: runState });
  }
  hover(null);
  // Keep an unmodified file model. Rendering adds cyclic links and replaces previews with
  // downloaded text. Only shallow copies of the nodes enter that path.
  const outer = !opts.room || !scopes.length;
  editing.available(!LOOK && outer && next.tree?.base !== "workspace:");
  space = { ...next, nodes: next.nodes.map((n) => ({ ...n })) };
  if (tour?.space === next) tour.space = space;
  const nodes = space.nodes, index = new Map(nodes.map((n, i) => [n.id, i]));
  // (a math object's run goes on through an edit: it is the object drawn anew that is running)
  if (running && runningNode === running) runningNode = nodes.find((n) => n.id === running.id) ?? running;
  for (const nd of nodes) {
    const p = preset(nd);
    if (p) { nd.text ??= p.text; nd.lang ??= p.lang; }
  }
  const stored = !LOOK && (opening || (opts.room && (!outer || part("edit").hidden)));
  if (stored) restore(nodes, outer);
  pickables = [];
  const nextObjects = nodes.map(makeObject);
  math.redraw(nextObjects, moveMath);
  clear();
  objects = nextObjects;
  objects.forEach((o) => scene.add(o));
  // The room stack holds a rendered space. The editor owns the current outer
  // bindings and programs, even when the saved snapshot differs after Undo.
  const programs = outer ? editing.programs : space.textures == null ? defaults(nodes) : [];
  const extra = programs.map(n => ({ ...n, _out: [], _in: [] }));
  if (stored) restore(extra, outer, true);
  if (outer && !part("edit").hidden) space.textures = editing.document.textures;
  layers = textures({ extra, postMat, flat: lowLook, stored, original: outer ? editing.original : space.textures,
    change(bindings, key) {
      if (!outer || part("edit").hidden) return true;
      if (!editing.bindings(bindings)) return false;
      space.textures = bindings;
      draftKeys.add(key);
      return true;
    },
    space, name: JSON.stringify([spaceName, scopes.length ? roomPath() : ""]), objects, ground, sky, panel: patternsPanel,
    horizon() { paintGround(); if (hovered) showHover(); },
    open: (nd) => showOverlay(nd), runnable: (n) => n.kind !== "math" && runnable(n), sideColor, maxSize: renderer.capabilities.maxTextureSize,
    refresh(nd, message) {
      if (outer && extra.includes(nd) && (nd.png || nd.svg) && !nd.outputError) editing.picture(nd);
      const box = shownRunner(nd);
      if (box) box.querySelector<HTMLElement>(".output").innerHTML = outputHtml(nd);
      runState(nd, message, false);
    },
  });
  if (opening && !opts.write) {
    editing.recovered();
    draftKeys.clear();
  }
  const pairs = [], kinds = [], indices = [];
  for (const [k, e] of (space.edges ?? []).entries()) {
    const i = index.get(e.from), j = index.get(e.to);
    if (i !== undefined && j !== undefined) { indices.push(k); pairs.push([i, j]); kinds.push(e.kind ?? ""); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pairs.length * 6), 3));
  geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(pairs.length * 6), 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(pairs.length * 4), 2));
  edgeLines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ map: ink, vertexColors: true, transparent: true, opacity: T.edgeOpacity }));
  edgeLines.userData.pairs = pairs;
  edgeLines.userData.kinds = kinds;
  edgeLines.userData.indices = indices;
  scene.add(edgeLines);
  if (space.directed) buildArrows(pairs);
  buildFloorEdges(pairs);
  for (const n of nodes) (n._out = []), (n._in = []);
  for (const [i, j] of pairs) (nodes[i]._out.push(nodes[j]), nodes[j]._in.push(nodes[i]));
  const t0 = performance.now();
  const r3 = opts.P && opts.P.length === nodes.length * 3 ? { P: opts.P, laid: false } : positionsOf(nodes, space.edges ?? [], 3);
  P3 = r3.P;
  // (the ground's plan: a room's stands, or the space's plan from above (position2d; laid out if it has none))
  const needs2d = !space.room && nodes.some((n) => !Array.isArray(n.position2d) && !Array.isArray(n.position));
  const plan = groundPlan(nodes, { room: !!space.room, P2: needs2d ? positionsOf(nodes, space.edges ?? [], 2).P : null });
  PG = plan.P; blocks = plan.blocks;
  morph = null;
  buildTerraces();
  layoutButton();
  place(onGround() ? PG : P3);
  buildLandmarks();
  selected = null;
  edgeColors();
  if (view) {
    frame(positions);
    flight = null;
    camera.position.copy(view.pos);
    controls.target.copy(view.target);
    if (deskWalk) land(); // (standing where you were, not falling)
    if (going?.jumped) {
      // (walking, the blink's second half: there already, so stand at the new view of everything, and it goes on)
      if (going.home) {
        const h = homeView(positions);
        flight = { ...going, to: h.to, toT: h.toT };
        camera.position.copy(h.to);
        controls.target.copy(h.toT);
        land();
      }
    } else if (going) {
      const ms = Math.max(200, going.ms - (performance.now() - going.t0));
      if (going.home) flyHome(positions, ms);
      else flyToView(going.to, going.toT, ms, going.cruise);
    }
    const nd = view.sel === null ? null : nodes.find((n) => n.id === view.sel);
    if (nd) { selected = nd.id; setGlow(nd, 0.4); edgeColors(); }
  } else {
    if (!opts.room) { history.length = 0; future.length = 0; }
    frame(positions, false, opts.room ? 900 : 1);
  }
  arriving = view || reduced.matches ? null : performance.now();
  popping = null;
  navButtons();
  buildIndex();
  // (a tour belongs to its space: entering a room and leaving it keep it; another space ends it)
  if (!view && !opts.room) clearTour();
  renderTours();
  document.title = (space.title ?? name) + " · 3D view";
  crumbs();
  ui.status.textContent = refused ? refusal : `${nodes.length} objects, ${pairs.length} links · ${r3.laid ? "laid out in " + Math.round(performance.now() - t0) + " ms" : "at their saved places"}`;
  if (!view || selected === null) closeOverlay();
  else if (!ui.overlay.hidden) showOverlay(nodes.find((n) => n.id === selected));
  chatButton.disabled = false;
  if (!opts.edit && outer && space.agent === "demo") showAgent(false);
}

// the camera: everything in view
// (the view of everything: the centre, and a place to see most of the space from; a few outliers don't shrink the rest)
function homeView(P) {
  if (onGround() && P === PG) return groundView(P);
  const n = P.length / 3, c = new THREE.Vector3();
  for (let i = 0; i < n; i++) c.add(new THREE.Vector3(P[3 * i], P[3 * i + 1], P[3 * i + 2]));
  c.divideScalar(Math.max(n, 1));
  const ds = [];
  for (let i = 0; i < n; i++) ds.push(c.distanceTo(new THREE.Vector3(P[3 * i], P[3 * i + 1], P[3 * i + 2])));
  ds.sort((a, b) => a - b);
  // (a room is seen whole: it is laid out to be)
  const r = Math.max(ds[space?.room ? ds.length - 1 : Math.floor(ds.length * 0.8)] ?? 6, 6) * (space?.room ? 0.95 : 1);
  // (a space can say where it is seen from as a whole: `view: {from, to}`)
  const v = space?.view;
  if (!space?.room && Array.isArray(v?.from) && Array.isArray(v?.to)) {
    const to = new THREE.Vector3(...v.to), from = new THREE.Vector3(...v.from), fit = camera.aspect < 1 ? Math.min(2.2, 1 / camera.aspect) : 1;
    return { to: to.clone().add(from.clone().sub(to).multiplyScalar(fit)), toT: to, r: Math.max(r, from.distanceTo(to) / 2.2) };
  }
  // (a tall, narrow screen (a phone held upright) sees less across: further back, so the width fits too)
  const fit = camera.aspect < 1 ? Math.min(2.2, 1 / camera.aspect) : 1;
  return { to: c.clone().add(new THREE.Vector3(0.35, 0.25, 1).normalize().multiplyScalar(r * 2.2 * fit)), toT: c, r };
}
// (on the ground: a room from its door, on the floor in front of its first row, far enough back to have its stands in
//  view; anything else from a balcony in front of it, above its middle)
function groundView(P) {
  const n = P.length / 3;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, top = EYE;
  for (let i = 0; i < n; i++) {
    const [w, h] = sizeOf(space.nodes[i]);
    x0 = Math.min(x0, P[3 * i] - w / 2); x1 = Math.max(x1, P[3 * i] + w / 2);
    z0 = Math.min(z0, P[3 * i + 2]); z1 = Math.max(z1, P[3 * i + 2]);
    top = Math.max(top, P[3 * i + 1] + h / 2);
  }
  if (!n) { x0 = x1 = z0 = z1 = 0; }
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, W = x1 - x0 + 6, D = z1 - z0 + 6;
  const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), tanH = tanV * camera.aspect;
  if (space.room) {
    const dist = Math.max(W / 2 / tanH, (top + 2) / 2 / tanV, 16) * 1.05;
    const to = new THREE.Vector3(cx, floorY + EYE, z1 + dist);
    return { to, toT: new THREE.Vector3(cx, Math.max(EYE, top * 0.45), cz), r: Math.max(W, D, top) / 2 };
  }
  // (a space can say where it is seen from on the ground: `groundView: {from, to}`)
  const v = space.groundView;
  if (Array.isArray(v?.from) && Array.isArray(v?.to)) {
    const to = new THREE.Vector3(...v.to), from = new THREE.Vector3(...v.from), fit = camera.aspect < 1 ? Math.min(2.2, 1 / camera.aspect) : 1;
    return { to: to.clone().add(from.clone().sub(to).multiplyScalar(fit)), toT: to, r: Math.max(12, from.distanceTo(to) / 2) };
  }
  // (a few outliers don't push the rest far off: the middle 80% framed)
  if (!n) return { to: new THREE.Vector3(0, EYE + 3, 16), toT: new THREE.Vector3(0, EYE, 0), r: 12 };
  const pct = (k, q) => { const xs = []; for (let i = 0; i < n; i++) xs.push(P[3 * i + k]); xs.sort((a, b) => a - b); return xs[Math.min(n - 1, Math.max(0, Math.round((n - 1) * q)))]; };
  const trim = n > 12 ? 0.1 : 0, qx0 = pct(0, trim) - 3, qx1 = pct(0, 1 - trim) + 3, qz0 = pct(2, trim), qz1 = pct(2, 1 - trim);
  const Wq = qx1 - qx0, Dq = qz1 - qz0 + 6, qx = (qx0 + qx1) / 2, qz = (qz0 + qz1) / 2;
  const r = Math.max(Wq, Dq, 12) / 2, back = Math.max(r * 0.7, Wq / 2 / tanH * 0.8);
  return { to: new THREE.Vector3(qx, floorY + EYE + r * 0.6, qz1 + back), toT: new THREE.Vector3(qx, floorY + EYE, qz), r };
}
function frame(P, remember = false, ms = remember ? 900 : 1) {
  if (remember) pushView();
  const { to, toT: c, r } = homeView(P);
  chart.layout(space.nodes, P, to);
  camera.far = Math.max(r * 20, 400);
  // (no fog: AR clears it; and a headset's view is far less deep than a room is wide)
  if (scene.fog) { scene.fog.near = r * 1.2; scene.fog.far = r * 6; }
  camera.updateProjectionMatrix();
  flyToView(to, c, ms);
  flight.home = true;
}

// ---------------------------------------------------------------- flying, Back and Forward
// (a view: where the camera was, and which object was selected; a new flight clears Forward, as a browser's does)
let flight = null;
const history = [], future = [];
const viewNow = () => ({ pos: camera.position.clone(), target: controls.target.clone(), sel: selected });
function pushView() {
  history.push(viewNow());
  // (the oldest view goes, never the place a room was entered from: leaving the room needs it)
  if (history.length > 100) { const k = history.findIndex((v) => !v.leave); if (k >= 0) history.splice(k, 1); }
  future.length = 0;
  navButtons();
}
function navButtons() {
  ui.back.disabled = !history.length;
  ui.fwd.disabled = !future.length;
  droneButton.querySelector("kbd").textContent = future.length ? "⇧F" : "F";
}
function flyToView(to, toT, ms = 900, cruise = false) {
  brake();
  flight = { from: camera.position.clone(), fromT: controls.target.clone(), to, toT, t0: performance.now(), ms: reduced.matches ? 1 : ms, cruise };
}
// (to the view of everything, which moves if the space is written again on the way; and to where Back leads)
function flyHome(P, ms = 900) {
  const h = homeView(P);
  flyToView(h.to, h.toT, ms);
  flight.home = true;
}
const flyBack = (v) => (v.home ? flyHome(positions) : flyToView(v.pos, v.target));
// (where to see object i from: in front of its face (the slabs face +z), or a plot from in front and below its middle,
//  far enough to have it whole)
function viewOf(i, dist) {
  const nd = space.nodes[i];
  const p = new THREE.Vector3(positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]);
  let d = dist ?? (Array.isArray(nd.size) ? Math.max(9, nd.size[1] * 1.7) : nd.kind === "file" ? 5 : 9);
  if (nd.kind === "math") {
    const offset = new THREE.Vector3(0.38, 0.32, 1).setLength(dist ?? Math.max(12, d));
    return { to: p.clone().add(offset), toT: p };
  }
  // (on the ground: standing in front of it, on whatever is there, looking at it; in a room, on the stairs before its
  //  row, short of the row in front)
  if (onGround() && positions === PG) {
    const plot = nd.kind === "plot3d" || nd.scene;
    if (plot) d = Math.max(d, 12);
    else if (space.room && dist === undefined) d = Math.min(d, 5.5);
    const t = plot ? p.clone().add(new THREE.Vector3(0, 0, 1.4)) : p, z = p.z + d;
    return { to: new THREE.Vector3(p.x, groundAt(p.x, z) + EYE, z), toT: t };
  }
  if (nd.kind === "plot3d" || nd.scene) {
    const t = p.clone().add(new THREE.Vector3(0, 0, 1.4));
    return { to: t.clone().add(new THREE.Vector3(0, -8.5, 7.5)), toT: t };
  }
  return { to: p.clone().add(new THREE.Vector3(0, 0, d)), toT: p };
}
function flyTo(i, dist, remember = true) {
  if (remember) pushView();
  const { to, toT } = viewOf(i, dist);
  flyToView(to, toT, 900);
}
function go(from, to) {
  // (Back past the place a room was entered from: out of the room, to that place)
  if (from === history && history.at(-1)?.leave) {
    const v = leaveRoom();
    if (!v) return;
    const i = v.sel === null ? -1 : space.nodes.findIndex((n) => n.id === v.sel);
    if (i >= 0) showOverlay(space.nodes[i]); else closeOverlay();
    flyBack(v);
    return;
  }
  const v = from.pop();
  if (!v) return;
  to.push(viewNow());
  navButtons();
  const i = v.sel === null ? -1 : space.nodes.findIndex((n) => n.id === v.sel);
  if (i >= 0) showOverlay(space.nodes[i]); else closeOverlay();
  flyToView(v.pos, v.target);
}
const back = () => go(history, future);
const forward = () => go(future, history);
function stepFlight(now) {
  if (!flight) return;
  // (clamped below too: a frame's time can be a little before the flight's start, which flung the camera far out for
  //  that frame)
  const u = reduced.matches ? 1 : Math.max(0, Math.min(1, (now - flight.t0) / flight.ms)), e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
  // (walking: a blink: dark, there, light again; then standing where it left you)
  if (deskWalk && !flight.cruise && flight.ms > 1) {
    ui.fade.style.opacity = String(u < 0.5 ? u * 2 : (1 - u) * 2);
    if (u >= 0.5 && !flight.jumped) { camera.position.copy(flight.to); controls.target.copy(flight.toT); flight.jumped = true; land(); }
    if (u >= 1) { ui.fade.style.opacity = "0"; flight = null; }
    return;
  }
  // (an arc: up and over, so a long flight passes above the space instead of through it)
  const lift = Math.sin(Math.PI * (flight.cruise ? e : u)) * flight.from.distanceTo(flight.to) * 0.25;
  camera.position.lerpVectors(flight.from, flight.to, e).add(new THREE.Vector3(0, lift, 0));
  if (flight.cruise && u < 1) {
    // Interpolate heading separately so a flight starting facing away never flips through vertical.
    const a = new THREE.Spherical().setFromVector3(flight.fromT.clone().sub(flight.from));
    const b = new THREE.Spherical().setFromVector3(flight.toT.clone().sub(flight.to));
    const yaw = b.theta - a.theta;
    a.theta += Math.atan2(Math.sin(yaw), Math.cos(yaw)) * e;
    a.phi += (b.phi - a.phi) * e;
    a.radius += (b.radius - a.radius) * e;
    controls.target.setFromSpherical(a).add(camera.position);
  } else controls.target.lerpVectors(flight.fromT, flight.toT, e);
  if (u >= 1) { flight = null; if (deskWalk) land(); }
}
ui.back.onclick = back;
ui.fwd.onclick = forward;
ui.home.onclick = () => space && frame(positions, true);

// Ground / Float: the space on the ground (ground.js), or floating in the air as it was laid out; the objects move from
// one to the other
let morph = null;
function layoutButton() {
  ui.dims.hidden = space?.layout === "floating";
  ui.dims.textContent = onGround() ? "Float" : "Ground";
  ui.dims.title = onGround() ? "Float the space in the air, as laid out in 3D" : "Stand the space on the ground: a room as a grandstand, anything else on the floor";
}
function setGround(on) {
  if (!space || editing.active || on === onGround() || space.layout === "floating") return;
  groundPref = on;
  try { localStorage.setItem("space3d:layout", on ? "ground" : "float"); } catch {}
  if (morph) place(morph.to);
  // (the terraces go before the objects lift off them, and come after they have landed)
  if (terraces) terraces.visible = false;
  morph = { from: Float64Array.from(positions), to: on ? PG : P3, t0: performance.now(), ms: 1200 };
  layoutButton();
  placePosts();
}
ui.dims.onclick = () => setGround(!onGround());
function stepMorph(now) {
  if (!morph) return;
  const u = reduced.matches ? 1 : Math.max(0, Math.min(1, (now - morph.t0) / morph.ms)), e = u * u * (3 - 2 * u);
  const P = new Float64Array(morph.from.length);
  for (let i = 0; i < P.length; i++) P[i] = morph.from[i] + (morph.to[i] - morph.from[i]) * e;
  place(P);
  if (u >= 1) {
    const to = morph.to;
    morph = null;
    if (terraces) terraces.visible = onGround();
    place(to);
    frame(to, true);
  }
}

// ---------------------------------------------------------------- picking: hover, click for the sharp text
const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
function showHover() {
  ui.hover.textContent = hovered && !aiming ? hovered.title : "";
  if (aiming || !hovered || lowLook()) return;
  const tile = objects[space.nodes.indexOf(hovered)]?.userData.side.map;
  if (!tile) return;
  const line = document.createElement("div"), swatch = document.createElement("canvas");
  swatch.width = swatch.height = 32;
  swatch.getContext("2d").drawImage(tile.image, 0, 0, 32, 32);
  line.append(swatch, "About this pattern · " + tile.name);
  ui.hover.append(line);
}
// Outline just the slab, leaving its text and any live plot readable.
const outline = new THREE.Box3Helper(new THREE.Box3(), 0x70ffe0);
outline.visible = false;
scene.add(outline);
let hovered = null, down = null, aiming = false;
function pick(x, y) {
  mouse.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
  ray.setFromCamera(mouse, camera);
  if (destination && beacon.hit(ray)) return destination.nd;
  const hit = ray.intersectObjects(pickables, false)[0];
  return hit ? hit.object.userData.node : null;
}
function hover(nd) {
  if (nd === hovered) return;
  if (hovered) setGlow(hovered, 0);
  hovered = nd;
  outline.visible = aiming && !!nd;
  if (outline.visible) {
    const slab = objects[space.nodes.indexOf(nd)].children[0];
    outline.box.setFromObject(slab).expandByScalar(0.06);
    outline.material.color.set(themeName() === "dark" ? 0x70ffe0 : 0x00685e);
  }
  if (nd) setGlow(nd, aiming ? 0.08 : 0.25);
  canvas.style.cursor = nd && !aiming ? "pointer" : "";
  showHover();
  ui.aim.classList.toggle("hit", !!nd);
  ui.target.textContent = nd ? nd.title : "";
}
canvas.addEventListener("pointermove", (ev) => {
  if (locked()) return;
  if (aiming) aim(false);
  const nd = pick(ev.clientX, ev.clientY);
  // (over the floor, with no button held: where a click would take you)
  const fp = !editing.active && !nd && !ev.buttons && deskWalk ? floorAt(ev) : null;
  floorMark.visible = !!fp;
  if (fp) floorMark.position.copy(fp).setY(fp.y + 0.05);
  hover(nd);
});
canvas.addEventListener("pointerleave", () => { if (!aiming) hover(null); floorMark.visible = false; });
canvas.addEventListener("pointerdown", (ev) => { down = [ev.clientX, ev.clientY]; });
canvas.addEventListener("pointerup", (ev) => {
  if (editing.active) return;
  const start = down;
  down = null;
  if (locked()) { if (ev.button === 0) openTarget(); return; }
  // (a click, not the end of a drag)
  if (!start || Math.hypot(ev.clientX - start[0], ev.clientY - start[1]) > 4) return;
  const nd = pick(ev.clientX, ev.clientY);
  if (agent) {
    const hit = ray.intersectObject(agent.figure.group, true).find((h) => h.object.isMesh);
    if (hit && hit.distance < (ray.intersectObjects(pickables, false)[0]?.distance ?? Infinity)) { setChat(!!chatBox.hidden); return; }
  }
  if (nd && nd === destination?.nd) { tourStep(1); return; }
  if (nd) { openOverlay(nd); return; }
  // (a click beside the open drawer closes it, and only that; walking, a click on the floor goes there)
  if (!ui.overlay.hidden) { closeOverlay(); return; }
  closeOverlay();
  if (xr.presenting) return;
  const p = floorAt(ev);
  if (p && deskWalk) goToFloor(p);
  else if (!p && ev.pointerType === "mouse" && ev.button === 0) mouseLook();
});
function setGlow(nd, v) {
  const o = objects[space.nodes.indexOf(nd)];
  // (the selected object keeps its own glow)
  if (nd.id === selected && v < 0.4) v = 0.4;
  if (o) focus.mark(o, editing.active ? 0 : v);
}

// ---------------------------------------------------------------- selection: what the person is looking at, for agents
// (the selected object's id is in the address (#sel=ID), in window.space3d.selection, in a "space3d:select"
// event, and, when the space is shown in a frame (an agents chat's), in a message to the page around it)
let selected = null;
function setSelected(id) {
  if (id === selected) return;
  const old = selected;
  selected = id;
  for (const x of [old, id]) {
    const nd = x === null ? null : space.nodes.find((n) => n.id === x);
    if (nd) setGlow(nd, x === id ? 0.4 : nd === hovered ? 0.25 : 0);
    if (nd && x === id) {
      chime(880);
      if (popping) popping.slab.scale.setScalar(1);
      if (!reduced.matches) popping = { slab: objects[space.nodes.indexOf(nd)].children[0], start: performance.now() };
    }
  }
  edgeColors();
  tourPill();
  window.history.replaceState(null, "", location.pathname + location.search + (id === null ? "" : "#sel=" + encodeURIComponent(id)));
  const detail = selectionOf(id);
  dispatchEvent(new CustomEvent("space3d:select", { detail }));
  if (embedded && !detached && !editing.active) window.parent.postMessage({ sagebrush: "space-select", version: 1, selection: detail }, location.origin);
}
function selectionOf(id) {
  const nd = id === null ? null : space?.nodes.find((n) => n.id === id);
  return nd ? { id: nd.id, kind: nd.kind, title: nd.title, group: nd.group ?? null, space: ui.space.value,
    ...(scopes.length ? { room: roomPath() } : {}), ...(nd.path ? { path: nd.path } : {}), ...(nd.start ? { lines: [nd.start, nd.end] } : {}) } : null;
}

function openOverlay(nd) {
  // (the view left behind is remembered before the selection changes: Back returns to it, and to what it had open)
  pushView();
  showOverlay(nd);
  flyTo(space.nodes.indexOf(nd), undefined, false);
}
const linkLabels = (nd) => (space.room?.kind === "notebook" ? (nd.kind === "note" ? ["Explains", "Explained by"] : ["Read by", "Uses names from"]) : space.room && ROOM_KINDS.has(nd.kind) ? ["Calls and uses", "Called or used by"] : nd.kind === "file" || nd.kind === "dir" ? ["Imports", "Imported by"] : ["Links to", "Linked from"]);
const RUNS = ["python", "sage", "matlab", "magma"];
// (a notebook's cell in its room is read, not run here: it ran in its notebook, with the cells before it)
const language = (nd) => nd.kind === "math" ? nd.mode ?? "sage" : RUNS.includes(nd.lang) ? nd.lang : nd.kind === "plot3d" ? "sage" : "python";
const runnable = (nd) => (nd.kind === "code" || nd.kind === "plot3d" || nd.kind === "math") && !nd.cell;
let drawerNode = null;
function showOverlay(nd) {
  drawerNode = nd;
  if (aiming) releaseLook();
  let body = "";
  // (a guided tour's stop: its narration first, with Back, Next and End)
  const stop = tourStop(nd);
  if (stop) body += narration(stop);
  // (a room to enter: a directory, a Python or Sage file, a class, a space)
  const ek = enterKind(nd);
  if (ek) body += `<div class="enterbar"><button class="enter" title="Enter it (Enter)">${ek === "import" ? "Go there ▶" : "Enter ▶"}</button><span class="hint">${esc(ek === "import" ? ENTER_HINT.import + ": " + importTarget(nd).path : ENTER_HINT[ek] ?? "")}</span></div>`;
  else if (noRoomWhy(nd)) body += `<div class="hint noroom">${esc(noRoomWhy(nd))}</div>`;
  else if (nd.kind === "import" && space.tree) body += `<div class="hint noroom">It isn't in the repository (the standard library, or a package from elsewhere).</div>`;
  // (what it is for, before what it says)
  if (nd.summary) body += `<div class="summary md">${markdown(String(nd.summary), { texParens: true, remote: false })}</div>`;
  // (the code the drawer shows: drawn into its <code> as text, by the one highlighter, once the drawer is built)
  let codeShown: string | null = null;
  if (nd.kind === "dir") body += `<div class="label">Inside</div><pre class="code">${esc(nd.text ?? "")}</pre>`;
  else if (ROOM_KINDS.has(nd.kind)) {
    codeShown = String(nd.text ?? "");
    body += `<div class="meta">${esc([nd.lang, nd.start ? `lines ${nd.start}–${nd.end}` : "", space.room?.path].filter(Boolean).join(" · "))}</div>` +
      `<pre class="code"><code></code></pre>` +
      (nd.kind === "import" && nd.names?.length ? `<div class="hint">Names it brings in: ${esc(nd.names.join(", "))}</div>` : "");
  } else if (nd.cell) {
    codeShown = String(nd.text ?? "");
    body += `<div class="meta">${esc([nd.lang, space.room?.path].filter(Boolean).join(" · "))}</div>` +
      `<pre class="code"><code></code></pre>` +
      `<div class="label">Output, as the notebook last showed it</div><div class="output">${outputHtml(nd)}</div>`;
  } else if (nd.kind === "note") body += `<div class="md">${markdown(String(nd.text ?? ""), { texParens: true, remote: false })}</div>`;
  else if (runnable(nd)) {
    const isMath = nd.kind === "math", mode = language(nd);
    body += `<div class="runbar"><select class="mode" title="The language"${LOOK ? " disabled" : ""}>${(isMath ? ["sage", "python"] : RUNS).map((m) => `<option${m === mode ? " selected" : ""}>${m}</option>`).join("")}</select>` +
      `<button class="run" title="Run (Shift+Enter)">▶ Run</button><button class="stop" title="Stop" hidden>■ Stop</button><span class="runstate"></span></div>` +
      `<div class="code-edit"></div>` + (isMath ?
        `<p class="hint">Up to ${nd.resolution ?? 40} points · ${seconds(nd)} s budget. Each pass runs the code again. Finish with a 3D surface.</p>` :
      `<div class="bind"><select class="surface" aria-label="Surface"></select><button class="use">Use as texture</button></div>` +
      `<p class="hint kept">Your edits and runs here are kept in this browser, on this site.</p><div class="label">Output</div><div class="output">${outputHtml(nd)}</div>` +
      (nd.kind === "plot3d" || nd.scene ? `<p class="hint">A 3D plot is a real object in the space: drag to turn around it. Edit its code and run it to change it.</p>` : ""));
  } else {
    // (a file whose text is elsewhere (`src`): fetched now, and the drawer drawn again when it comes; not a notebook's
    //  or a board's, which are read only when entered)
    const pending = nd.src && !nd._full && nd.doc !== "notebook" && nd.doc !== "board";
    // (only if it is still this object, in this space: ids repeat from room to room)
    const still = () => selected === nd.id && space.nodes.includes(nd) && !ui.overlay.hidden;
    if (pending) fullText(nd).then(() => { if (still()) showOverlay(nd); }, (e) => {
      const h = ui.overlay.querySelector<HTMLElement>(".fetching");
      if (h && still()) h.textContent = "couldn't fetch its text: " + (e?.message ?? e);
    });
    const shown = String(nd.text ?? "").split("\n"), cut = shown.length > MAX_SHOWN;
    if (!(pending && !nd.text)) codeShown = cut ? shown.slice(0, MAX_SHOWN).join("\n") : String(nd.text ?? "");
    body += `<div class="meta">${esc(nd.lang ?? "")}${Number(nd.lines) > 0 ? " · " + Number(nd.lines) + " lines" : ""}</div>` +
      (pending && !nd.text ? `<div class="hint fetching">fetching its text…</div>` :
        `<pre class="code"><code></code></pre>`) +
      (cut ? `<div class="hint">(its first ${MAX_SHOWN} lines of ${shown.length})</div>` : !pending && shownLines(nd) < Number(nd.lines) ? `<div class="hint">(its first ${shownLines(nd)} lines of ${Number(nd.lines)})</div>` : "");
  }
  const links = (label, list) => list.length ? `<div class="label">${label} (${list.length})</div><ul class="links">${list.map((m) => `<li><a href="#" data-i="${space.nodes.indexOf(m)}">${esc(m.title)}</a></li>`).join("")}</ul>` : "";
  const [outL, inL] = linkLabels(nd);
  ui.overlay.innerHTML = `<div class="grip" title="Drag to resize"></div><button class="close" title="Close (Esc)">×</button><h2>${esc(nd.title)}</h2>${body}${links(outL, nd._out)}${links(inL, nd._in)}`;
  const codeEl = ui.overlay.querySelector<HTMLElement>("pre.code code");
  if (codeEl && codeShown !== null) drawCode(codeEl, codeShown, nd.lang);
  if (space.room) linkNames(codeEl, nd);
  const eb = ui.overlay.querySelector<HTMLElement>(".enter");
  if (eb) eb.onclick = () => enterRoom(nd);
  grip(ui.overlay.querySelector<HTMLElement>(".grip"));
  if (runnable(nd)) mountRunner(nd);
  typeset(ui.overlay);
  ui.overlay.hidden = false;
  if (nd.kind === "math") math.refresh(nd);
  root.classList.add("reading");
  ui.overlay.scrollTop = 0;
  viewOffset();
  ui.overlay.querySelector<HTMLElement>(".close").onclick = closeOverlay;
  for (const a of ui.overlay.querySelectorAll<HTMLElement>("a[data-i]")) a.onclick = (e) => { e.preventDefault(); openOverlay(space.nodes[+a.dataset.i]); };
  for (const b of ui.overlay.querySelectorAll<HTMLElement>("button[data-tour]")) b.onclick = () => tourAction(b.dataset.tour);
  // A default program has no board to select or report to an embedding page.
  setSelected(space.nodes.includes(nd) ? nd.id : null);
  if (runningNode === nd && nd.kind !== "math") runState(nd, "running…", true);
}
// ---------------------------------------------------------------- guided tours (the space's `tours`)
// i is the stop last shown (-1 at launch). Back revisits a stop without losing earned progress.
let tour = null, destination = null;
const pin = part<HTMLButtonElement>("pin");
const beacon = waypoint(scene, camera, pin, part("compass"));
function toursOf(s = space) {
  if (!Array.isArray(s?.tours)) return [];
  const ids = new Set(s.nodes.map((n) => n.id));
  return s.tours.filter((t) => Array.isArray(t?.steps)).map((t) => ({
    ...t, steps: t.steps.filter((st) => st && ids.has(st.node)),
  })).filter((t) => t.steps.length);
}
const tourKey = (t) => "space3d:quest:" + JSON.stringify([spaceName, t.id ?? t.title, t.steps.map((st) => st.node)]);
function refreshTour(next) {
  const t = toursOf(next).find((x) => tourKey(x) === tourKey(tour.t));
  if (t) { tour.space = next; tour.t = t; } else clearTour();
}
function progress(t) {
  try {
    const v = JSON.parse(localStorage.getItem(tourKey(t)));
    if (Number.isInteger(v?.done) && v.done > 0 && v.done <= t.steps.length && Number.isFinite(v.ms) && v.ms >= 0) return v;
  } catch {}
  return { done: 0, ms: 0 };
}
function saveTour() {
  if (!tour?.key) return;
  try {
    if (tour.done) localStorage.setItem(tour.key, JSON.stringify({ done: tour.done, ms: tour.ms }));
    else localStorage.removeItem(tour.key);
  } catch {}
}
function tourStop(nd) {
  if (!tour || space !== tour.space) return null;
  const st = tour.t.steps[tour.i];
  return st && st.node === nd.id ? { title: tour.t.title ?? "Tour", i: tour.i, n: tour.t.steps.length, text: st.text ?? "" } : null;
}
function meter(completed = false) {
  const n = tour.t.steps.length, done = tour.done;
  return `<div class="questline"><span class="badge" aria-hidden="true">${completed ? "✓" : "◆"}</span>` +
    `<span>${completed ? "Reached · " : ""}${esc(tour.t.title ?? "Quest")}</span><b>${done} of ${n}</b></div>` +
    `<progress value="${done}" max="${n}" aria-label="Quest progress"></progress>`;
}
function narration(stop) {
  const last = stop.i + 1 === stop.n, seconds = Math.floor(tour.ms / 1000);
  const summary = last ? `<strong class="finish">You explored ${esc(space.title ?? stop.title)}</strong>` +
    `Quest complete · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")} elapsed` : "";
  return `<div class="tourcard" role="status">${meter(true)}${summary}<div class="md">${markdown(String(stop.text), { texParens: true, remote: false })}</div>` +
    `<div class="tourbar"><button data-tour="${last ? "replay" : "seek"}" class="next">${last ? "↻ Replay" : "Find next ◆"}</button>` +
    `<button data-tour="-1"${stop.i === 0 ? " disabled" : ""}>◀︎ Back</button>` +
    `<button data-tour="1" title="Skip ahead (N)">${last ? "Finish" : "Next ▶︎"}</button><button data-tour="end">End tour</button></div></div>`;
}
function startTour(t, replay = false) {
  const home = tour?.space ?? space;
  const k = scopes.findIndex((s) => s.space === home);
  if (k >= 0) leaveTo(k);
  if (home !== space) return;
  const saved = progress(t);
  if (replay || saved.done === t.steps.length) {
    saved.done = saved.ms = 0;
    frame(positions, true);
  }
  const unfold = tour?.unfold || !root.classList.contains("folded");
  tour = { t, i: saved.done - 1, space, key: tourKey(t), done: saved.done, ms: saved.ms, since: performance.now(), unfold };
  saveTour();
  ui.tour.blur();
  setFold(true);
  closeOverlay();
  renderTours();
}
function tourAction(action) {
  if (!tour) return;
  if (action === "end") endTour();
  else if (action === "replay") startTour(tour.t, true);
  else if (action === "seek") {
    closeOverlay();
    // Face the beacon without moving. W now takes you towards it, including in flight.
    if (destination) {
      flight = null;
      controls.target.copy(destination.object.position);
      controls.update();
    }
  } else tourStep(+action);
}
// (delta 0: back to the stop shown, from wherever you went meanwhile)
function tourStep(delta, arrived = false) {
  if (!tour) return null;
  // (in a room entered during the tour: out to the tour's space first)
  if (space !== tour.space) {
    const k = scopes.findIndex((s) => s.space === tour.space);
    if (k < 0) { endTour(); return null; }
    leaveTo(k);
    if (space !== tour.space) return null; // (still entering a room: try again then)
  }
  const steps = tour.t.steps, i = tour.i + delta;
  if (i >= steps.length) { endTour(); return null; }
  if (i < 0) return null;
  tour.i = i;
  const earned = i >= tour.done;
  if (earned) {
    tour.done = i + 1;
    const now = performance.now();
    tour.ms += now - tour.since;
    tour.since = now;
    saveTour();
  }
  const nd = space.nodes.find((n) => n.id === steps[i].node);
  if (!xr.presenting) {
    // A player can arrive behind a sign or inside a plot. Frame it just as a click does.
    if (arrived) held.clear();
    openOverlay(nd);
    if (earned && !reduced.matches) {
      const burst = part("burst");
      const r = ui.overlay.getBoundingClientRect();
      burst.style.left = (phone.matches ? innerWidth : r.left) / 2 + "px";
      burst.style.top = (phone.matches ? r.top : innerHeight) / 2 + "px";
      burst.animate([
        { transform: "scale(.25)", opacity: 0 },
        { transform: "scale(1)", opacity: 1, offset: .35 },
        { transform: "scale(1.55) rotate(15deg)", opacity: 0 },
      ], { duration: 850, easing: "ease-out" });
    }
  }
  renderTours();
  return { nd, ...tourStop(nd) };
}
function clearTour() {
  if (tour?.unfold) setFold(false);
  tour = null;
}
function endTour() {
  clearTour();
  renderTours();
  if (selected !== null && !ui.overlay.hidden) showOverlay(space.nodes.find((n) => n.id === selected));
}
function renderTours() {
  tourPill();
  const sel = ui.tour, ts = toursOf(tour ? tour.space : space);
  sel.hidden = !ts.length;
  sel.innerHTML = `<option value="">${tour ? "Quest · " + esc(tour.t.title ?? "") : "◆  Guided tours · Choose a quest…"}</option>` +
    ts.map((t, k) => {
      const { done } = progress(t), n = t.steps.length;
      const hint = done === n ? "✓ Replay" : done ? `Resume · ${done} of ${n}` : `${n} stops`;
      return `<option value="${k}">${esc(t.title ?? "Tour " + (k + 1))} (${hint})</option>`;
    }).join("") + (tour ? `<option value="end">End the tour</option>` : "");
}
// Away from a stop, the panel offers a return to it or a skip to the next one.
function tourPill() {
  const el = ui.tourpill;
  beacon.hide();
  destination = null;
  const st = tour && tour.t.steps[tour.i];
  const atStop = !!st && space === tour.space && selected === st.node && !ui.overlay.hidden;
  el.hidden = !tour || atStop;
  if (el.hidden) return;
  const next = tour.t.steps[tour.i + 1];
  if (next && tour.space === space && ui.overlay.hidden) {
    const index = space.nodes.findIndex((n) => n.id === next.node);
    const nd = space.nodes[index];
    destination = { nd, object: objects[index], height: sizeOf(nd)[1] };
    pin.textContent = String(tour.i + 2);
    pin.title = `Reach ${nd.title ?? nd.id}`;
  }
  el.innerHTML = meter() + (destination ? `<div class="destination">${esc(destination.nd.title ?? destination.nd.id)}</div>` : "") +
    `<div class="tourbar">${destination && !st ? "<small>Walk, fly or tap the beacon</small>" : ""}` +
    (st ? `<button data-t="0" title="Back to the tour's stop">Back to the tour</button>` : "") +
    `<button data-t="1" class="next" title="Skip ahead (N)">${next ? "Next ▶︎" : "Finish"}</button><button data-t="end" title="End the tour">End tour</button></div>`;
  for (const b of el.querySelectorAll<HTMLElement>("button")) b.onclick = () => tourAction(b.dataset.t);
}
pin.onclick = () => { if (destination) tourStep(1); };
// Fast flight can cross the whole arrival radius in one frame. Check that segment too,
// but never collect a stop in passing on an automatic flight or during a layout change.
const path = new THREE.Line3(), nearest = new THREE.Vector3();
function stepQuest() {
  const p = destination.object.position;
  beacon.draw(p, destination.height);
  if (flight || morph || helpShown) return;
  path.end.copy(camera.position);
  if (path.distanceSq()) path.closestPointToPoint(p, true, nearest);
  else nearest.copy(path.end);
  if (p.distanceTo(nearest) <= 5.5) tourStep(1, true);
}
ui.tour.onchange = () => {
  const v = ui.tour.value;
  if (v === "end") { ui.tour.blur(); endTour(); }
  else if (v !== "") startTour(toursOf(tour ? tour.space : space)[+v]);
  else renderTours();
};

// (math: KaTeX, the site's /sagebrush-math.js, loaded the first time a note has some)
let mathModule = null;
function typeset(el) {
  if (!el.querySelector(".math[data-tex]")) return;
  // (a URL made here, so the bundler leaves the module to the browser: the site's own, as web/code/boot.ts loads its page)
  const url = new URL("/sagebrush-math.js", location.href).href;
  mathModule ??= import(url);
  mathModule.then((m) => m.typeset(el)).catch(() => {});
}
const shownLines = (nd) => String(nd.text ?? "").split("\n").length;
const isBase64 = (s) => typeof s === "string" && /^[A-Za-z0-9+/]*={0,2}$/.test(s);
function closeOverlay() { drawerNode = null; ui.overlay.hidden = true; root.classList.remove("reading"); viewOffset(); if (space) setSelected(null); tourPill(); }
// (while the overlay covers the right of the screen, the view is shifted so what it is about stays in the free part)
// (on a phone the overlay is a sheet along the bottom: the view is shifted up instead)
const phone = matchMedia("(max-width: 700px)");
function viewOffset() {
  const r = ui.overlay.hidden ? null : ui.overlay.getBoundingClientRect();
  if (r && phone.matches) camera.setViewOffset(innerWidth, innerHeight, 0, (r.height + 8) / 2, innerWidth, innerHeight);
  else if (r) camera.setViewOffset(innerWidth, innerHeight, (r.width + 12) / 2, 0, innerWidth, innerHeight);
  else camera.clearViewOffset();
  camera.updateProjectionMatrix();
}
addEventListener("resize", viewOffset);

// ---------------------------------------------------------------- rooms: entering an object
// A directory, a Python or Sage file, a class, or a space in a file is entered: it opens as a space of its own (a
// room: treeroom.js, pyroom.js), Back past where you entered leaves it, and the title shows the rooms you are in, each
// a way back out.  `scopes`: the spaces left on the way in, outermost first, with their places.
const scopes = [];
let spaceName = "", focusNode = null; // (focusNode: what an import named, arrived at)
// (the entry under way, and the space written again meanwhile, shown once it is over; another space ends the entry)
let entry: { refreshed: (() => void) | null } | null = null;
const MAX_SHOWN = 4000; // (lines of a file the drawer highlights)
const ENTER_HINT = { dir: "Its folders and files, and what imports what", python: "Its functions and classes, and what calls what",
  import: "Through to the file it imports", js: "Its functions and classes, and what calls what", class: "Its methods, and which calls which",
  space: "The space it holds" };
// (an import in a file's room, when the space knows the repository: the file it leads to, or null)
function importTarget(nd) {
  if (nd?.kind !== "import" || !space?.tree || space.room?.kind !== "file") return null;
  const from = String(space.room.path), lang = codeOf(from);
  if (lang === "js") return jsResolve ? jsResolve(space.tree, from, nd.js?.spec ?? String(nd.title)) : null;
  return resolveImport(space.tree, from, String(nd.title), nd.imported ?? []);
}
// (why a file has no room: its language has no parser here yet)
function noRoomWhy(nd) {
  if (nd?.kind !== "file" || enterKind(nd)) return null;
  if (nd.doc === "board" || nd.doc === "notebook") return "No room for it yet: open it in its editor.";
  const lang = nd.lang || "";
  const NAMES = { matlab: "MATLAB", magma: "Magma", rust: "Rust" };
  const name = /\.(pyx|pxd|pxi)$/.test(String(nd.path ?? nd.title ?? "")) ? "Cython" : NAMES[lang];
  return name ? `No room for ${name} files yet: Python, Sage, JavaScript and TypeScript files can be entered so far.` : null;
}
// (what can be entered: a folder of the space's tree, a file of a language with a parser here, a class in a file's
//  room, an import that leads to a file of the tree, and a space in a file)
function enterKind(nd) {
  if (!nd) return null;
  if (importTarget(nd)) return "import";
  if (nd.enter?.kind === "dir" && space?.tree) return "dir";
  if (nd.enter?.kind === "class" && typeof space?._text === "string") return "class";
  if (nd.kind !== "file") return null;
  const p = String(nd.path ?? nd.title ?? "");
  // (a file is parsed whole: its text fetched from `src`, or all of it in the space)
  const whole = !!nd.src || !(Number(nd.lines) > shownLines(nd));
  // (by its name; by its language only when its title isn't a file name: a .pyx is Cython, which Python's grammar refuses)
  if ((/\.(py|sage)$/.test(p) || (!/\.\w+$/.test(p) && (nd.lang === "python" || nd.lang === "sage"))) && whole) return "python";
  if (codeOf(p) && whole) return codeOf(p);
  if (/\.space\.json$/.test(p) && whole) return "space";
  if (nd.doc === "notebook" && nd.src) return "notebook";
  return null;
}
// (the JS import resolver: set when its module first loads, enterRoom)
let jsResolve = null;
async function loadResolvers() {
  if (codeOf(String(space?.room?.path ?? "")) === "js" && !jsResolve) jsResolve = (await import("./jsroom.ts")).resolveJs;
}
// (a file's whole text: from its `src` (a file of this site, or of the person's workspace, which the page that opened
//  this view reads for it), once; the faces drawn again with it)
const fetched = new Map();
// (the text each object had before: Back puts it back, or a folder whose files were opened could pass the limits)
const excerpts = new WeakMap<object, { short: unknown; full: string }>();
// (and the whole texts by their `src`: searched still, once Back put the short one back, while it is the same)
const whole = new Map<string, { short: unknown; full: string }>();
async function fullText(nd) {
  if (!nd.src || nd._full) return String(nd.text ?? "");
  const src = String(nd.src), mine = src.startsWith("workspace:");
  const key = mine ? src : readable(src).href;
  if (!fetched.has(key)) fetched.set(key, mine ? askPage(decodeURIComponent(src.slice("workspace:".length))) : readText(readable(src)));
  let text;
  try { text = await fetched.get(key); } catch (e) { fetched.delete(key); throw e; }
  // (asked for twice, by two clicks say: the first answer put it there)
  if (nd._full) return String(nd.text ?? "");
  const both = { short: nd.text, full: text };
  excerpts.set(nd, both);
  whole.set(src, both);
  nd.text = text; nd._full = true;
  const o = objects[space.nodes.indexOf(nd)];
  if (o) { for (const t of o.userData.tex) t?.dispose(); o.userData.tex = []; o.userData.level = -1; }
  return text;
}
// (a file of the person's workspace: asked of the page that opened this view (web/workspace/space3d.ts), by its path in
//  the tree that page sent; the answer is a "space-file", of at most LIMITS.bytes, or the reason it can't be read)
const asked = new Map<number, { resolve: (t: string) => void; reject: (e: Error) => void }>();
let askSeq = 0;
function askPage(path: string): Promise<string> {
  if (!embedded) return Promise.reject(new Error("only the page that opened this view reads your files"));
  return new Promise((resolve, reject) => {
    const id = ++askSeq;
    asked.set(id, { resolve, reject });
    window.parent.postMessage({ sagebrush: "space-read", version: 1, id, path }, location.origin);
    setTimeout(() => { if (asked.delete(id)) reject(new Error("the page didn't answer")); }, 60000);
  });
}
function answered(m) {
  const a = asked.get(m.id);
  if (!a) return;
  asked.delete(m.id);
  if (typeof m.text !== "string") return a.reject(new Error(String(m.error ?? "couldn't read it").slice(0, 300)));
  if (utf8Bytes(m.text) > LIMITS.bytes) return a.reject(new Error("it's too large to show here"));
  a.resolve(m.text);
}
async function roomFor(nd, k) {
  if (k === "dir") return checkSpace(treeRoom(space.tree, nd.enter.path));
  if (k === "notebook") {
    // (a notebook of the workspace: its cells, as the page sent them)
    let nb;
    try { nb = JSON.parse(await fullText(nd)); } catch { throw new Error("it isn't a notebook"); }
    if (nb?.format !== "sagebrush-notebook-cells" || !Array.isArray(nb.cells)) throw new Error("it isn't a notebook");
    const { notebookRoom } = await import("./nbroom.ts");
    const r = notebookRoom(nb, { path: String(nd.path ?? nd.title) });
    if (space.tree) r.tree = space.tree;
    return r;
  }
  if (k === "import") {
    // (through the portal: the imported file's own room, its text read as any file's, from this site)
    const { path, sub } = importTarget(nd), tree = space.tree;
    const target = { kind: "file", path, title: path, lang: codeOf(path) ?? "", text: "", src: tree.base + path.split("/").map(encodeURIComponent).join("/") };
    const text = await fullText(target);
    const r = await codeRoom(text, path);
    r._text = text; r.tree = tree;
    // (one name taken from a module (not a submodule of it): arriving at it)
    if (!sub && (nd.imported ?? []).length === 1) r._focus = nd.imported[0];
    return r;
  }
  if (k === "space") {
    const s = checkSpace(JSON.parse(await fullText(nd)));
    if (!(Array.isArray(s.nodes) || s.tree)) throw new Error("it has no objects");
    return s;
  }
  // (a file, or a class (a module, a function) in the file whose room this is)
  const text = k === "class" ? space._text : await fullText(nd);
  const path = k === "class" ? space.room.path : String(nd.path ?? nd.title);
  const scope = k === "class" ? (nd.enter.scope ?? [nd.enter.name]) : null;
  const r = await codeRoom(text, path, scope, k === "class" ? space.room.lang : nd.lang);
  r._text = text;
  // (the repository goes along, so its imports lead on)
  if (space.tree) r.tree = space.tree;
  return r;
}
let refusal: string | null = null; // (why an object wasn't entered: said until something else is, load)
async function enterRoom(nd, direct = false) {
  const k = enterKind(nd);
  if (!k || entry || editing.active || editing.loading || editing.saving) return false;
  const mine = entry = { refreshed: null };
  editing.busy(true);
  ui.status.textContent = "entering " + shortTitle(nd) + "…";
  const from = space, P = P3 ? Float64Array.from(P3) : null;
  let pushed = false;
  try {
    const room = await roomFor(nd, k);
    // (another space was picked while the file was fetched or parsed: not entered. The same one written again waits, embed)
    if (space !== from) return false;
    // (where Back will bring you out: here; in a headset, where the camera is isn't a place in the space, so the outer
    //  space's view of everything)
    const here = xr.presenting ? (() => { const h = homeView(positions); return { pos: h.to.clone(), target: h.toT.clone(), sel: null }; })() : viewNow();
    scopes.push({ space: from, P });
    // (direct entry may precede even the first frame: Back wants the folder's home view, not the initial camera)
    history.push(direct ? { home: true, leave: true } : { ...here, leave: true });
    future.length = 0;
    pushed = true;
    await load(spaceName, room, false, { room: true });
    await loadResolvers();
    if (!ui.overlay.hidden && selected !== null) showOverlay(space.nodes.find((n) => n.id === selected));
    xr.roomChanged();
    focusNode = room._focus ? space.nodes.find((n) => n.name === room._focus) ?? null : null;
    if (focusNode && !xr.presenting) openOverlay(focusNode);
    return true;
  } catch (e) {
    if (entry !== mine) return false; // (another space is shown by now)
    if (pushed) {
      // (half in: back out to where you were)
      scopes.pop();
      const k2 = history.findLastIndex((v) => v.leave);
      if (k2 >= 0) history.length = k2;
      try { await load(spaceName, from, false, { room: true, P }); } catch {}
    }
    ui.status.textContent = refusal = "couldn't enter " + shortTitle(nd) + ": " + (e?.message ?? e);
    return false;
  } finally {
    // (the same space written again meanwhile: shown now, or, once inside, what Back leads out to)
    const show = entry === mine ? mine.refreshed : null;
    if (entry === mine) entry = null;
    if (!entry) editing.busy(false);
    show?.();
  }
}
// (out of the room you are in, to the space around it, as it was; returns where you were in it when you entered)
function leaveRoom() {
  if (entry) return null;
  const s = scopes.pop();
  if (!s) return null;
  const k = history.findLastIndex((v) => v.leave);
  const v = k >= 0 ? history[k] : null;
  if (k >= 0) history.length = k;
  future.length = 0;
  // (the space you come back to is checked again, as any space is, without what drawing it added: its objects' links
  //  to each other (_in, _out), which load draws anew, and the whole text of a file opened, fetched again if asked. Refused (it was changed meanwhile, past the limits), you stay in
  //  the room you are in)
  for (const n of Array.isArray(s.space?.nodes) ? s.space.nodes : []) if (n && typeof n === "object") {
    delete n._in; delete n._out;
    const was = excerpts.get(n);
    // (not one edited since)
    if (was && n.text === was.full) { delete n._full; if (was.short === undefined) delete n.text; else n.text = was.short; }
  }
  load(spaceName, s.space, false, { room: true, P: s.P }).catch((e) => { scopes.push(s); fail(e); });
  xr.roomChanged();
  // (frame the folder as it is now, including any update while inside)
  if (v?.home) {
    const h = homeView(positions);
    return { pos: h.to, target: h.toT, sel: null, home: true };
  }
  return v ?? { pos: camera.position.clone(), target: controls.target.clone(), sel: null };
}
function leaveTo(k) {
  if (entry) return;
  let v = null;
  while (scopes.length > k) v = leaveRoom() ?? v;
  if (v) flyBack(v);
}
function labelOf(s) {
  const r = s.room;
  if (!r) return s.title ?? spaceName;
  if (r.kind === "dir") return r.path ? r.path.split("/").pop() + "/" : s.tree?.name ?? s.title ?? "the top";
  if (r.kind === "file") return String(r.path).split("/").pop();
  // (a Python class by its name; an impl block, trait, module, JS class or function as it is called)
  if (r.kind === "class") return /^(impl|trait|mod|class) |\(\)$/.test(String(r.name)) ? String(r.name) : "class " + r.name;
  if (r.kind === "notebook") return String(r.path).split("/").pop();
  return s.title ?? "";
}
const roomPath = () => [...scopes.map((s) => labelOf(s.space)), labelOf(space)].join(" › ");
// (the title: the rooms you are in, each a link back out to it)
function crumbs() {
  const all = [...scopes.map((s) => s.space), space];
  ui.title.innerHTML = all.map((s, k) => (k < all.length - 1 ? `<a href="#" data-k="${k}">${esc(labelOf(s))}</a>` : `<span>${esc(labelOf(s))}</span>`)).join(" › ");
  ui.title.title = space.summary ? texToText(space.summary) : "";
  for (const a of ui.title.querySelectorAll<HTMLElement>("a[data-k]")) a.onclick = (e) => { e.preventDefault(); leaveTo(+a.dataset.k); };
}
// (in a room's code: each name of another object in it a link there; not inside strings and comments)
function linkNames(code, nd) {
  if (!code) return;
  const names = new Map();
  space.nodes.forEach((m, i) => {
    if (m !== nd && m.name && !names.has(m.name)) names.set(m.name, i);
    if (m.kind === "import" || m.kind === "block") for (const n of m.names ?? []) if (n !== "*" && !names.has(n)) names.set(n, i);
  });
  if (!names.size) return;
  const plain = [...names.keys()].filter((n) => /^\w+$/.test(n));
  // (and in a class's room, a method named through self or cls)
  const own = space.room?.kind === "class" ? "|(?<=\\b(?:self|cls)\\.)(\\w+)(?!\\w)" : "";
  const re = new RegExp(`(?<![\\w.])(${plain.length ? plain.join("|") : "(?!)"})(?!\\w)${own}`, "g");
  const walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT), texts = [];
  while (walker.nextNode()) texts.push(walker.currentNode);
  for (const t of texts) {
    if (t.parentElement.closest(".hs, .hc")) continue;
    const s = t.nodeValue, frag = document.createDocumentFragment();
    let at = 0, any = false;
    for (const m of s.matchAll(re)) {
      const name = m[1] ?? m[2], i = names.get(name);
      if (i === undefined) continue;
      any = true;
      frag.append(s.slice(at, m.index));
      const a = Object.assign(document.createElement("a"), { href: "#", className: "ref", textContent: name, title: "Go to " + space.nodes[i].title });
      a.dataset.i = i;
      frag.append(a);
      at = m.index + name.length;
    }
    if (!any) continue;
    frag.append(s.slice(at));
    t.replaceWith(frag);
  }
}

// ---------------------------------------------------------------- running code: edit, Run, and the space follows
// (an object's output: its text, its figure (SVG), and, for a 3D plot, a note that the object in the space is it)
function outputHtml(nd) {
  let h = "";
  if (nd.output) h += `<pre class="out${nd.outputError ? " err" : ""}">${esc(nd.output)}</pre>`;
  if (nd.svg) h += `<img class="fig" alt="the figure" src="data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(nd.svg)))}">`;
  if (isBase64(nd.png)) h += `<img class="fig" alt="the figure" src="data:image/png;base64,${nd.png}">`;
  if (nd.scene) h += `<p class="hint">Its 3D plot is the object in the space.</p>`;
  return h || `<p class="hint">${LOOK ? NOT_RUN : "Not run yet."}</p>`;
}
function mountRunner(nd) {
  const box = ui.overlay, out = box.querySelector<HTMLElement>(".output"), state = box.querySelector<HTMLElement>(".runstate");
  const mode = box.querySelector<HTMLSelectElement>(".mode"), runB = box.querySelector<HTMLElement>(".run"), stopB = box.querySelector<HTMLElement>(".stop");
  if (nd.kind === "math") {
    const ed = editor(box.querySelector<HTMLElement>(".code-edit"), {
      value: nd.code, lang: mode.value, onRun: go, onChange: () => change(),
    });
    function change(modeChanged = false) {
      const next = { code: ed.value, mode: mode.value };
      if (modeChanged ? next.mode === language(nd) : next.code === nd.code) return;
      if (editing.loading || (!scopes.length && editing.code(space.nodes.indexOf(nd), next, modeChanged) === false)) {
        ed.value = nd.code; mode.value = language(nd);
        return;
      }
      if (modeChanged) nd.mode = ed.lang = mode.value;
      else nd.code = ed.value;
      unindexed = true;
      clearOutput(nd);
      math.edited(nd);
    }
    mode.onchange = () => change(true);
    runB.onclick = go;
    stopB.onclick = () => math.cancel(nd);
    return;
  }
  const use = box.querySelector<HTMLButtonElement>(".use");
  use.textContent = (nd.svg || nd.png) && !nd.outputError ? "Use as texture" : "Run & use as texture";
  const ed = editor(box.querySelector<HTMLElement>(".code-edit"), {
    value: nd.text ?? "", lang: mode.value,
    onRun: () => go(),
    onChange: (v) => {
      const before = nd.text;
      if (v === (before ?? "")) return;
      nd.text = v;
      if (!edited()) ed.value = nd.text = before ?? "";
    },
  });
  mode.onchange = () => {
    const before = nd.lang;
    if (mode.value === language(nd)) return;
    nd.lang = mode.value;
    if (!edited(true)) { nd.lang = before; mode.value = language(nd); }
    ed.lang = mode.value;
  };
  function edited(modeChanged = false) {
    const i = space.nodes.indexOf(nd);
    if (editing.loading) return false;
    if (!scopes.length && editing.code(i, nd, modeChanged) === false) return false;
    if (!scopes.length && i < 0) space.textures = editing.document.textures;
    if (runningNode === nd) runAbort?.abort();
    unindexed = true;
    layers.cancel(nd, "Earlier output · Run to update");
    if (objects[i]?.userData.plot) setPlot(objects[i], null);
    clearOutput(nd);
    if (objects[i]) {
      const u = objects[i].userData;
      for (const t of u.tex) t?.dispose();
      u.tex = []; u.level = -1;
    }
    use.textContent = "Run & use as texture";
    out.innerHTML = '<p class="hint">Run to update the output.</p>';
    keep(nd);
    return true;
  }
  layers.mount(box, nd, go);
  async function go() {
    if (runningNode === nd) return;
    await runNode(nd);
  }
  runB.onclick = go;
  stopB.onclick = () => runAbort?.abort();
}
// Running an object's code: its output, figure and 3D plot kept on it, its face drawn again, and the overlay (when it
// shows this object) following along. The overlay's Run and Run all both come here.
let runningNode = null, runAbort: AbortController | null = null;
// Each object's latest run. One that a newer run of the same object replaced (Run, then Run all) leaves the output and
// the buttons to that one.
const latestRun = new WeakMap<object, AbortController>();
const replaced = (nd, abort) => latestRun.get(nd) !== abort;
// (a math object's own run that goes on while Run all runs another)
let refining: AbortController | null = null;
function stopRuns() {
  runAbort?.abort();
  refining?.abort();
  refining = null;
}
const shownRunner = (nd) => (!ui.overlay.hidden && drawerNode === nd && ui.overlay.querySelector<HTMLElement>(".runbar") ? ui.overlay : null);
function runState(nd, text, busy) {
  const box = shownRunner(nd);
  if (!box) return;
  box.querySelector<HTMLElement>(".runstate").textContent = text;
  box.querySelector<HTMLButtonElement>(".run").disabled = busy;
  box.querySelector<HTMLElement>(".stop").hidden = !busy;
  const use = box.querySelector<HTMLButtonElement>(".use");
  if (!use) return;
  use.disabled = busy;
  use.textContent = (nd.svg || nd.png) && !nd.outputError ? "Use as texture" : "Run & use as texture";
}
// A person's own run lasts until they stop it. The headset's panel has no Stop, so runs there keep the 30 s limit.
async function runNode(nd, all = false) {
  if (LOOK) return;
  const mode = language(nd);
  const t0 = performance.now();
  const current = layers, text = String(nd.text ?? "");
  // (a math object its own Run is refining goes on through Run all, which joins it there: its end is the answer
  //  (compute))
  if (runningNode !== nd || nd.kind !== "math") {
    if (!all) stopRuns();
    else if (runningNode?.kind === "math") refining = runAbort;
    else runAbort?.abort();
  }
  runningNode = nd;
  const abort = runAbort = new AbortController();
  if (nd.kind === "math") {
    const currentMath = math;
    abort.signal.addEventListener("abort", () => currentMath.cancel(nd));
    try { return await currentMath.compute(nd); }
    finally { if (runAbort === abort) { runningNode = null; runAbort = null; } }
  }
  latestRun.set(nd, abort);
  current.cancel(nd, "Running");
  runState(nd, "starting the engine…", true);
  try {
    const r = await run(text, mode, {
      signal: abort.signal, budgetMs: xr.presenting ? undefined : null, texture: current.active(nd), preview: current.preview(nd),
      start: () => runState(nd, "running…", true),
      update: (r) => { if (abort.signal.aborted) return; const box = shownRunner(nd); if (box) box.querySelector<HTMLElement>(".output").innerHTML = liveHtml(r); },
    });
    if (current !== layers || replaced(nd, abort)) return { ok: false, stopped: true };
    if (text !== String(nd.text ?? "") || mode !== language(nd)) {
      runState(nd, "Changed during run", false);
      return { ok: false, stopped: true };
    }
    clearOutput(nd);
    nd.ranAt = Date.now();
    nd.output = r.out.replace(/\s+$/, "") + (r.stopped ? (r.out ? "\n" : "") + r.stopped : "");
    nd.outputError = r.error;
    const last = (mime) => [...r.displays].reverse().find((b) => b[mime])?.[mime];
    nd.svg = last("image/svg+xml") ?? null;
    nd.png = last("image/png") ?? null;
    const scene = last(SCENE);
    // (a 3D plot: the object in the space becomes it; its SVG is only the still picture)
    if (scene) { nd.scene = JSON.parse(scene); nd.svg = null; }
    const o = objects[space.nodes.indexOf(nd)];
    if (o) {
      setPlot(o, scene ? sceneObject(nd.scene) : null);
      // (its face drawn again, with the new output)
      for (const t of o.userData.tex) t?.dispose();
      o.userData.tex = []; o.userData.level = -1;
    }
    const box = shownRunner(nd);
    if (box) box.querySelector<HTMLElement>(".output").innerHTML = outputHtml(nd);
    runState(nd, (r.error ? "failed" : "done") + ` in ${Math.round(performance.now() - t0)} ms`, false);
    if (!r.error && !r.stopped) await current.update(nd, Math.round(performance.now() - t0));
    else current.cancel(nd, r.stopped ? "Stopped" : "Failed");
    if (current === layers) keep(nd);
    return { ok: !r.error && !r.stopped, stopped: !!r.stopped };
  } catch (e) {
    if (replaced(nd, abort)) return { ok: false, stopped: true };
    const box = shownRunner(nd);
    if (box) box.querySelector<HTMLElement>(".output").innerHTML = `<pre class="out err">${esc("couldn't start Sagebrush's engine: " + (e?.message ?? e))}</pre>`;
    current.cancel(nd, "Failed");
    runState(nd, "", false);
    return { ok: false, stopped: false, failed: true };
  } finally {
    if (runAbort === abort) { runningNode = null; runAbort = null; }
  }
}

// Run all: every object with code, in the space's order, one after another (one engine, as a notebook's cells);
// the button stops it
let runAll = null;
ui.runall.onclick = async () => {
  if (runAll) { runAll.stop = true; stopRuns(); return; }
  if (!space) return;
  const todo = space.nodes.filter(runnable);
  if (!todo.length) { ui.status.textContent = "nothing here has code to run"; return; }
  runAll = { stop: false };
  const btn = ui.runall;
  let done = 0, failed = 0;
  for (const [i, nd] of todo.entries()) {
    if (runAll.stop) break;
    btn.textContent = `Stop (${i + 1} of ${todo.length})`;
    ui.status.textContent = `running ${i + 1} of ${todo.length}: ${nd.title}`;
    const r = await runNode(nd, true);
    // (the one Stop interrupted is stopped, not failed)
    if (runAll.stop) break;
    if ("failed" in r && r.failed) { failed++; break; }
    if (r.ok) done++; else if (!r.stopped) failed++;
  }
  const stopped = runAll.stop;
  runAll = null;
  btn.textContent = "Run all";
  ui.status.textContent = (stopped ? `stopped after ${done + failed} of ${todo.length}` : `ran ${done + failed} of ${todo.length}`) + (failed ? `, ${failed} failed` : "");
};

function liveHtml(r) {
  let h = r.out ? `<pre class="out${r.error ? " err" : ""}">${esc(r.out)}</pre>` : "";
  for (const b of r.displays) {
    if (b["image/svg+xml"] && !b[SCENE]) h += `<img class="fig" alt="the figure" src="data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(b["image/svg+xml"])))}">`;
    else if (isBase64(b["image/png"])) h += `<img class="fig" alt="the figure" src="data:image/png;base64,${b["image/png"]}">`;
    else if (b[SCENE]) h += `<p class="hint">A 3D plot: it appears in the space.</p>`;
  }
  return h || `<p class="hint">running…</p>`;
}

// what was edited and run here, kept in this browser per space and object (an agent edits the file itself). Each copy
// names the file's text it was made from (`base`): once the file says something else (the agent wrote it again),
// the file wins and the copy is dropped. The code itself is kept only if it was really edited here.
const KEEP = ["lang", "output", "outputError", "displays", "svg", "png", "scene"];
// Include objects since deleted and layers since closed. Never erase another space's entries
// or its content-addressed images when abandoning the current draft.
const draftKeys = new Set<string>();
function forgetDrafts() {
  for (const key of draftKeys) try { localStorage.removeItem(key); } catch {}
  draftKeys.clear();
}
// (kept by keep.js: in this browser, on this site, within its byte limits)
const keyOf = (nd) => `${EDIT}${scopes.length ? JSON.stringify([spaceName, roomPath()]) : spaceName}:${nd.id}`;
const fileText = (nd) => (nd._file ? nd._file.text : String(nd.text ?? ""));
function keep(nd) {
  const edited = String(nd.text ?? "") !== fileText(nd);
  const v = { base: fileText(nd), baseLang: nd._file?.lang ?? null, text: edited ? nd.text : null, ...Object.fromEntries(KEEP.map((k) => [k, nd[k] ?? null])) };
  if (!scopes.length && (edited || nd.lang !== nd._file?.lang)) draftKeys.add(keyOf(nd));
  try { keepEdit(localStorage, keyOf(nd), { at: nd.ranAt ?? Date.now(), ...v }); } catch {}
}
function restore(nodes, outer = false, extra = false) {
  for (const [i, nd] of nodes.entries()) {
    if (nd.kind === "math") continue;
    nd._file = { text: String(nd.text ?? ""), lang: nd.lang };
    try {
      const key = keyOf(nd), v = JSON.parse(localStorage.getItem(key) ?? "null");
      if (!v) continue;
      // (a copy from before `base` was kept: its text stands in for it, so an old copy of other code is dropped too)
      if ((v.base ?? v.text) !== nd._file.text || ("baseLang" in v && v.baseLang !== (nd.lang ?? null))) {
        localStorage.removeItem(key);
        continue;
      }
      const code = typeof v.text === "string" && v.text !== nd._file.text;
      const mode = v.lang != null && v.lang !== nd.lang;
      const at = validRunTime(v.at) ? v.at : 0;
      // Only compare runs of the same program. A draft keeps its own output.
      if (!code && !mode && hasOutput(nd) && (!hasOutput(v) || at <= (nd.ranAt ?? 0))) {
        if (at < nd.ranAt) localStorage.removeItem(key);
        continue;
      }
      clearOutput(nd);
      if (code || mode) {
        if (outer) draftKeys.add(key);
        if (code) nd.text = v.text;
        if (mode) nd.lang = v.lang;
        if (outer && runnable(nd)) {
          if (code) editing.code(extra ? -1 : i, nd);
          if (mode) editing.code(extra ? -1 : i, nd, true);
        }
      }
      if (hasOutput(v)) nd.ranAt = at;
      for (const k of KEEP) if (v[k] !== null && v[k] !== undefined) nd[k] = v[k];
    } catch {}
  }
}

// the overlay's width: drag its left edge (kept for the next visit)
function grip(el) {
  el.onpointerdown = (e) => {
    e.preventDefault();
    const move = (ev) => {
      const w = Math.min(innerWidth - 80, Math.max(320, innerWidth - ev.clientX - 12));
      ui.overlay.style.width = w + "px";
      viewOffset();
    };
    const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); try { localStorage.setItem("space3d:overlay-width", ui.overlay.style.width); } catch {} };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
  };
}
try { const w = localStorage.getItem("space3d:overlay-width"); if (w) ui.overlay.style.width = w; } catch {}

// the theme: Auto, Light, Dark (kept for the next visit); a change redraws the faces and labels in its colors
function applyTheme() {
  const name = themeName();
  T = THEMES[name];
  paintGround();
  paintTerraces();
  root.dataset.theme = name;
  ui.theme.textContent = "Theme: " + themeSetting[0].toUpperCase() + themeSetting.slice(1);
  background.set(T.bg);
  fog.color.set(T.bg);
  focus.theme(name === "dark");
  edgeColors();
  for (const o of objects) {
    for (const t of o.userData.tex) t?.dispose();
    o.userData.tex = [];
    o.userData.level = -1; // (made again, in these colors, as the zoom asks for them)
    if (!o.userData.side.map) o.userData.side.color.copy(sideColor(o.userData.node));
  }
  if (aiming) hover(null);
  if (space) buildLandmarks();
}
ui.theme.onclick = () => {
  // (Auto, then the other theme than the site's, then the site's own, then Auto again: the first click changes it)
  const other = siteDark() ? "light" : "dark", own = siteDark() ? "dark" : "light";
  themeSetting = themeSetting === "auto" ? other : themeSetting === other ? own : "auto";
  try { localStorage.setItem("space3d:theme", themeSetting); } catch {}
  applyTheme();
};
darkQuery.addEventListener("change", () => themeSetting === "auto" && applyTheme());
addEventListener("storage", (e) => { if (e.key === THEME_KEY && themeSetting === "auto") applyTheme(); });
applyTheme();

ui.quality.addEventListener("change", () => {
  paintGround();
  layers?.quality();
});

// the controls folded away to the title and Back (a phone starts so; kept for the next visit)
function setFold(on) {
  root.classList.toggle("folded", on);
  ui.fold.textContent = on ? "▾" : "▴";
  ui.fold.title = on ? "Show the controls" : "Hide the controls";
  ui.fold.setAttribute("aria-expanded", String(!on));
}
{
  let pref = null;
  try { pref = localStorage.getItem("space3d:folded"); } catch {}
  setFold(pref === null ? phone.matches : pref === "1");
}
ui.fold.onclick = () => {
  if (tour) tour.unfold = false;
  const on = !root.classList.contains("folded");
  setFold(on);
  try { localStorage.setItem("space3d:folded", on ? "1" : "0"); } catch {}
};
// full screen
ui.fs.onclick = () => (document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen()).catch(() => {});
document.addEventListener("fullscreenchange", () => { ui.fs.textContent = document.fullscreenElement ? "Exit full screen" : "Full screen"; });
// flying with the keyboard: W/S or Up/Down forward and back, A/D or Left/Right sideways, E/Q up and down (Shift:
// faster), while held; the camera and what it looks at move together, so the view keeps its direction
const held = new Set<string>();
const FLY: Record<string, number[]> = { w: [0, 0, 1], arrowup: [0, 0, 1], s: [0, 0, -1], arrowdown: [0, 0, -1], a: [-1, 0, 0], arrowleft: [-1, 0, 0],
  d: [1, 0, 0], arrowright: [1, 0, 0], e: [0, 1, 0], q: [0, -1, 0] };
const chart = navigation(root, (target, extent) => {
  if (!space || xr.presenting || morph) return;
  pushView();
  closeOverlay();
  const to = target.clone();
  if (extent) {
    // Frame the whole group from its front, with enough elevation to see past the first row.
    const back = Math.max(8, extent.x / camera.aspect, extent.y) * 1.15 + extent.z / 2;
    to.z += back;
    to.y += back * 0.38;
  } else {
    // A point on the chart is an exact horizontal destination, facing as before.
    to.y = Math.max(camera.position.y, groundAt(to.x, to.z) + EYE);
    target.subVectors(controls.target, camera.position).normalize().multiplyScalar(12).add(to);
  }
  to.y = Math.max(to.y, groundAt(to.x, to.z) + EYE);
  flyToView(to, target, 1100, true);
});
const typing = () => /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? "");
ui.settings.addEventListener("change", (e) => { if (e.target === ui.quality && !ui.quality.matches(":focus-visible")) canvas.focus(); });
addEventListener("keyup", (e) => held.delete(e.key.toLowerCase()));
addEventListener("blur", () => { releaseLook(); brake(); });
function stepFly(dt) {
  if (!held.size || typing()) return;
  const fwd = new THREE.Vector3().subVectors(controls.target, camera.position);
  const dist = Math.max(fwd.length(), 1e-6);
  fwd.normalize();
  const right = new THREE.Vector3().crossVectors(fwd, camera.up).normalize(), up = camera.up.clone().normalize();
  const move = new THREE.Vector3();
  for (const k of held) {
    const v = FLY[k];
    if (v) move.addScaledVector(right, v[0]).addScaledVector(up, v[1]).addScaledVector(fwd, v[2]);
  }
  if (!move.lengthSq()) return;
  // (speed with the size of what is in view: slow up close, fast across the space)
  const speed = Math.max(4, dist * 1.2) * (held.has("shift") ? 4 : 1);
  move.normalize().multiplyScalar(speed * dt);
  camera.position.add(move);
  controls.target.add(move);
  flight = null;
}
addEventListener("keydown", (e) => {
  if (xr.presenting && xr.chatOpen) return;
  if (helpShown && (e.key === "Escape" || e.key === "?")) { showHelp(false); return; }
  if (e.key === "Escape" && patternsPanel.open && ui.overlay.hidden) {
    patternsPanel.open = false;
    canvas.focus();
    return;
  }
  if (e.key === "Escape" && ui.settings.open && ui.settings.contains(document.activeElement)) {
    ui.settings.open = false;
    canvas.focus();
    return;
  }
  if (typing()) { if (e.key === "Escape") (document.activeElement as HTMLElement | null)?.blur(); return; }
  const k = e.key.toLowerCase();
  if (e.key === " " && (document.activeElement?.matches("button:focus-visible, summary") || document.activeElement?.closest('[data-c="places"]'))) return;
  if (e.key === "Escape" && aiming) { releaseLook(); return; }
  if (e.key === "Tab" && locked()) releaseLook();
  if (!xr.presenting && !e.altKey && !e.ctrlKey && !e.metaKey) {
    if (!editing.active && !drone && e.key === "Enter" && (document.activeElement === canvas || document.activeElement === document.body) && ui.overlay.hidden && !helpShown) {
      if (!e.repeat) mouseLook();
      return;
    }
    if (k === "e" && aiming) { if (!e.repeat) openTarget(); return; }
    if (!editing.active) {
      if (k === "f") {
        // Preserve F after Back. The button and Shift+F always toggle the drone.
        if (!e.repeat) { if (future.length && !e.shiftKey) forward(); else toggleDrone(); }
        return;
      }
      if (aiming && (k === "m" || k === "t")) releaseLook();
      if (!e.repeat && chart.shortcut(k)) { e.preventDefault(); return; }
      if (drone && k === " ") { held.add(k); e.preventDefault(); return; }
    }
  }
  if (!e.altKey && !e.ctrlKey && !e.metaKey && (FLY[k] || k === "shift")) { held.add(k); if (FLY[k]) e.preventDefault(); return; }
  // (Esc with nothing open, in a frame the page opened over itself (Open in 3D): the page closes it)
  if (e.key === "Escape" && ui.overlay.hidden && embedded) window.parent.postMessage({ sagebrush: "space-close", version: 1 }, location.origin);
  else if (e.key === "Escape") closeOverlay();
  else if (e.key === "Enter" && selected !== null && !ui.overlay.hidden && !/^(A|BUTTON)$/.test(document.activeElement?.tagName ?? "")) { const nd = space.nodes.find((n) => n.id === selected); if (nd && enterKind(nd)) enterRoom(nd); }
  else if (e.key === "/") { e.preventDefault(); releaseLook(); ui.q.focus(); }
  else if (e.key === "b" || e.key === "B" || e.key === "Backspace" || (e.altKey && e.key === "ArrowLeft")) back();
  else if (e.altKey && e.key === "ArrowRight") forward();
  else if (e.key === "h" || e.key === "H") space && frame(positions, true);
  else if (e.key === "g" || e.key === "G") setDeskWalk(!deskWalk);
  else if (e.key === " " && deskWalk && !xr.presenting) { e.preventDefault(); if (!e.repeat) jump(); }
  else if (e.key === "?") showHelp(true);
  else if ((e.key === "n" || e.key === "N") && tour) tourStep(1);
  else if ((e.key === "p" || e.key === "P") && tour) tourStep(-1);
});


// ---------------------------------------------------------------- walking (with a mouse, the default)
// You stand on the floor, your eye EYE_H above your feet (1.6 m at the headset's scale). Drag to look around; W A S D
// or the arrows walk (Shift: faster); Space jumps; gravity brings you down. A move to an object, Back, See all: a blink
// (a quick fade); where it leaves you above the floor, you stand on a small platform there until you step off it.
// Click the floor to go there. G, or the Walk button: flying instead (drag to orbit, scroll to zoom, E and Q up and
// down), as on a phone, where flying is the default.
const EYE_H = EYE;
let deskWalk = (() => { try { const v = localStorage.getItem("space3d:move"); if (v) return v === "walk"; } catch {} return matchMedia("(pointer: fine)").matches; })();
let vy = 0, platform = null; // (vy: falling or jumping; platform: { x, z, y (feet), r } where a blink left you)
const feetY = () => camera.position.y - EYE_H;
function supportAt() {
  const g = groundAt(camera.position.x, camera.position.z);
  if (platform && feetY() >= platform.y - 0.05 && platform.y > g && Math.hypot(camera.position.x - platform.x, camera.position.z - platform.z) < platform.r) return platform.y;
  return g;
}
// (after a blink: you stand where it left you: on a platform above the ground, or on the ground (raised to it if below))
function land() {
  const f = feetY(), g = groundAt(camera.position.x, camera.position.z);
  if (f > g + 0.5) platform = { x: camera.position.x, z: camera.position.z, y: f, r: 7 };
  else { platform = null; camera.position.y += g - f; controls.target.y += g - f; }
  vy = 0;
}
const droneButton = part<HTMLButtonElement>("drone"), instruments = part("instruments"), gauge = part("gauge");
let drone = false, returnWalk = false;
function toggleDrone() {
  if (xr.presenting) return;
  if (!drone) returnWalk = deskWalk;
  setDeskWalk(drone && returnWalk, !drone);
}
droneButton.onclick = toggleDrone;
function setDeskWalk(on, piloting = false) {
  if (piloting !== drone) {
    brake();
    held.clear();
    flight = null;
    drone = piloting;
    root.classList.toggle("drone", drone);
    droneButton.setAttribute("aria-pressed", String(drone));
    droneButton.title = drone ? "Return to " + (returnWalk ? "walking" : "orbit") : "Pilot the drone (F)";
  }
  if (!on && aiming) releaseLook();
  else if (!on) stopWalk();
  deskWalk = !!on;
  if (!drone) try { localStorage.setItem("space3d:move", deskWalk ? "walk" : "fly"); } catch {}
  controls.enabled = !deskWalk && !drone && !xr.presenting;
  controls.enableDamping = !deskWalk && !drone; // (no orbit left drifting while you look around)
  floorMark.visible = false;
  ui.move.textContent = deskWalk ? "Walking (G)" : "Flying (G)";
  ui.move.title = deskWalk ? "Walking on the floor: drag to look, W A S D to walk, Space to jump, click the floor to go there. G: fly instead" : "Flying: drag to turn around, scroll to zoom, W A S D and E Q to fly. G: walk instead";
  if (drone) { ui.move.textContent = "Walk (G)"; ui.move.title = "Leave the drone and walk"; }
  if (deskWalk) land();
}
// Mouse look uses relative motion only after the browser grants the lock. Trackpad drags,
// clicks on objects and the floor, and touch never have to go through it.
const locked = () => document.pointerLockElement === canvas;
let hintTimer = 0;
function dismissHint() {
  ui.walkhint.hidden = true;
  try { localStorage.setItem("space3d:hint", "1"); } catch {}
}
ui.walkhint.hidden = !canvas.requestPointerLock || window.parent !== window;
try {
  if (localStorage.getItem("space3d:hint")) ui.walkhint.hidden = true;
  ui.invert.checked = localStorage.getItem("space3d:invert") === "1";
} catch {}
ui.invert.onchange = () => { try { localStorage.setItem("space3d:invert", ui.invert.checked ? "1" : "0"); } catch {} };
ui.walkhint.querySelector<HTMLElement>(".close").onclick = () => { dismissHint(); canvas.focus(); };
part("lock").onclick = mouseLook;
function lockFailed() {
  ui.hover.textContent = "Mouse look unavailable. Drag to look around, or try Enter again.";
}
async function mouseLook() {
  if (!space || drone || editing.active || xr.presenting || helpShown || !ui.overlay.hidden || locked()) return;
  canvas.focus();
  try { await canvas.requestPointerLock(); } catch { lockFailed(); }
}
function aim(on) {
  hover(null);
  floorMark.visible = false;
  aiming = on;
  root.classList.toggle("aiming", on);
  root.classList.toggle("locked", on && locked());
  ui.aim.hidden = !on;
  clearTimeout(hintTimer);
  if (!on) return;
  ui.keys.hidden = false;
  hintTimer = window.setTimeout(() => { ui.keys.hidden = true; }, 8000);
  ui.openkey.textContent = locked() ? "E" : "X";
  ui.keys.innerHTML = locked()
    ? "<span><kbd>W A S D</kbd> Move</span><span><kbd>Shift</kbd> Sprint</span><span><kbd>Space</kbd> Jump</span><span><kbd>E</kbd> Open</span><span><kbd>Esc</kbd> Release</span>"
    : "<span><kbd>A</kbd> Jump</span><span><kbd>RT</kbd> Sprint</span><span><kbd>X</kbd> Open</span><span><kbd>B</kbd> Back</span>";
}
function openTarget() {
  if (!aiming || !hovered) return;
  if (hovered === destination?.nd) tourStep(1); else openOverlay(hovered);
}
function releaseLook() {
  if (locked()) document.exitPointerLock();
  if (aiming) aim(false);
  down = null;
  held.clear();
  stopWalk();
}
document.addEventListener("pointerlockerror", lockFailed);
document.addEventListener("pointerlockchange", () => {
  if (!locked()) { releaseLook(); return; }
  if (drone || editing.active || helpShown || !ui.overlay.hidden || xr.presenting) { releaseLook(); return; }
  if (!deskWalk) setDeskWalk(true);
  dismissHint();
  ui.hover.textContent = "";
  aim(true);
});
const pitchSign = () => ui.invert.checked ? -1 : 1;
canvas.addEventListener("mousemove", (ev) => {
  if (aiming && locked()) look(ev.movementX * 0.00225, ev.movementY * 0.00225 * pitchSign());
});

// Standard Gamepad mapping. A radial dead zone keeps a resting stick from taking
// over mouse hover. Square the look response for fine pointing near the centre.
function stick(pad, i) {
  const x = pad.axes[i] || 0, y = pad.axes[i + 1] || 0, r = Math.hypot(x, y);
  const amount = Math.max(0, (Math.min(r, 1) - 0.16) / 0.84);
  const scale = amount * (i === 2 ? amount : 1) / (r || 1);
  return [x * scale, y * scale];
}
let buttons = 0, gamepadAvailable = !!navigator.getGamepads;
function gamepad(dt) {
  let pad;
  if (gamepadAvailable && !drone && !editing.active && space && document.hasFocus() && !typing() && !helpShown) {
    try { pad = navigator.getGamepads().find((p) => p?.mapping === "standard"); } catch { gamepadAvailable = false; }
  }
  if (!pad) {
    buttons = 0;
    if (aiming && !locked()) aim(false);
    return null;
  }
  const pressed = (i) => pad.buttons[i]?.pressed || pad.buttons[i]?.value > 0.5;
  const now = (pressed(0) ? 1 : 0) | (pressed(1) ? 2 : 0) | (pressed(2) ? 4 : 0);
  const edge = now & ~buttons;
  buttons = now;
  if (edge & 2) {
    if (!ui.overlay.hidden) closeOverlay(); else releaseLook();
    return null;
  }
  if (!ui.overlay.hidden) return null;
  const [x, y] = stick(pad, 0), [yaw, pitch] = stick(pad, 2);
  if (x || y || yaw || pitch || edge) {
    if (!deskWalk) setDeskWalk(true);
    if (!aiming) aim(true);
  }
  if (yaw || pitch) look(yaw * dt * 2.65, pitch * dt * 1.85 * pitchSign());
  if (edge & 1) jump();
  return { x, y, sprint: pressed(6) || pressed(7), open: edge & 4 };
}

// (looking around: a drag turns your head, about where you stand)
function look(dx, dy) {
  const dir = new THREE.Vector3().subVectors(controls.target, camera.position);
  const sph = new THREE.Spherical().setFromVector3(dir);
  sph.radius = Math.max(4, Math.min(30, sph.radius));
  if (drone) turn += dx;
  sph.theta -= dx;
  sph.phi = Math.max(0.12, Math.min(Math.PI - 0.12, sph.phi + dy));
  controls.target.copy(camera.position).add(new THREE.Vector3().setFromSpherical(sph));
  flight = null;
}
renderer.domElement.addEventListener("pointermove", (ev) => {
  if (locked() || xr.presenting || !(ev.buttons & 1)) return;
  if (drone && drag?.id === ev.pointerId) {
    look((ev.clientX - drag.x) * 0.005, (ev.clientY - drag.y) * 0.005 * pitchSign());
    drag.x = ev.clientX; drag.y = ev.clientY;
  } else if (deskWalk && ev.pointerType === "mouse") look(ev.movementX * 0.005, ev.movementY * 0.005);
});
let drag = null;
renderer.domElement.addEventListener("pointerdown", (ev) => {
  if (drone && !xr.presenting) {
    drag = { id: ev.pointerId, x: ev.clientX, y: ev.clientY };
    renderer.domElement.setPointerCapture(ev.pointerId);
  }
});
renderer.domElement.addEventListener("lostpointercapture", () => { drag = null; });

// World-space velocity keeps its direction through a turn. Ease thrust and drag in seconds,
// with a lower cruise speed near the surfaces of objects. Roll is visual only, never camera.up.
const BOOST = 66, velocity = new THREE.Vector3();
let roll = 0, turn = 0;
const touches = new Map<number, string>();
function brake() {
  velocity.setScalar(0);
  roll = turn = 0;
  touches.clear();
  drag = null;
}
for (const button of root.querySelectorAll<HTMLButtonElement>("[data-thrust]")) {
  button.onpointerdown = (e) => {
    e.preventDefault();
    button.setPointerCapture(e.pointerId);
    touches.set(e.pointerId, button.dataset.thrust!);
  };
  button.onlostpointercapture = button.onpointercancel = button.onpointerup = (e) => touches.delete(e.pointerId);
}
function stepDrone(dt) {
  const keys = !typing(), pad = Array.from(touches.values());
  const pressed = (k: string) => Number((keys && held.has(k)) || pad.includes(k));
  const yaw = pressed("arrowright") - pressed("arrowleft"), pitch = pressed("arrowdown") - pressed("arrowup");
  if (yaw || pitch) look(yaw * dt * 1.7, pitch * dt * 1.3);
  const side = pressed("d") - pressed("a"), ahead = pressed("w") - pressed("s"), up = pressed("e") + pressed(" ") - pressed("q");
  if (ahead || side || up) flight = null;
  if (flight) return;
  const p = camera.position, fwd = new THREE.Vector3().subVectors(controls.target, p).normalize();
  const wish = new THREE.Vector3().crossVectors(fwd, camera.up).normalize().multiplyScalar(side);
  wish.addScaledVector(fwd, ahead);
  wish.y += up;
  if (wish.lengthSq()) {
    const near = chart.clearance(p);
    const speed = 5 + ((pressed("shift") ? BOOST : 34) - 5) * (1 - Math.exp(-near / 16));
    wish.normalize().multiplyScalar(speed);
  }
  velocity.lerp(wish, reduced.matches ? 1 : 1 - Math.exp(-dt * (wish.lengthSq() ? 5 : 4)));
  if (velocity.lengthSq() < 0.0001) velocity.setScalar(0);
  const delta = velocity.clone().multiplyScalar(dt);
  const floor = groundAt(p.x + delta.x, p.z + delta.z) + 1;
  if (p.y + delta.y < floor) { delta.y = floor - p.y; velocity.y = Math.max(velocity.y, 0); }
  p.add(delta);
  controls.target.add(delta);
  const bank = THREE.MathUtils.clamp(-turn * 0.095 / Math.max(dt, 0.001) - side * 0.08, -0.24, 0.24);
  roll = reduced.matches ? 0 : THREE.MathUtils.lerp(roll, bank, 1 - Math.exp(-dt * 8));
  turn = 0;
}
function telemetry() {
  const p = camera.position, t = controls.target;
  const heading = (360 + Math.round(Math.atan2(t.x - p.x, p.z - t.z) * 180 / Math.PI)) % 360;
  const speed = Math.round(velocity.length());
  const text = `${String(heading).padStart(3, "0")}°  ALT ${Math.round(p.y - floorY)}  SPD ${speed}`;
  if (instruments.textContent !== text) {
    instruments.textContent = text;
    gauge.style.transform = "scaleX(" + speed / BOOST + ")";
  }
}
// (a touch while walking: flying, which is how touch moves (drag to turn, pinch to zoom))
renderer.domElement.addEventListener("pointerdown", (ev) => { if (deskWalk && ev.pointerType === "touch") setDeskWalk(false); });
// (the wheel walks you forward or back by how far it turned: a mouse's notch, about 100 pixels, is a step of 3; a
//  trackpad's scroll and pinch (a pinch comes as wheel events with Ctrl held) send many small turns a second, each a
//  small step, where one of 3 per event ran away)
const WHEEL_PX = { 0: 1, 1: 16, 2: 800 }; // (pixels per deltaMode unit: pixels, lines, pages)
renderer.domElement.addEventListener("wheel", (ev) => {
  if (!deskWalk || xr.presenting) return;
  ev.preventDefault();
  const px = ev.deltaY * (WHEEL_PX[ev.deltaMode] ?? 1);
  walkBy(-Math.sign(px) * Math.min(3, Math.abs(px) * 0.03), 0);
}, { passive: false });
function walkBy(forward, sideways) {
  const fwd = new THREE.Vector3().subVectors(controls.target, camera.position).setY(0);
  if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1);
  fwd.normalize();
  const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0));
  const m = fwd.multiplyScalar(forward).addScaledVector(right, sideways);
  // (up a step, yes; into a terrace's side, no: along it, if one way is open; in short steps, a stair at a time)
  const n = Math.max(1, Math.ceil(Math.hypot(m.x, m.z) / 0.3)), x0 = camera.position.x, z0 = camera.position.z;
  let f = feetY(), x = x0, z = z0;
  const ok = (dx, dz) => groundAt(x + dx, z + dz) <= f + STEP + 0.05;
  for (let k = 0; k < n; k++) {
    let dx = m.x / n, dz = m.z / n;
    if (!ok(dx, dz)) { if (ok(dx, 0)) dz = 0; else if (ok(0, dz)) dx = 0; else break; }
    x += dx; z += dz; f = Math.max(f, groundAt(x, z));
  }
  m.set(x - x0, 0, z - z0);
  camera.position.add(m);
  controls.target.add(m);
  flight = null;
}
let forwardSpeed = 0, sideSpeed = 0;
function jump() {
  if (vy === 0 && Math.abs(feetY() - supportAt()) < 0.05) vy = 26;
}
function sprintFov(sprint, dt = 0) {
  const target = WALK_FOV + (sprint && !reduced.matches ? 4 : 0);
  if (camera.fov === target) return;
  const delta = dt ? (camera.fov - target) * Math.exp(-10 * dt) : 0;
  camera.fov = reduced.matches || Math.abs(delta) < 0.01 ? target : target + delta;
  camera.updateProjectionMatrix();
}
function stopWalk() {
  forwardSpeed = sideSpeed = 0;
  sprintFov(false);
}
function stepWalk(dt, pad) {
  let f = -(pad?.y ?? 0), r = pad?.x ?? 0;
  if (!typing()) {
    for (const k of held) { const v = FLY[k]; if (v) { f += v[2]; r += v[0]; } }
  }
  const sprint = !!(f || r) && (held.has("shift") || pad?.sprint);
  const speed = (sprint ? 40 : 18) / Math.max(1, Math.hypot(f, r));
  // Exponential response in seconds, braking a little harder than we accelerate.
  const blend = 1 - Math.exp(-(f || r ? 13 : 21) * dt);
  forwardSpeed += (f * speed - forwardSpeed) * blend;
  sideSpeed += (r * speed - sideSpeed) * blend;
  if (Math.hypot(forwardSpeed, sideSpeed) < 0.01) forwardSpeed = sideSpeed = 0;
  else walkBy(forwardSpeed * dt, sideSpeed * dt);
  sprintFov(sprint, dt);
  // (gravity: down to what is under you; up onto the floor if it came up)
  const sup = supportAt(), f0 = feetY();
  if (f0 > sup + 1e-3 || vy !== 0) {
    // Integrate constant gravity exactly so the arc stays the same at low frame rates.
    const gravity = 70;
    let f1 = f0 + vy * dt - gravity * dt * dt / 2;
    vy -= gravity * dt;
    if (f1 <= sup) { f1 = sup; vy = 0; }
    camera.position.y += f1 - f0; controls.target.y += f1 - f0;
  } else if (f0 < sup - 1e-3) {
    camera.position.y += sup - f0; controls.target.y += sup - f0; vy = 0;
  }
}
// (clicking the floor: going there, facing as you were; the ring shows where)
const floorMark = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.3, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x1f6feb, transparent: true, opacity: 0.75, depthWrite: false }));
floorMark.visible = false;
scene.add(floorMark);
function floorAt(ev) {
  mouse.set((ev.clientX / innerWidth) * 2 - 1, -(ev.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(mouse, camera);
  const h = ray.intersectObjects(walkable(), false)[0];
  return h && h.distance < 600 ? h.point.clone().setY(groundAt(h.point.x, h.point.z)) : null;
}
function goToFloor(p) {
  pushView();
  const dir = new THREE.Vector3().subVectors(controls.target, camera.position).setY(0);
  if (dir.lengthSq() < 1e-6) dir.set(0, 0, -1);
  const to = new THREE.Vector3(p.x, p.y + EYE_H, p.z);
  flyToView(to, to.clone().add(dir.normalize().multiplyScalar(10)), 600);
}

// ---------------------------------------------------------------- search: full text, click to fly there
let docs = [], unindexed = true; // (unindexed: a program was edited since)
// (an object's texts: its own, the whole file's when that was read, a math object's program (its `code`))
const wholeOf = (n) => { const w = n._full ? null : whole.get(String(n.src ?? "")); return w && w.short === n.text ? w.full : null; };
const textsOf = (n) => [n.text, wholeOf(n), n.kind === "math" ? n.code : null].filter((t) => t != null).map(String);
function buildIndex() {
  unindexed = true;
  search();
}
function search() {
  const q = ui.q.value.trim().toLowerCase();
  const ul = ui.results;
  if (!q || !space) { ul.innerHTML = ""; return; }
  if (unindexed) {
    docs = space.nodes.map((n, i) => ({ i, title: (n.title ?? "").toLowerCase(), all: [n.title, n.summary, ...textsOf(n), n.output, n.group].join("\n").toLowerCase() }));
    unindexed = false;
  }
  const words = q.split(/\s+/);
  const hits = docs.filter((d) => words.every((w) => d.all.includes(w)))
    .map((d) => ({ ...d, score: words.reduce((s, w) => s + (d.title.includes(w) ? 10 : 0) + (d.all.split(w).length - 1), 0) }))
    .sort((a, b) => b.score - a.score).slice(0, 60);
  ul.innerHTML = hits.map((h) => {
    const nd = space.nodes[h.i], text = textsOf(nd).find((t) => t.toLowerCase().includes(words[0])) ?? "";
    const k = text.toLowerCase().indexOf(words[0]);
    const snip = k >= 0 ? text.slice(Math.max(0, k - 30), k + 60).replace(/\s+/g, " ") : "";
    return `<li data-i="${h.i}"><b>${esc(nd.title)}</b><span>${esc(snip)}</span></li>`;
  }).join("") || "<li class='none'>nothing found</li>";
  for (const li of ul.querySelectorAll<HTMLElement>("li[data-i]")) li.onclick = () => openOverlay(space.nodes[+li.dataset.i]);
}
ui.q.addEventListener("input", search);

// ---------------------------------------------------------------- which space
// (?embed=1: shown in a frame by a page of this site (the agents chat's artifact pane), which sends the space, and
//  again each time its file is written: {sagebrush: "space-load", version: 1, name, space, enter?}; the selection goes back
//  to it as "space-select")
const embedded = new URLSearchParams(location.search).has("embed") && window.parent !== window;
let detached = false;
const editing = editSpace(root, {
  display, runnable, language,
  scene, camera, canvas, pick: (ev) => pick(ev.clientX, ev.clientY), groundAt, typeset, languages: RUNS, embedded,
  get objects() { return objects; },
  get nodes() { return space.nodes; },
  get presenting() { return xr.presenting; },
  refused(error) {
    const hint = ui.overlay.querySelector<HTMLElement>(".kept");
    if (hint) hint.textContent = "Change refused: " + error;
  },
  pointer: (distance) => ray.ray.at(distance, new THREE.Vector3()),
  highlight(id) {
    setSelected(id);
    edgeColors();
  },
  edgeAt(ev) {
    const p = floorAt(ev);
    if (!p) return -1;
    // A little wider than the ribbon for a fingertip. Resolve crossings by nearest centreline.
    let best = Math.max(RIBBON_W, p.distanceTo(camera.position) * 10 / innerHeight), found = -1;
    edgeLines.userData.pairs.forEach(([i, j], k) => {
      const a = objects[i].position, b = objects[j].position;
      const x = b.x - a.x, z = b.z - a.z;
      const t = ((p.x - a.x) * x + (p.z - a.z) * z) / (x * x + z * z);
      if (!(t > 0 && t < 1)) return;
      const d = Math.hypot(p.x - a.x - t * x, p.z - a.z - t * z);
      if (d < best) { best = d; found = edgeLines.userData.indices[k]; }
    });
    return found;
  },
  mode(on) {
    if (!space) return;
    if (on) setChat(false);
    flight = morph = down = null;
    floorMark.visible = false;
    held.clear();
    if (on) {
      if (drone) toggleDrone();
      releaseLook();
      chart.shortcut("escape");
      endTour();
      closeOverlay();
      showHelp(false);
    }
    if (terraces) terraces.visible = onGround();
    const layout = onGround() ? PG : P3;
    place(layout);
    // Dragging and nudging can change the positions in place.
    if (!on) chart.layout(space.nodes, layout, homeView(layout).to, true);
    layoutButton();
    if (deskWalk) land();
  },
  preview(i, x, y, z) {
    if (i === null) return place(PG);
    const p = PG.slice();
    p.set([x, y, z], 3 * i);
    place(p);
  },
  render(doc, prev) {
    agent?.scene.cancel();
    agent?.figure.work(null);
    // A nudge or drag on a flat floor changes only one transform and the links.
    // Leave the textures and the computed layouts alone, even in a large space.
    if (doc.edges === prev.edges && !blocks.length && doc.nodes.length === prev.nodes.length) {
      const i = doc.nodes.findIndex((n, j) => n !== prev.nodes[j]);
      const p = doc.nodes[i]?.groundPosition;
      if (p && p !== prev.nodes[i].groundPosition) {
        space.nodes[i].groundPosition = p;
        PG[3 * i] = p[0]; PG[3 * i + 2] = p[1];
        place(PG);
        return;
      }
    }
    const before = new Map<string, any>([...space.nodes, ...layers.extra].map((n) => [n.id, n]));
    void load(spaceName, doc, true, { edit: true }).catch(fail);
    if (doc.textures !== prev.textures) draftKeys.add(layers.keepBindings());
    for (const n of [...space.nodes, ...layers.extra]) {
      if (!runnable(n) || n.kind === "math") continue;
      const old = before.get(n.id);
      n._file = old?._file ?? { text: String(n.text ?? ""), lang: n.lang };
      if (old && (old.text !== n.text || old.lang !== n.lang)) keep(n);
    }
  },
  saved() {
    forgetDrafts();
    for (const n of [...space.nodes, ...layers.extra]) if (runnable(n) && n.kind !== "math") n._file = { text: String(n.text ?? ""), lang: n.lang };
    layers.saved(JSON.stringify([spaceName, ""]));
  },
  copied(own: Own) {
    const path = own.path;
    spaceName = path;
    if (embedded) detached = true;
    else { window.history.replaceState(null, "", "?file=" + encodeURIComponent(path)); void past(own); }
    ui.space.add(new Option(path, path, true, true));
    ui.space.value = path;
  },
});
// Exercise the editor boundary independently of disabled UI controls.
export const editorForTests = { code: editing.code, bindings: editing.bindings };

// One session per space. Folding either chat keeps it alive. A room change or
// a replacement document retires it, including its worker and any queued input.
const chatBox = part("chat"), chatButton = part<HTMLButtonElement>("agent"), fab = part("chatfab");
const chatInput = part<HTMLInputElement>("chatin"), mic = part("chatmic");
type Figure = ReturnType<typeof createAgent>;
let agent: { figure: Figure; chat: ReturnType<typeof conversation>; scene: ReturnType<typeof sceneTools> } | null = null;
let recognition, seen = 0, spoken = 0, previousState: AgentSession["state"] | undefined;
let growing: { object: THREE.Group; start: number } | null = null;

function stopAgent() {
  if (!agent) return;
  const { chat, figure, scene: tools } = agent;
  agent = null;
  tools.stop();
  chat.stop();
  recognition?.abort();
  growing?.object.scale.setScalar(1);
  growing = null;
  figure.stop();
  scene.remove(figure.group);
  dispose(figure.group);
  seen = spoken = 0;
  previousState = undefined;
  chatInput.value = "";
  setChat(false);
  xr.chatChanged?.();
}

function stepAgent(now: number, dt: number) {
  if (!agent) return;
  agent.figure.step(dt, eye());
  if (!growing) return;
  const u = reduced.matches ? 1 : Math.min(1, Math.max(0, now - growing.start) / 700);
  growing.object.scale.setScalar(Math.max(0.01, 1 - (1 - u) ** 3));
  if (u === 1) { growing = null; agent.figure.work(null); }
}

export function startAgent(session?: AgentSession) {
  return showAgent(true, session);
}

function showAgent(open: boolean, session?: AgentSession) {
  if (LOOK) return;
  if (session) stopAgent();
  if (!agent) {
    if (!space) throw Error("Open a space first");
    const figure = createAgent();
    figure.group.scale.setScalar(1.15);
    if (space.agent === "demo") {
      const h = homeView(positions);
      figure.group.position.set(h.toT.x - 6, h.toT.y - 1, h.toT.z + 7);
    } else {
      const dir = camera.getWorldDirection(new THREE.Vector3());
      const left = new THREE.Vector3(dir.z, 0, -dir.x).normalize();
      figure.group.position.copy(eye()).addScaledVector(dir, 10).addScaledVector(left, 3);
      figure.group.position.y -= 1.6;
    }
    scene.add(figure.group);
    figure.wave();
    const index = (id: string) => {
      const i = space.nodes.findIndex((n) => n.id === id);
      if (i < 0) throw new RangeError("Object no longer in the space");
      return i;
    };
    const tools = sceneTools(editing, (id, distance) => {
      const i = index(id);
      const dist = distance ?? (space.nodes[i].figure ? 17 : undefined);
      if (xr.presenting) xr.look(space.nodes[i], dist);
      else flyTo(i, dist);
    }, (id) => {
      const i = index(id), object = objects[i], pos = object.position.clone();
      // Keep the bubble clear of the plot title and the corner map.
      const [width] = sizeOf(space.nodes[i]);
      const beside = pos.clone().add(new THREE.Vector3(width / 2 + 2.6, -2.6, 1.5));
      const ms = reduced.matches ? 0 : Math.min(1200, figure.group.position.distanceTo(beside) * 75);
      if (ms) void figure.moveTo(beside, pos, ms);
      else figure.group.position.copy(beside);
      figure.work(pos);
      growing = { object, start: performance.now() + ms };
      if (!reduced.matches) object.scale.setScalar(0.01);
    }, (message) => { ui.status.textContent = message; });
    const chat = conversation(session ?? startDemoAgent(tools.forRequest), renderChat);
    agent = { figure, chat, scene: tools };
  }
  if (xr.presenting) { renderChat(); xr.openChat(open); }
  else setChat(open);
  return agent.scene.tools;
}

function setChat(open: boolean) {
  chatBox.hidden = !open || !agent;
  chatButton.setAttribute("aria-expanded", String(!chatBox.hidden));
  fab.hidden = !agent || !chatBox.hidden;
  if (!chatBox.hidden) {
    releaseLook();
    held.clear();
    chatInput.focus();
  } else chatInput.blur();
  renderChat();
}
function submitChat(text: string) {
  if (!agent || !text.trim() || agent.chat.state === "offline") return;
  chatInput.value = "";
  if (agent.chat.state === "ready") setChat(false);
  agent.chat.send(text);
}
const chatMessage = (you: boolean, body: string) =>
  `<div class="msg${you ? " you" : ""}"><b>${you ? "You" : "Agent"}</b> <span class="md">${body}</span></div>`;
function renderChat() {
  if (!agent) return;
  const { chat, figure } = agent;
  figure.think(chat.state === "busy" || chat.state === "starting");
  const last = chat.messages.at(-1);
  if (chat.state === "starting" || chat.state === "offline") figure.say(chat.status);
  else if (last?.from === "agent" && (spoken !== chat.messages.length || previousState === "starting")) {
    figure.say(last.text, 12000);
    spoken = chat.messages.length;
  } else if (chat.state !== previousState) {
    if (chat.state === "busy") figure.say("Let me work on that…");
    else if (last?.from !== "agent" || previousState === "offline") figure.hush();
  }
  previousState = chat.state;
  xr.chatChanged?.();
  if (!chatBox.hidden) seen = spoken;
  fab.classList.toggle("new", seen < spoken);
  if (chatBox.hidden) return;
  part("chatstate").textContent = chat.status;
  chatInput.disabled = chat.state === "offline";
  const log = part("chatlog");
  log.innerHTML = chat.messages.slice(-8).map(m => chatMessage(m.from === "you", markdown(m.text, { texParens: true, remote: false, html: false }))).join("");
  typeset(log);
  log.scrollTop = log.scrollHeight;
  part("chatchips").replaceChildren(...chat.suggestions.slice(0, 3).map((s) => {
    const button = document.createElement("button");
    button.textContent = s;
    button.onclick = () => submitChat(s);
    return button;
  }));
}
chatButton.onclick = () => { if (chatBox.hidden) startAgent(); else setChat(false); };
root.classList.toggle("look", LOOK);
fab.onclick = () => setChat(true);
part("chatfold").onclick = () => setChat(false);
part("chatform").onsubmit = (e) => { e.preventDefault(); submitChat(chatInput.value); };
chatBox.onkeydown = (e) => { if (e.key === "Escape") { e.stopPropagation(); setChat(false); } };
const Speech = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
if (Speech) {
  mic.hidden = false;
  mic.onclick = () => {
    if (recognition) return recognition.abort();
    const owner = agent, r = recognition = new Speech();
    mic.classList.add("on");
    r.onresult = (e) => { if (agent === owner) submitChat(e.results[0]?.[0]?.transcript ?? ""); };
    r.onend = r.onerror = () => { recognition = null; mic.classList.remove("on"); };
    r.start();
  };
}
addEventListener("pagehide", stopAgent);

function embed() {
  root.classList.add("embed");
  let current = null;
  addEventListener("message", (e) => {
    const m = e.data;
    if (e.source !== window.parent || e.origin !== location.origin || m?.version !== 1) return;
    if (m.sagebrush === "space-file" && Number.isSafeInteger(m.id)) return answered(m);
    if (m.sagebrush !== "space-load" || detached) return;
    arrive(m);
  });
  // (never over unsaved edits, also when it has waited for an entry)
  const arrive = (m) => editing.dirty ? editing.external(() => receive(m)) : receive(m);
  function receive(m) {
    const name = String(m.name ?? "space");
    const again = name === current;
    // (written again while an object of it is entered, as a folder is once its files are read: it waits until you are in,
    //  or refused, so the entry goes on. Only the latest is kept, and another space takes its place at once)
    if (again && entry) { entry.refreshed = () => arrive(m); return; }
    if (!again) entry = null;
    if (!again) ui.space.innerHTML = `<option selected>${esc(name)}</option>`;
    current = name;
    load(name, m.space, again, { write: Number.isSafeInteger(m.revision) ? hostWriter(m.revision) : undefined }).then(async () => {
      // (the file's selection, unless the person has selected an object meanwhile: theirs is the later)
      if (!again && typeof m.selected === "string") setTimeout(() => { if (selected === null) window.space3d.select(m.selected); }, 300);
      // (enter: a file of the tree whose room is entered at once, the first time the space is sent (a notebook's
      //  Open in 3D); Back then leads out to its folder)
      if (!again && typeof m.enter === "string") {
        const nd = space?.nodes?.find((n) => n.kind === "file" && n.path === m.enter);
        if (!nd) { ui.status.textContent = "couldn't find " + m.enter + " in this folder"; return; }
        await enterRoom(nd, true);
      }
    }).then(() => shown(m), (e) => { fail(e); shown(m, String(e?.message ?? e)); });
  }
  // (a version of it: which one is there now, or why it can't be)
  const shown = (m, error?: string) => { if (LOOK) window.parent.postMessage({ sagebrush: "space-shown", version: 1, revision: m.revision, error }, location.origin); };
  window.parent.postMessage({ sagebrush: "space-ready", version: 1 }, location.origin);
}
// (TimeTravel of a person's own space, on this page of its own; in a frame, the page around it has it)
let its: ReturnType<typeof travel> | null = null;
async function past(own: Own | null) {
  const was = its;
  its = null;
  await was?.close();
  if (!own) return;
  its = travel(own, {
    root, button: part<HTMLButtonElement>("timetravel"), say: (t) => { ui.status.textContent = t; },
    may: () => (editing.dirty || editing.saving || editing.loading ? "Save or undo your changes in the space first." : true),
    load: () => load(own.path, own.data, true, { write: own.writer() }),
    shown: (on) => { held.clear(); if (on) releaseLook(); renderer.setAnimationLoop(on ? null : tick); },
  });
}
async function start() {
  if (embedded) return embed();
  editing.busy(true);
  const list = await fetch("spaces.json").then(r => r.json()).catch(() => []);
  const want = new URLSearchParams(location.search).get("space") ?? (list.includes("intro.space.json") ? "intro.space.json" : list[0]);
  const sel = ui.space;
  sel.innerHTML = list.map((f) => `<option${f === want ? " selected" : ""}>${esc(f)}</option>`).join("");
  const own = new URLSearchParams(location.search).get("file");
  if (own) sel.add(new Option(own, own, true, true));
  const open = async (path, local) => {
    sel.disabled = true;
    if (!editing.loading) editing.busy(true);
    try {
      if (local) {
        const own = await readOwn(path);
        await load(path, own.data, false, { write: own.writer() });
        await past(own);
      } else { await load(path); await past(null); }
    } finally {
      if (editing.loading) editing.busy(false);
      sel.disabled = false;
    }
  };
  sel.onchange = () => {
    if (editing.loading || editing.saving || (editing.dirty && !confirm("Discard unsaved space edits?"))) { sel.value = spaceName; return; }
    const path = sel.value, local = !list.includes(path);
    open(path, local).then(() => {
      window.history.replaceState(null, "", (local ? "?file=" : "?space=") + encodeURIComponent(path));
    }, (e) => { sel.value = spaceName; fail(e); });
  };
  // (#sel=ID: that object selected, as an agent or a link left it)
  const wantSel = /#sel=([^&]+)/.exec(location.hash)?.[1];
  await open(own ?? want, !!own);
  if (wantSel) setTimeout(() => { if (selected === null) window.space3d.select(decodeURIComponent(wantSel)); }, 300);
}
function fail(e) { ui.status.textContent = "couldn't load: " + (e?.message ?? e); }
start().catch(fail);

// ---------------------------------------------------------------- a headset (xr.ts): Enter VR, Enter AR
// (offered only where the browser can enter one (web/xr-input.js); its code is loaded then, before any click, so a
//  click enters at once, as the browser asks of a session; until then, and elsewhere, never presenting)
let xr: any = { presenting: false, step(_dt: number) {}, roomChanged() {} };
const xrApi = {
  renderer, scene, camera, controls, runnable, language, startAgent,
  chat: () => agent?.chat,
  agentFigure: () => agent?.figure.group,
  pickables: () => pickables,
  select: (nd) => setSelected(nd ? nd.id : null),
  // (the views the desktop goes to: an object's, and everything's)
  viewOf: (nd, dist) => viewOf(space.nodes.indexOf(nd), dist),
  // (a room's view of everything level with its middle: a headset turns you about the vertical only, so from above
  //  the room would sit low in your view)
  home: () => { if (!space) return null; const h = homeView(positions); return space.room && positions !== PG ? { ...h, to: h.to.clone().setY(h.toT.y) } : h; },
  runAll: () => ui.runall.click(),
  // (tours in a headset: the stop to show, and its narration)
  tours: () => toursOf(),
  tourNow: () => (tour ? { title: tour.t.title ?? "Tour", i: tour.i, n: tour.t.steps.length } : null),
  startTour: (k) => { const t = toursOf()[k]; if (!t) return null; tour = { t, i: -1, space, done: 0, ms: 0, since: performance.now() }; return tourStep(1); },
  tourStep: (d) => tourStep(d),
  endTour: () => endTour(),
  run: (nd) => runNode(nd),
  // (rooms in a headset: what can be entered, entering, and leaving)
  canEnter: (nd) => !!enterKind(nd),
  noRoomWhy: (nd) => noRoomWhy(nd),
  focus: () => focusNode,
  // (the floor: its mesh, to step along, and its height; at a point, the ground's there: a terrace, or the floor)
  ground: () => ground,
  walkable: () => walkable(),
  floorY: (x, z) => (x === undefined ? floorY : groundAt(x, z)),
  fullText: (nd) => fullText(nd),
  linkLabels: (nd) => linkLabels(nd),
  enter: (nd) => enterRoom(nd),
  inRoom: () => scopes.length > 0,
  depth: () => scopes.length,
  has: (nd) => !!space?.nodes.includes(nd),
  leave: () => leaveRoom(),
  glow: (nd, v) => setGlow(nd, v),
  theme: () => T,
  changed(on, mode) {
    if (on) setChat(false);
    if (space) shadows(objects, onGround() && !morph && ground.visible);
    ui.vr.textContent = on && mode === "immersive-vr" ? "Exit VR" : "Enter VR";
    ui.ar.textContent = on && mode === "immersive-ar" ? "Exit AR" : "Enter AR";
    if (!on) setDeskWalk(deskWalk, drone); else { releaseLook(); brake(); floorMark.visible = false; beacon.hide(); }
  },
};
const xrFail = (e) => (ui.status.textContent = "couldn't start: " + (e?.message ?? e));
ui.vr.onclick = () => { xr.enter?.("immersive-vr")?.catch(xrFail); };
ui.ar.onclick = () => { xr.enter?.("immersive-ar")?.catch(xrFail); };
void (async () => {
  const [vr, ar] = await Promise.all([xrSupported("immersive-vr"), xrSupported("immersive-ar")]);
  if (!vr && !ar) return;
  const { setupXR } = await import("./xr.ts");
  xr = setupXR(xrApi);
  ui.vr.hidden = !vr;
  ui.ar.hidden = !ar;
})().catch(() => { /* (no headset here: the buttons stay hidden) */ });
// (walking or flying, as kept)
setDeskWalk(deskWalk);
ui.move.onclick = () => setDeskWalk(!deskWalk);
// (the help card: how to move, and the keys)
let helpShown = false;
function showHelp(on: boolean) {
  if (on) {
    if (aiming) releaseLook();
    chart.shortcut("escape");
  }
  helpShown = on;
  ui.helpcard.hidden = !on;
}
ui.helpbtn.onclick = () => showHelp(!helpShown);
part("allkeys").onclick = () => showHelp(true);
ui.helpcard.querySelector<HTMLElement>(".close").onclick = () => showHelp(false);
// Animate the signs alone. The posts, layout, supports and camera targets stay put.
let arriving: number | null = null, popping = null;
function stepSigns(now: number) {
  if (arriving !== null) {
    const t = reduced.matches ? 700 : now - arriving;
    objects.forEach((o, i) => {
      const u = THREE.MathUtils.clamp((t - 240 * i / objects.length) / 460, 0, 1);
      o.children[0].scale.setScalar(1 - 0.24 * (1 - u) ** 3);
    });
    if (t >= 700) arriving = null;
  }
  if (popping) {
    const t = reduced.matches ? 1 : THREE.MathUtils.clamp((now - popping.start) / 420, 0, 1);
    popping.slab.scale.setScalar(1 + 0.12 * Math.sin(t * Math.PI * 2) * (1 - t) ** 2);
    if (t === 1) popping = null;
  }
}
part("showpatterns").onclick = () => {
  ui.settings.open = false;
  patternsPanel.open = true;
  patternsPanel.querySelector("summary").focus();
};
part("about").onclick = () => {
  if (editing.active) part("edit").click();
  ui.settings.open = false;
  showHelp(false);
  setFold(false);
  patternsPanel.open = true;
  if (layers?.first) showOverlay(layers.first);
};
part("export").onclick = () => {
  if (!space) return;
  try {
    const doc = directory && !scopes.length ? editing.document : space;
    const nodes = [...space.nodes.slice(0, doc.nodes.length), ...layers.sources()].map(({ _out, _in, _file, _full, ...node }) => node);
    const data = JSON.stringify(checkSpace({ ...doc, nodes, textures: layers.snapshot() }));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([data], { type: "application/json" }));
    a.download = "patterns.space.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  } catch (e) { ui.status.textContent = "Cannot export: " + e.message; }
};
const fpsMeter = part("fps");
let lastTick = performance.now(), frames = 0, fpsStart = lastTick, fpsFrame = 0;
function tick(now) {
  frames++;
  const dt = Math.max(0, Math.min(0.1, (now - lastTick) / 1000));
  if (!renderer.xr.isPresenting && space) quality(now - lastTick);
  lastTick = now;
  stepAgent(now, dt);
  if (xr.presenting) xr.step(dt);
  else {
    stepFlight(now);
    if (destination) path.start.copy(camera.position);
    const pad = gamepad(dt);
    if (drone) stepDrone(dt);
    else if (deskWalk) {
      if (!flight && !morph) stepWalk(dt, pad); else stopWalk();
    } else stepFly(dt);
    // (no blink under way (cancelled by a look, a step, a switch): no darkness either)
    if (!(deskWalk && !flight?.cruise && flight?.ms > 1)) ui.fade.style.opacity = "0";
    // While walking the eye belongs to the walker. Reconstructing it from orbit angles on every frame
    // can move it by a few ulps even on a pure look, and the result depends on the number of frames.
    if (deskWalk) camera.lookAt(controls.target);
    else controls.update();
    if (aiming && !flight && !morph) {
      camera.updateMatrixWorld();
      hover(pick(innerWidth / 2, innerHeight / 2));
      if (pad?.open) openTarget();
    } else if (aiming) hover(null);
    if (drone) { camera.rotateZ(roll); telemetry(); }
    if (space) chart.draw(camera, controls.target);
  }
  stepMorph(now);
  stepMath(dt);
  const motion = reduced.matches ? 0 : dt;
  sky.visible = !!sky.material.map && !!scene.background;
  if (sky.visible) {
    sky.position.copy(eye());
    sky.scale.setScalar(camera.far * 0.9);
  }
  if (!xr.presenting) sky.rotation.y += motion * 0.006;
  ink.offset.x = (ink.offset.x - motion * 0.62) % 1;
  if (space) { stepSigns(now); stepZoom(); stepLandmarks(); if (motion) stepGlyphs(dt); }
  if (destination && !xr.presenting) stepQuest();
  if (now - fpsStart >= 500) {
    fpsMeter.textContent = (layers?.busy || (runningNode && layers?.active(runningNode)) ? "● " : "") + (quality.flat() ? "Auto (low) · " : "") +
      Math.round((frames - fpsFrame) * 1000 / (now - fpsStart)) + " fps";
    fpsFrame = frames; fpsStart = now;
  }
  renderer.render(scene, camera);
}
// (the renderer's loop: the browser's frames, or the headset's while in VR)
renderer.setAnimationLoop(tick);
// (for tests and the curious: the loaded space and the camera)
// (the API for an agent driving the page, and for tests: what is selected, select an object (and fly to it), the
// space, Back and Forward)
window.space3d = {
  startAgent,
  get agent() { return agent?.chat ?? null; },
  get agentFigure() { return agent?.figure.group ?? null; },
  get unsaved() { return editing.dirty; },
  get space() { return space; }, get objects() { return objects; }, camera, controls,
  // (a space given directly: checked as one read from a file)
  load: (s, name = "space") => editing.loading || editing.saving || (editing.dirty && !confirm("Discard unsaved space edits?")) ? Promise.resolve() : load(String(name), s),
  get selection() { return selectionOf(selected); },
  select(id) { const nd = space?.nodes.find((n) => n.id === id); if (!nd) return false; openOverlay(nd); return true; },
  back, forward, frame: () => frame(positions, true), flyTo,
  // (rooms: enter the object with this id; leave the room you are in; where you are)
  enter(id) { const nd = space?.nodes.find((n) => n.id === id); return nd ? enterRoom(nd) : Promise.resolve(false); },
  leave() { const v = leaveRoom(); if (v) flyBack(v); return !!v; },
  get room() { return scopes.length ? roomPath() : null; },
  get floorY() { return floorY; },
  groundAt: (x, z) => groundAt(x, z),
  get grounded() { return onGround(); },
  setGround: (on) => setGround(!!on),
  get terraces() { return blocks.length; },
  get floorLinks() { return floorEdges; },
  get walking() { return deskWalk; },
  get feet() { return feetY(); },
  // (the headset's, for its tests: presenting, its panel, its rig; and the frames drawn so far)
  get xr() { return xr; },
  get frames() { return frames; },
};

// (the page's API, for an agent driving it and for tests)
declare global { interface Window { space3d: any } }
