// A demo agent for the 3D view: what working with an agent in a space might be like, before a real one is connected.
// It understands a few requests about an elliptic curve (any curve the engine knows by its Cremona label, 389a by
// default): plot it, draw its rational points, plot it modulo every prime up to 50, and show its complex points in 3D.
// What it understands is scripted; what it shows is not: for each request it writes Sage code, runs it on Sagebrush's
// own engine in this browser, and puts the result in the space as an object carrying that code (open it, edit it, run
// it again).  Its replies quote what the code computed, never a number written here.
import type { Position, SpaceTools } from "./space-tools.ts";
import type { AgentSession } from "./session.ts";

const PRIMES = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47];
// Recognize label-like tokens before checking their syntax. A dotted label
// must never fall back to the current curve. 3D and 4-space describe the view.
// A label may be typed with spaces: "11 a 1", "11 a1" and "11a 1" are 11a1. What follows the number decides. A mark, the
// end or a word of FOLLOW leaves it the curve's; a counted thing, after words of KIND only, makes it a count ("11a 5
// rational points" is about 11a). Anything else is returned as typed, and so is "11 a" alone: send refuses them by name.
// A guess would be silently wrong, so these lists are closed: a word in none of them is refused, never read either way.
// Conductors start at 11, so "5 a" is no label; nor is a number after a word of BOUND ("up to 50 a"), or before the
// article of PHRASE ("11 a second time"); and "20 x 20" is a size, though 1600 x 1 is a curve.
const words = (s: string) => new Set(s.split(" "));
const LABEL = /\b(?!3d\b|4-?space\b|\d+(?:st|nd|rd|th)\b)\d+[._-]?[a-z][a-z\d]*(?:[._-][a-z\d]+)*\b/i;
const FOLLOW = words("a adding again also an and as at because but displaying drawing excluding for from having here highlighting if in " +
  "including instead is it its marking modulo mod not now omitting on once only or over please plotting plus rather reduced showing since so " +
  "that thanks the then this to together too twice using via when where which while with without");
const KIND = words("additional affine algebraic big bigger black blue bright colored coloured complex different distinct equal extra finite " +
  "generating green independent infinite integer integral large larger more new nontrivial obvious of other random rational real red separate " +
  "small smaller torsion very white yellow");
const COUNTED = /^(?:x|d|by|dim(?:ension(?:al|s)?)?|percent|(?:axe|color|colour|copie|curve|degree|digit|dot|generator|line|panel|picture|pixel|plot|point|prime|second|sheet|step|surface|tick|time)s?)$/;
const BOUND = String.raw`\b(?:mod|modulo|primes?|below|under|up\s+to|at\s+(?:least|most)|(?:less|more|greater|larger|smaller)\s+than)\s+`;
const PHRASE = /^\s+(?:\d+(?:st|nd|rd|th)|second|third|fourth|fifth|bit|little|few|couple|lot|while|moment)\b/i;
const NUMBER = /^\s+(\d+)(?![\w/^*%-]|\.\d)/;
const SPACED = new RegExp(String.raw`(?<![\w.^-]|${BOUND})(?![2-4]\s+d\b)(\d+)\s+(?:([a-z]{1,2})(\d+)\b|([a-z])\b)`, "gi");
function follows(rest: string): "label" | "count" | "unclear" {
  // ("2 or 3 points", "2 to 5 points": a count if the last number is one, else unclear)
  const range = /^\s+(?:and|or|to)\s+\d+(?![\w.])/i.exec(rest);
  if (range) return follows(rest.slice(range[0].length)) === "count" ? "count" : "unclear";
  if (!/^\s+\w/.test(rest)) return "label";
  for (let first = true; ; first = false) {
    const word = /^\s+([a-z]+)\b(?!-)/i.exec(rest), w = word?.[1].toLowerCase();
    if (!w) return "unclear";
    if (COUNTED.test(w)) return "count";
    if (!KIND.has(w)) return first && FOLLOW.has(w) ? "label" : "unclear";
    rest = rest.slice(word![0].length);
  }
}
// (name, the label as far as typed, with a number after a space joined, or left out as a count, or kept with its space)
function numbered(name: string, joined: string, rest: string): string {
  const n = NUMBER.exec(rest), how = n && follows(rest.slice(n[0].length));
  return how === "label" ? joined + n![1] : how === "unclear" ? `${name} ${n![1]}` : name;
}
function label(text: string): string | undefined {
  const whole = LABEL.exec(text);
  for (const m of text.matchAll(SPACED)) {
    if (whole && whole.index < m.index) break;
    const rest = text.slice(m.index + m[0].length), N = Number(m[1]);
    if (/^x$/i.test(m[2] ?? m[4])) {
      // (a class x needs a conductor with 24 classes, and no class has 10 curves)
      const k = m[3] ?? NUMBER.exec(rest)?.[1];
      if (N < 1000 || (k !== undefined && Number(k) > 9)) continue;
    }
    if (m[3]) return m[1] + m[2] + m[3];
    if (NUMBER.test(rest)) return numbered(m[0], m[1] + m[4], rest);
    if (N > 10 && !(m[4] === "a" && PHRASE.test(rest))) return m[0];
  }
  if (!whole) return undefined;
  return /^\d+[a-z]+$/i.test(whole[0]) ? numbered(whole[0], whole[0], text.slice(whole.index + whole[0].length)) : whole[0];
}
const lastJson = (out: string) => { for (const l of String(out).trim().split("\n").reverse()) { try { if (l.startsWith("{")) return JSON.parse(l); } catch {} } return null; };
// (the Weierstrass equation from its a-invariants, as TeX)
function equation(a: string[]) {
  const [a1, a2, a3, a4, a6] = a.map(Number);
  const term = (c, t, first = false) => (c === 0 ? "" : `${c < 0 ? " - " : first ? "" : " + "}${Math.abs(c) === 1 && t ? "" : Math.abs(c)}${t}`);
  const lhs = "y^2" + term(a1, "xy") + term(a3, "y");
  const rhs = "x^3" + term(a2, "x^2") + term(a4, "x") + term(a6, "");
  return `${lhs} = ${rhs}`;
}

