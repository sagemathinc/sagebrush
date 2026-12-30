// ci: checks.3 order=151 runner=bun
// Where a remote kernel's or agent host's strings could reach this page's markup, URLs, styles or code (issue #3539,
// OUT-ISO phase 2 for host kernels): the page's origin holds the device's signing key, so host content is drawn only
// in the isolated frame (output-frames.js), or as text.  A ratchet, read from the source:
//   S-1  in the files that handle host data on the page (the remote kernel and terminal paths, the agent host's
//        channel, the 3D and graph viewers a remote kernel's data drives), every line with a sink (markup, a URL or
//        src/href set, an interpolated cssText, url(), eval, new Function, a string timer, srcdoc) is one listed here,
//        each read and found to carry no host string; a new one fails, and a listed one gone must leave the list;
//   S-2  in notebook.js, each place that puts markup in the page checks for a remote kernel first;
//   S-3  output-frames.js is the only frame host outputs are drawn in: imported by notebook.js only (outside tests),
//        its frame sandboxed "allow-scripts" exactly, never allow-same-origin.
//   bun web/test-host-sinks.mjs
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { withMark } from "../src/exact-json.ts";

const here = dirname(fileURLToPath(import.meta.url));
let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 900) : "")); if (!c) failures++; };

// (an interpolated cssText, on its line or a template's line continuing it, counts as a sink; a constant one doesn't)
const SINK = /innerHTML|outerHTML|insertAdjacentHTML|document\.write|srcdoc|\beval\(|new Function|setTimeout\(\s*["'`]|setAttribute\(\s*["'](?:href|src|style|on[a-z]+)["']|\.(?:href|src)\s*=[^=]|cssText\s*=.*\$\{|^`[^`]*\$\{[^`]*`;?$|new URL\(|\burl\(/;
// (a line of code, not a comment's)
const code = (line) => !/^\s*(\/\/|\*|\/\*)/.test(line);
const sinks = (file) => readFileSync(join(here, file), "utf8").split("\n").map((l, i) => [i + 1, l.trim()]).filter(([, l]) => code(l) && SINK.test(l));

// Each file's sink lines, as their text (trimmed), and why none carries a host string
const ALLOWED = {
  "viewer3d.js": [
    // (the still picture: a blob this page made from its own canvas)
    "still.src = stillUrl = URL.createObjectURL(b);",
    // (a title's weight and padding: one of two constants each)
    "t.style.cssText = `text-align:center;font-weight:${weight};font-size:15px;margin:0;padding:${pad}`;",
    // (the colour bar's stops: numbers, each made by Math.round or toFixed from the checked colour map)
    "`background:linear-gradient(to top,${stops.join(\",\")})`;",
    // (a 2D text's place and size: numbers, coerced with + and toFixed; its colour a property, checked #rrggbb)
    "s.style.cssText = `position:absolute;left:${(+t.position[0] * 100).toFixed(2)}%;top:${(+t.position[1] * 100).toFixed(2)}%;font-size:${12 * (+t.size || 1)}px`;",
    // (the help: a constant)
    "help.innerHTML = \"<b>Orbit<\\/b> drag: rotate (flick to spin) · right/shift-drag: pan · wheel: zoom to the cursor \" +",
  ],
  "graph/view.ts": [
    // (the download: this page's own canvas)
    "a.href = canvas.toDataURL(\"image/png\");",
  ],
  "notebook/remote-client.js": [
    // (the remote's address: the person's own setting, never a kernel's output)
    "u = new URL(String(base));",
    // (a request this client makes, to that address)
    "const u = new URL(url);",
  ],
  "notebook/remote-kernel.js": [],
  "notebook/remote-gate.js": [],
  "notebook/remote-ui.js": [],
  "notebook/remote-terminal-view.ts": [],
  "workspace/fleet-channel.ts": [],
  // (the frame itself: its height, a number this page measured; the shell's page, a constant built in)
  "notebook/output-frames.js": [
    "export function createOutputFrames({ srcdoc = null, url = null, cap = DEFAULT_CAP, root = null, onEvent = () => {}, loadMs = LOAD_MS, commitMs = COMMIT_MS } = {}) {",
    "if ((srcdoc === null) === (url === null)) throw new Error(\"output frames: exactly one of srcdoc and url\");",
    "f.style.cssText = `border:0;width:100%;display:block;color-scheme:light;height:${a.height ?? INITIAL_PX}px`;",
    "if (srcdoc !== null) f.srcdoc = srcdoc; else f.src = url;",
    // (mathSrcdoc, issue #3601: this site's own two math files, by their fixed names, with their pinned integrity)
    "const r = await fetcher(new URL(\"/\" + f, base), { integrity, credentials: \"same-origin\" });",
  ],
};
for (const [file, allowed] of Object.entries(ALLOWED)) {
  const found = sinks(file);
  const extra = found.filter(([, l]) => !allowed.includes(l));
  const gone = allowed.filter((a) => !found.some(([, l]) => l === a));
  ok(!extra.length && !gone.length, `S-1 ${file}: its ${found.length} sink line(s) are the ${allowed.length} listed, each carrying no host string`, { extra, gone });
}

// S-2: notebook.js, each function putting markup into the page, a remote kernel's check before its sink
{
  const src = readFileSync(join(here, "notebook", "notebook.js"), "utf8");
  const body = (name) => { const i = src.indexOf(`function ${name}(`); return i < 0 ? null : src.slice(i, src.indexOf("\n  }\n", i)); };
  for (const [name, sink, guard] of [
    ["appendHtml", "el.innerHTML", "if (drawingHost) return appendHostOutput("],
    ["appendMarkdown", "el.innerHTML", "if (drawingHost) return appendHostOutput("],
    ["appendLatex", "typesetMath(el)", "if (drawingHost) return;"],
    ["drawDisplay", "fig.appendChild(svg)", "if (svg && drawingHost"],
  ]) {
    const b = body(name);
    const g = b?.indexOf(guard) ?? -1, s = b?.indexOf(sink) ?? -1;
    ok(b && g >= 0 && s > g, `S-2 notebook.js ${name}: a remote kernel's output is turned away (${guard.trim()}) before ${sink}`, { found: !!b, guard: g, sink: s });
  }
  // (and the plain picture's branch, the last before its own SVG is put in the page: the check comes right before it)
  {
    const b = body("drawDisplay") ?? "";
    ok(/if \(svg && drawingHost\) return appendHostOutput\(box, b, "svg", [^\n]*\n\s*if \(svg\) \{\s*fig\.appendChild\(svg\);/.test(b), "S-2 notebook.js drawDisplay: a host's plain SVG is turned away (if (svg && drawingHost) return appendHostOutput(...)) right before fig.appendChild(svg)");
  }
  // (a host's output is one a remote kernel sends now, or one in a cell a remote kernel last ran, marked in the cell's
  //  own metadata, which no kernel writes: a reload or a synced copy, with this browser's interpreter bound, still draws
  //  it isolated, and output metadata is never changed)
  {
    // (withMark, run: the mark set, and taken out, whatever metadata the cell's file has)
    const marks = [undefined, null, {}, { a: 1 }, ...["x", 3, null, {}, [], [1], { own: 1 }, { hostOutputs: "yes" }, { hostOutputs: false }, { replaced: '"x"' }, { v: [1], numbers: { '["metadata","sagebrush"]': '{"v":[1]}' } }, { numbers: { '["metadata","sagebrush"]': '"x"' } }].map((sagebrush) => ({ sagebrush }))]
      .every((md) => { const on = withMark(md, "hostOutputs", true); return on?.sagebrush?.hostOutputs === true && withMark(on, "failed", true)?.sagebrush?.hostOutputs === true && withMark(withMark(on, "failed", true), "failed", undefined)?.sagebrush?.hostOutputs === true && withMark(on, "hostOutputs", undefined)?.sagebrush?.hostOutputs === undefined; });
    const b = body("appendDisplay") ?? "", run = body("execCell") ?? "", mark = body("setHostOutputs") ?? "";
    const set = b.indexOf("const host = sinkHost || hostCell(box);"), use = b.indexOf("drawingHost = host;"), draw = b.indexOf("drawDisplay(box, b, md)");
    ok(set >= 0 && use > set && draw > use && /finally \{\s*drawingHost = outer;/.test(b) && !/sbMd = \{|HOST_MARK/.test(b)
      && /setHostOutputs\(cell, !!runK\?\.remote\)/.test(run) && /const k = runK;/.test(run) && /\}, k, keep \? replaceOutput : null\),/.test(run) && /display\(b, md, result\) \{ beforeDisplay\?\.\(\); return appendDisplay\(box, b, md, result, !!k\?\.remote\); \}/.test(src) && /areaSink\(interactBox\(target, k\), undefined, k\)/.test(src) && /appendDisplay\(box\(\), b, md, false, !!ik\?\.remote\)/.test(src) && /execCell\(cell, code, forget, scoped, extra, null, k, stillPlanned\)/.test(src) && /\}, k\) : Promise\.resolve\(undefined\)/.test(src) && /^\s*if \(on === \(cell\.metadata\?\.sagebrush\?\.hostOutputs === true\)\) return;\s*cell\.metadata = withMark\(cell\.metadata, "hostOutputs", on \|\| undefined\);\s*$/.test(mark.replace(/^[^{]*\{|\}\s*$/g, "")) && marks && /hostOutputs === true/.test(src)
      && /parked \?\?= new Map\(\)\)\.set\(cell\.id, \{[^\n]*host: !!k\?\.remote \}\)/.test(run) && /live\.out\.replaceChildren\(\.\.\.cell\.out\.childNodes\);\s*adoptInteracts\(live\.out\);\s*setHostOutputs\(live, !!k\?\.remote\);/.test(run) && /c\.out\.replaceChildren\(\.\.\.r\.nodes\);\s*adoptInteracts\(c\.out\);\s*setHostOutputs\(c, r\.host\);/.test(src)
      && /const mark = !keepLocal && "metadata" in rc \? remoteMark : baseMark === null \? localMark \|\| remoteMark : localMark !== baseMark \? localMark : remoteMark;\s*(\/\/[^\n]*\s*)*setHostOutputs\(c, mark\);\s*if \(mark !== localMark\) redrawAs\(c\.out, mark, rc\.outputs\);/.test(src)
      && /if \(host \? el\.tagName === "FIGURE" && !el\.querySelector\("svg"\) : !\(el\.matches\(HOST_DRAWN\) \|\| el\.querySelector\(HOST_DRAWN\)\)\) continue;\s*(\/\/[^\n]*\s*)*const tmp = document\.createElement\("div"\);\s*el\.replaceWith\(tmp\);\s*appendDisplay\(tmp, \{ \.\.\.\(el\.sbBundle \?\? \{\}\), \.\.\.\(el\.sbFull \?\? \{\}\) \}, el\.sbMd \?\? \{\}, !!el\.sbResult, host\);/.test(src)
      && /if \(host && els\.some\(\(el\) => !el\.sbFull && !el\.sbBundle && el\.tagName !== "PRE"\)\) \{\s*forgetInteracts\(box\);\s*box\.replaceChildren\(\);\s*return loadOutputs\(box, outs\);/.test(src)
      && /const HOST_DRAWN = "sb-host-output, \.latex-out > \.math:not\(\[data-tex\]\)";/.test(src)
      && /const remoteMark = "metadata" in rc \|\| \(keepLocal && c\.type === "code"\) \? sbOf\(rc\)\.hostOutputs === true : localMark;/.test(src),
      "S-2 notebook.js appendDisplay: an output is drawn as a host's when the run it came from is on a remote kernel (carried by every sink: a cell run, a wave, an interact, a target), or its cell is marked a host's (sagebrush.hostOutputs, set from the run's own kernel, and with a run that ended while its notebook was away when it is put back; in a synced copy with equal outputs, merged against the base and drawn again when it changes, element by element from its own bundle (redrawAs: marked, all but pictures, isolated; unmarked, where a host's drawing differs); a synced copy's cell without metadata has none; a replacement that names the metadata brings its mark, or none); output metadata is never stamped", { set, use, draw });
  }
  // (every markup sink in notebook.js, by its line's start, and what it carries: never a kernel's string unescaped)
  const MARKUP = [
    "const menu = document.body.appendChild(h(\"div\", \"sbnb-pop sbnb-menu\", { hidden: true, innerHTML: MENU_HTML }));", // (a constant)
    "const keysDlg = document.body.appendChild(h(\"dialog\", \"sbnb-pop sbnb-keys\", { innerHTML: KEYS_HTML }));", // (a constant)
    "cell.hl.innerHTML = cell.type === \"code\" ?", // (the person's own cell text, highlighted: escaped)
    "el.innerHTML = renderMarkdown(b[\"text/markdown\"]", // (a local kernel's Markdown; a remote one's turned away above)
    "el.innerHTML = safe ?? safeHtml(b[\"text/html\"]", // (a local kernel's HTML, made safe once; a remote one's turned away above)
    "t.innerHTML = html;", // (showsSomething: HTML already made safe, in an inert <template> never put in the page, to see whether it shows anything)
    "t.innerHTML = renderMarkdown(text, { attachments, fileFolder: folder,", // (mergedMarkdown: the person's own Markdown cells, in an inert <template> never put in the page, to compare what they show)
    "return t.innerHTML.replace(", // (the same, read)
    "completer.innerHTML = `<li class=\"sbnb-comp-wait\" aria-disabled=\"true\">loading ${esc(LANG_NAME[mode] ?? mode)}…</li>`;", // (a language's name)
    "el.innerHTML = `<div class=\"gutter\" draggable=\"true\" title=\"Drag to move the cell\">", // (a constant)
    "cell.md.innerHTML = cell.ta.value.trim() ? renderMarkdown(cell.ta.value", // (the person's own Markdown cell)
    "code.innerHTML = html;", // (a rendered Markdown cell's own fence text, highlighted again: escaped)
    "d.innerHTML = safeHtml(String(c.value ?? \"\"), { remote: false, pixels: null });", // (an HTML widget: a local kernel's, sanitized (in the else of the line above: a remote one's set as text); HTMLMath's math marked in its text after)
  ];
  const html = src.split("\n").map((l) => l.trim()).filter((l) => code(l) && /innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(l));
  const extra = html.filter((l) => !MARKUP.some((m) => l.startsWith(m))), gone = MARKUP.filter((m) => !html.some((l) => l.startsWith(m)));
  ok(!extra.length && !gone.length, `S-2 notebook.js: its ${html.length} markup sinks are the ${MARKUP.length} listed (constants, the person's own text, a local kernel's output); a kernel's completions are text`, { extra, gone });
  // (the HTML widget's sink: a remote kernel's value set as text on the line before it, never as markup)
  ok(/if \(it\.remote\) d\.textContent = String\(c\.value \?\? ""\);\s*else \{\s*d\.innerHTML = safeHtml\(/.test(src) && /renderInteract\(box, spec, !!k\?\.remote, k \?\? kernel\)/.test(src) && /renderInteract\(box\(\), spec, !!ik\?\.remote, ik\)/.test(src), "S-2 notebook.js: an HTML widget of a remote kernel is drawn as text (its interact knows its kernel is remote, from either sink that draws it)");
}

// S-3: output-frames.js, imported by notebook.js only, its frames sandboxed "allow-scripts" exactly
{
  const files = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? (["node_modules", "dist"].includes(e.name) ? [] : files(join(d, e.name))) : [join(d, e.name)]);
  const users = files(here).filter((f) => /\.(m?[jt]sx?)$/.test(f) && !/\/test-[^/]*$|\.page\.js$/.test(f) && !f.endsWith("output-frames.js"))
    .filter((f) => /from\s+["'][^"']*output-frames\.js["']|import\(\s*["'][^"']*output-frames\.js["']/.test(readFileSync(f, "utf8"))).map((f) => relative(here, f));
  ok(JSON.stringify(users) === '["notebook/notebook.js"]', "S-3: output-frames.js is imported by notebook.js only (outside tests)", users);
  const of = readFileSync(join(here, "notebook", "output-frames.js"), "utf8").split("\n").filter(code).join("\n");
  const sandboxes = [...of.matchAll(/[^\n]*sandbox[^\n]*/g)].map((m) => m[0].trim());
  ok(sandboxes.length === 1 && sandboxes[0] === 'f.setAttribute("sandbox", "allow-scripts");' && !/allow-same-origin/.test(of), "S-3: its one frame is sandboxed \"allow-scripts\" exactly, never allow-same-origin", sandboxes);
}

// S-4: the pages' policies list the packaged shell's script (a srcdoc frame keeps its parent page's policy as well as
// its own: without the hash the shell never runs there, and an isolated output never draws), the runner's don't
{
  const { headersFor } = await import(join(here, "csp.ts"));
  const dir = mkdtempSync(join(tmpdir(), "sb-host-sinks-"));
  try {
    for (const p of ["index.html", "notebook/index.html", "agents/index.html", "space/index.html", "frame/index.html", "runner/index.html"]) {
      mkdirSync(join(dir, dirname(p)), { recursive: true });
      writeFileSync(join(dir, p), "<!doctype html><title>t</title>");
    }
    const SHELL = `'sha256-${"A".repeat(43)}='`;
    const rules = headersFor(dir, [SHELL]).split("\n").reduce((acc, l) => (/^\S/.test(l) && !l.startsWith("#") ? acc.push([l, ""]) : /Content-Security-Policy:/.test(l) && acc.length ? (acc.at(-1)[1] = l) : 0, acc), []);
    const pages = rules.filter(([p]) => ["/", "/notebook/*", "/agents/*", "/space/*", "/frame/*"].includes(p));
    const runner = rules.find(([p]) => p === "/runner/*");
    ok(pages.length === 5 && pages.every(([, csp]) => csp.includes(SHELL)) && runner && runner[1] && !runner[1].includes(SHELL), "S-4: every page's policy lists the output shell's script hash; the runner's doesn't", { pages: pages.map(([p, c]) => [p, c.includes(SHELL)]), runner: runner?.[1]?.includes(SHELL) });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

// S-5: math in the frame (issue #3601; auth's ruling, conditions 1, 4 and 5). Its two hashes are exactly where the
// shell's are: the math script's wherever the shell's script is listed (the shell's meta and hosted policies, every
// site page and every app page, never the runner's or "*"), the math stylesheet's wherever the shell's style is (the
// shell's own policies; a page's style-src admits inline styles already). And the code that renders and loads it
{
  const { buildMathAssets, buildOutputShell, hostedShellFiles } = await import(join(here, "output-shell", "build.mts"));
  const { headersFor } = await import(join(here, "csp.ts"));
  const { pagePolicies } = await import(join(here, "..", "app", "page-csp.ts"));
  const m = buildMathAssets(join(here, "..", "node_modules", "katex", "dist"));
  const shell = await buildOutputShell(Bun.build.bind(Bun), join(here, "output-shell", "shell.js"), m);
  const dir = mkdtempSync(join(tmpdir(), "sb-host-sinks-math-"));
  try {
    for (const p of ["index.html", "notebook/index.html", "agents/index.html", "board/index.html", "runner/index.html"]) {
      mkdirSync(join(dir, dirname(p)), { recursive: true });
      writeFileSync(join(dir, p), "<!doctype html><title>t</title>");
    }
    const all = [];
    all.push(["shell meta", /content="([^"]*)"/.exec(shell.srcdoc)[1].replace(/&quot;/g, '"')]);
    for (const env of ["dev", "prod"]) all.push([`shell hosted ${env}`, /Content-Security-Policy: ([^\n]*)/.exec(hostedShellFiles(shell, ["https://example.org"])["_headers"])[1]]);
    for (const l of headersFor(dir, shell.scriptHashes).split("\n")) if (/Content-Security-Policy:/.test(l)) all.push(["site " + all.length, l]);
    for (const [k, v] of Object.entries(pagePolicies(dir, shell.scriptHashes))) all.push(["app " + k, v]);
    const has = (h) => all.filter(([, csp]) => csp.includes(h)).map(([k]) => k);
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    ok(has(shell.scriptHash).length >= 6 && same(has(m.scriptHash), has(shell.scriptHash)) && same(has(m.styleHash), has(shell.styleHash)) && has(shell.styleHash).length === 3,
      "S-5: the math script's hash is in exactly the policies that list the shell's script, the math stylesheet's in exactly those that list the shell's style", { script: has(shell.scriptHash), math: has(m.scriptHash), style: has(shell.styleHash), mathStyle: has(m.styleHash) });
  } finally { rmSync(dir, { recursive: true, force: true }); }
  const shellSrc = readFileSync(join(here, "output-shell", "shell.js"), "utf8"), nb = readFileSync(join(here, "notebook", "notebook.js"), "utf8");
  ok(/self\.katex\.render\(tex, el, \{ \.\.\.sharedMacros\(tex, macros\), \.\.\.MATH_OPTIONS \}\)/.test(shellSrc) && /return \{ macros, globalGroup: true \};/.test(readFileSync(join(here, "math-macros.js"), "utf8")) && !/renderToString|__renderToHTMLTree/.test(shellSrc)
    && /MATH_OPTIONS = Object\.freeze\(\{ displayMode: true, trust: false, throwOnError: false, strict: "ignore", maxExpand: 1000, maxSize: 50 \}\)/.test(shellSrc),
    "S-5 shell.js: math is katex.render into a node (never an HTML string), with the pinned options (trust false, maxExpand 1000, maxSize 50), and nothing beside them but one render's own macros");
  ok(/if \(drawingHost && PACKAGED_SHELL && OUTPUT_MATH && tex\.length <= FRAME_PROTOCOL\.mathChars\) return appendHostOutput\(box, b, "math", tex\);/.test(nb)
    && /export const MATH_FRAME_CAP = 8;/.test(nb) && /createOutputFrames\(\{ srcdoc, cap: MATH_FRAME_CAP \}\)/.test(nb)
    && /if \(!srcdoc\) \{ mathFramesP = null; return null; \}/.test(nb),
    "S-5 notebook.js: a host's math goes to a math frame (within the TeX cap, 65,536 UTF-16 code units), math frames are their own set of at most 8 live, and a failed asset load is tried again by the next math output");
}

console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
