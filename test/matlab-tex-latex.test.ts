import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// The Interpreter 'latex' (lib/_matlab_tex.py's latex()): a set of LaTeX's mathematics, translated into the markup the
// figures' text is drawn from; the rest an error.  What is expected is LaTeX's rules, written out by hand.

const cli = (...args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });

/** f's result for each string, or its error */
function each(f: string, strings: string[]): string[] {
  return JSON.parse(cli("-c", `
import json, _matlab_tex as t
def styled(s):
    out = []
    t.walk(t.latex(s), lambda x, st: out.append(("*" if st["bold"] else "") + ("/" if st["italic"] else "") + x + "@" * len(st["stack"])), 10)
    return "|".join(out)
def error(s):
    try:
        t.latex(s)
    except Exception as e:
        return str(e).split("': ", 1)[1]
    return "no error"
def plain(s):
    return t.plain(t.latex(s))
print(json.dumps([${f}(s) for s in json.loads(${JSON.stringify(JSON.stringify(strings))})]))
`));
}

test("latex: letters italic, digits, capitals of Greek and functions upright; spaces from the classes of symbols", () => {
  const cases: [string, string][] = [
    ["Height of $h$", "Height of |/h"],
    // (a script's items are marked @)
    [String.raw`$\alpha_1^{2n}$`, "/α|1@|2@|/n@"],
    [String.raw`$\Omega 7\sin x$`, "Ω7\u2009sin\u2009|/x"],
    ["$a+b=-c$", "/a|\u2005+\u2005|/b|\u2004=\u2004−|/c"],
    // (no such spaces in a script)
    ["$x^{a+b}$", "/x|/a@|+@|/b@"],
    [String.raw`$\mathbf{M\beta}$ $\mathrm{d} t$`, "*M|/β| d|/t"],
    [String.raw`\textbf{Big $k$} \textit{it} {\bf b} end`, "*Big |/k| |/it| |*b| end"],
    [String.raw`$q\text{ if }p$`, "/q| if |/p"],
    [String.raw`$\hat{u}\,\mathbb{RB}$`, "/u\u0302|\u2009ℝ\u{1d539}"],
    ["$g''(3)$ $g^{\\prime}$", "/g|′′(3) |/g|′"],
    [String.raw`$\left[u\right.$`, "[|/u"],
    ["", ""],
    // (text: quotes, dashes, escapes, spaces)
    ["  ``it's''  9--5 --- 40\\% \\$ \\_ \\{", "“it’s” 9–5 — 40% $ _ {"],
    ["$\\{0,8\\}$", "{0,\u20098}"],
  ];
  assert.deepEqual(each("styled", cases.map((c) => c[0])), cases.map((c) => c[1]));
});

test("latex: a fraction's parts are centred over each other, with a bar as wide as the wider, and the text goes on after it", () => {
  assert.deepEqual(each("plain", [String.raw`$\frac{u+1}{v}w$`, String.raw`$\frac38$`]), ["(u+1)/(v)\u2009w", "(3)/(8)"]);
  const [svg] = each("(lambda s: t.svg(t.latex(s), 10))", [String.raw`$\frac{7}{100}$z`]);
  const spans = [...svg.matchAll(/<tspan ([^>]*)>([^<]*)</g)].map((m) => ({
    text: m[2], ...Object.fromEntries([...m[1].matchAll(/([\w-]+)="([^"]*)"/g)].map((a) => [a[1], a[2]])) as Record<string, string>,
  }));
  assert.deepEqual(spans.map((s) => s.text), ["7", "100", "—", "z"]);
  let x = 0, y = 0;
  const at = spans.map((s: any) => {
    x += Number(s.dx ?? 0);
    y += Number(s.dy ?? 0);
    const w = Number(s.textLength ?? 0), r = { x, w, y, mid: x + w / 2 };
    x += w;
    return r;
  });
  const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.03, a + " is not " + b);
  close(at[0].mid, at[2].mid);
  close(at[1].mid, at[2].mid);
  close(at[2].x, 0);
  assert.ok(at[2].w > at[1].w && at[1].w > at[0].w);
  close(at[3].x, at[2].w);
  assert.ok(at[0].y < 0 && at[1].y > 0);
  close(at[2].y, 0);
  close(at[3].y, 0);
});