export function startDemoAgent(forRequest: () => SpaceTools): AgentSession {
  let tools: SpaceTools;
  const messages: { from: "agent" | "you"; text: string }[] = [];
  const listeners = new Set<() => void>();
  let curve = "389a", info: { N: number; a: string[] } | null = null, busy = false, stopped = false;
  let done = new Set<string>(), ids = new Map<string, string>();
  const changed = () => { for (const f of listeners) f(); };
  const say = (text: string) => { messages.push({ from: "agent", text }); changed(); };

  const SUGGEST = [
    ["plot", "Please draw a plot of the elliptic curve 389a"],
    ["points", "Please draw some rational points on that curve"],
    ["modp", "Plot it reduced modulo every prime up to 50"],
    ["complex", "Show its complex points in 3D"],
  ];

  // Run first so the checked edit includes the code and the picture in a single undo.
  async function draw(key: string, position: Position, title: (j) => string, code: string, size?: Position) {
    if (stopped) throw Error("Session closed");
    const r = await tools.run(code);
    if (stopped) throw Error("Session closed");
    if (r.error) throw Error(r.out.trim().split("\n").pop() || "The run failed");
    const j = lastJson(r.out);
    if (!r.displays.length || (!j && key !== "complex")) throw Error("The code gave no result");
    let id = ids.get(key);
    if (id) {
      try { tools.updateObject(id, { code }); }
      catch (e) {
        if (!(e instanceof RangeError)) throw e;
        id = undefined; // removed or undone since the previous request
      }
    }
    if (!id) {
      id = tools.addObject({ kind: "plot", title: title(j), code, position, size });
      ids.set(key, id);
    }
    return j;
  }

  const plotTitle = () => `The elliptic curve ${curve}`;
  async function plot() {
    const j = await draw("plot", [0, 0, 0], plotTitle, `E = EllipticCurve('${curve}')
E.plot(color='darkgreen', thickness=2).show(axes_labels=['$x$', '$y$'])
import json
print(json.dumps({"a": [str(c) for c in E.a_invariants()], "N": int(E.conductor()), "rank": int(E.rank())}))`);
    info = j;
    tools.focus(ids.get("plot")!);
    return `Here is ${curve}: $${equation(j.a)}$. Its conductor is ${j.N} and its rank is ${j.rank}.`;
  }
  async function points() {
    const j = await draw("plot", [0, 0, 0], plotTitle, `E = EllipticCurve('${curve}')
gens = E.gens()
G = E.plot(color='darkgreen', thickness=2)
# Allow half a plot width beyond the usual range, and always include the generators.
right = max([G.xmax() + (G.xmax() - G.xmin())/2] + [float(g[0]) for g in gens])
pts = set((R[0], R[1]) for R in E.torsion_points() if R != E(0))
r = len(gens)
rng = range(-2, 3) if r >= 2 else range(-4, 5)
import itertools
for cs in itertools.product(rng, repeat=r):
    R = sum((c*g for c, g in zip(cs, gens)), E(0))
    if R != E(0) and float(R[0]) <= right:
        pts.add((R[0], R[1]))
if pts:
    end = max(float(x) for x, y in pts)
    if end >= G.xmax():
        G = E.plot(xmax=end + (end - G.xmin())/5, color='darkgreen', thickness=2)
    G += points([(float(x), float(y)) for x, y in pts], color='red', size=45, zorder=5)
for x, y in pts:
    if x.denominator() == 1:
        G += text(f"({x}, {y})", (float(x) + 0.12, float(y) + 0.45), fontsize=8, color='black', horizontal_alignment='left')
G.show(axes_labels=['$x$', '$y$'])
import json
print(json.dumps({"a": [str(c) for c in E.a_invariants()], "N": int(E.conductor()), "n": len(pts), "gens": [[str(g[0]), str(g[1])] for g in gens], "torsion": int(E.torsion_order())}))`);
    tools.focus(ids.get("plot")!);
    info = j;
    const gens = j.gens.map((g) => `(${g[0]}, ${g[1]})`).join(" and ");
    return j.gens.length
      ? `I drew ${j.n} rational points: small combinations of the generators ${gens}${j.torsion > 1 ? `, and the torsion points` : ""} (the integral ones are labelled).`
      : `${curve} has rank 0: its only affine rational points are its ${j.torsion - 1} nonzero torsion point${j.torsion === 2 ? "" : "s"}, drawn in red.`;
  }
  async function modp() {
    if (info) {
      try { tools.focus(ids.get("plot")!, 40); }
      catch (e) { if (!(e instanceof RangeError)) throw e; info = null; }
    }
    if (!info) await plot();
    const primes = PRIMES.filter((p) => info!.N % p !== 0);
    const found = [];
    // (an arc of small plots behind the curve, one per prime, each made where it stands: every other one in a second
    //  row, further back and a little higher, where the ground rises to it)
    for (const [k, p] of primes.entries()) {
      if (stopped) return null;
      const ang = -1.15 + (2.3 * k) / Math.max(1, primes.length - 1), tier = k % 2, R = 17 + tier * 8;
      const pos: Position = [Math.sin(ang) * R, tier * 3, -Math.cos(ang) * R * 0.75 - 4];
      const j = await draw("mod" + p, pos, (v) => `${curve} mod ${p}: ${v.count} points, a_p = ${v.ap}`, `E = EllipticCurve('${curve}'); p = ${p}
Ep = E.change_ring(GF(p))
S = [(int(R[0]), int(R[1])) for R in Ep.points() if R[2] == 1]
points(S, color='purple', size=max(8, 400 // p), xmin=0, xmax=p - 1, ymin=0, ymax=p - 1, aspect_ratio=1).show(axes_labels=['$x$', '$y$'])
import json
print(json.dumps({"p": p, "count": int(Ep.cardinality()), "ap": int(E.ap(p))}))`, [4.2, 4.6, 0.15]);
      found.push(j);
    }
    tools.focus(ids.get("plot")!, 40);
    const ok = found.every((j) => j.ap * j.ap <= 4 * j.p);
    return `Here is ${curve} over $\\mathbb{F}_p$ for the ${found.length} primes $p < 50$ where it has good reduction: each plot is the affine points, and its title gives $\\#E(\\mathbb{F}_p)$ and $a_p = p + 1 - \\#E(\\mathbb{F}_p)$. ${ok ? "All of them satisfy Hasse's bound $|a_p| \\le 2\\sqrt{p}$." : ""}`;
  }
  async function complex() {
    if (!info) await plot();
    await draw("complex", [15, 0, 4], () => `The complex points of ${curve}`, `E = EllipticCurve('${curve}')
a1, a2, a3, a4, a6 = [CDF(c) for c in E.a_invariants()]
# a point (x, y) of E in C^2: for each complex x, the two roots y of y^2 + (a1 x + a3) y = x^3 + a2 x^2 + a4 x + a6.
# Shown in 3D as (Re x, Im x, Re y): one sheet for each root, glued where the discriminant of the quadratic vanishes.
def re_y(s):
    def f(u, v):
        x = CDF(u, v); b = a1*x + a3
        return ((-b + s*sqrt(b^2 + 4*(x^3 + a2*x^2 + a4*x + a6)))/2).real()
    return f
S = sum(parametric_plot3d((lambda u, v: u, lambda u, v: v, re_y(s)), (-2.5, 2.5), (-2.5, 2.5), plot_points=[48, 48], color=c)
        for s, c in [(1, 'steelblue'), (-1, 'orange')])
S.show()`);
    tools.focus(ids.get("complex")!);
    const [a1, a2, a3, a4, a6] = info!.a.map(Number);
    return `Each point of $E(\\mathbb{C})$ is a pair $(x, y) \\in \\mathbb{C}^2$, a surface in 4-space; here it is projected to $(\\mathrm{Re}\\,x, \\mathrm{Im}\\,x, \\mathrm{Re}\\,y)$. The two sheets are the two square roots for $y$ (blue and orange), and they meet over the roots of $${quadDisc(a1, a2, a3, a4, a6)} = 0$, the branch points.`;
  }
  function quadDisc(a1, a2, a3, a4, a6) {
    // (b^2 + 4 f, with b = a1 x + a3 and f = x^3 + a2 x^2 + a4 x + a6, as a polynomial in x)
    const c = [a3 * a3 + 4 * a6, 2 * a1 * a3 + 4 * a4, a1 * a1 + 4 * a2, 4];
    const t = (k, d) => (k === 0 ? "" : `${k < 0 ? " - " : " + "}${Math.abs(k) === 1 && d ? "" : Math.abs(k)}${d === 0 ? "" : d === 1 ? "x" : `x^${d}`}`);
    return (t(c[3], 3) + t(c[2], 2) + t(c[1], 1) + t(c[0], 0)).replace(/^ \+ /, "").replace(/^ - /, "-");
  }

  const INTENTS: [RegExp, string, () => Promise<string | null>][] = [
    [/\b(mod|modulo|reduc|reduced|finite field|f_p|primes?)\b/i, "modp", modp],
    [/\brational\s+points?\b/i, "points", points],
    [/\b(complex|surface|4-?space|riemann|3d)\b/i, "complex", complex],
    [/\bpoints\b/i, "points", points],
    [/\b(plot|draw|show|curve|elliptic)\b/i, "plot", plot],
  ];
  async function send(text: string) {
    text = String(text ?? "").trim();
    if (!text || stopped) return;
    messages.push({ from: "you", text });
    changed();
    if (busy) { say("One moment: I'm still working on the last one."); return; }
    const lab = label(text);
    if (lab && !/^\d+[a-z]+\d*$/.test(lab)) {
      say(`I can't resolve ${lab}. Please use a Cremona label such as 11a1 or 37a.`);
      return;
    }
    const hit = INTENTS.find(([re]) => re.test(text));
    if (!hit) {
      say(`In this demo I know how to plot an elliptic curve (any of conductor under 1000, by its label, such as 389a, 11a or 37a), draw its rational points, plot it modulo the primes up to 50, and show its complex points in 3D. Try: "${SUGGEST.find(([k]) => !done.has(k))?.[1] ?? SUGGEST[0][1]}".`);
      return;
    }
    const previous = { curve, info, done, ids };
    if (lab && lab !== curve) {
      curve = lab; info = null; done = new Set(); ids = new Map();
      // (another curve: its plot is made again; the other objects are left as they were)
    }
    tools = forRequest();
    busy = true;
    changed();
    try {
      const reply = await hit[2]();
      if (reply) { done.add(hit[1]); say(reply); }
    } catch (e) {
      if (stopped) return;
      // A failed lookup must not change what "that curve" refers to.
      if (lab && !ids.size && lab !== previous.curve) ({ curve, info, done, ids } = previous);
      const message = String(e?.message ?? e);
      if (lab && message.includes("Cremona label")) say(`I can't resolve the Cremona label ${lab} in this demo.`);
      else say(`That didn't work: ${message.slice(0, 300)}`);
    } finally {
      busy = false;
      changed();
    }
  }
  say(`Hi! I'm a demo agent. I can work on an elliptic curve with Sagebrush's engine, right here. Try "${SUGGEST[0][1]}".`);
  return {
    send,
    stop() { stopped = true; listeners.clear(); },
    get messages() { return messages; },
    get state() { return stopped ? "offline" : busy ? "busy" : "ready"; },
    get suggestions() { return SUGGEST.filter(([k]) => !done.has(k)).map(([, s]) => s); },
    onChange(f) { listeners.add(f); return () => listeners.delete(f); },
  };
}