test("latex: what is not supported, or not LaTeX, is an error", () => {
  const no = (what: string) => what + " is not supported in Sagebrush";
  const cases: [string, string][] = [
    [String.raw`$\sqrt{5}$`, no("\\sqrt")],
    [String.raw`\nothing`, no("\\nothing")],
    [String.raw`$$\sum_{j=2}^m j$$`, no("\\sum with scripts in $$...$$, where LaTeX sets them above and below (use $...$)")],
    [String.raw`$\frac{\frac13}{4}$`, no("a fraction within a fraction or between \\left and \\right")],
    [String.raw`$\left(\frac13\right)$`, no("a fraction within a fraction or between \\left and \\right")],
    [String.raw`$\frac13^2$`, no("a script on a fraction")],
    [String.raw`$\hat{uv}$`, no("\\hat over anything but one letter")],
    ["$$u$$ v", no("$$ with other text on its line, or with nothing between")],
    ["\u00fc", no("the character \u00fc outside of mathematics")],
    ["$u", "a $ with no closing one"],
    ["$u}$", "a closing brace with no opening one"],
    ["{u", "an opening brace with no closing one"],
    ["u_v", "_ is mathematics: write it between dollar signs, $...$ (or \\_ for an underscore)"],
    [String.raw`\pi`, "\\pi is mathematics: write it between dollar signs, $...$"],
    ["9%", "% has a meaning of its own in LaTeX: write \\%"],
    ["$u^2^3$", "two superscripts on one symbol"],
    ["$u_$", "_ needs its argument"],
    [String.raw`$\frac{1}$`, "\\frac needs its argument"],
    [String.raw`$\left(u$`, "\\left with no \\right"],
    ["u\\", "a backslash at the end"],
  ];
  assert.deepEqual(each("error", cases.map((c) => c[0])), cases.map((c) => c[1]));
});

test("MATLAB figures draw LaTeX in titles, labels, legends, ticks and bars' labels, and by default if set; a fraction in 3-D: the SVG alone", async () => {
  const { notebookSession } = require("../src/notebook-session");
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.ready;
  const cells = [
    "plot(1:4); title({'one $u_3$', 'two'}, 'Interpreter', 'latex'); xlabel('$\\omega$', 'Interpreter', 'latex'); legend('$v \\le 6$', 'Interpreter', 'latex'); xticks([1 4]); xticklabels({'$2\\pi$', 'b'}); set(gca, 'TickLabelInterpreter', 'latex')",
    "set(groot, 'defaultTextInterpreter', 'latex'); plot(1:4); title('$\\rho$'); set(groot, 'defaultTextInterpreter', 'remove')",
    "surf(peaks(5)); title('$\\Delta w$', 'Interpreter', 'latex')",
    "surf(peaks(5)); title('$\\frac{3}{8}$', 'Interpreter', 'latex')",
    "b = bar([1 3]); b.Labels = {'$\\mu$', 'n'}; b.Interpreter = 'latex';",
  ];
  for (let i = 0; i < cells.length; i++) await s.handle({ id: i + 1, code: cells[i], matlab: true });
  const shown = (id: number) => msgs.find((m) => m.id === id && m.display)?.display ?? {};
  const svg = (id: number) => shown(id)["image/svg+xml"] ?? "";
  for (const t of [">u</tspan>", ">two</tspan>", ">ω</tspan>", ">v</tspan>", "≤", ">π</tspan>"]) assert.ok(svg(1).includes(t), t);
  assert.ok(!svg(1).includes("$"));
  assert.match(svg(2), /<tspan font-weight="normal" font-style="italic" font-family="serif">ρ<\/tspan>/);
  const scene = "application/vnd.sagebrush.scene3d+json";
  assert.deepEqual(JSON.parse(shown(3)[scene]).title, [{ t: "Δ", b: false, i: false, f: "serif" }, { t: "w", b: false, i: true, f: "serif" }]);
  assert.ok(svg(4).includes("—") && !shown(4)[scene]);
  assert.match(svg(5), /font-style="italic" font-family="serif">μ</);
});
