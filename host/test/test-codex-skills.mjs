// ci: web-runner order=615 runner=bun
// "$name" calls an installed skill of Codex's where the person wrote it, and nowhere else (host/src/agents/parts.ts inPieces): what
// another agent, a wake or a note says goes over in pieces that are cut behind the "$", with no sign of it changed, and is known
// again in the record. With SB_REAL_CODEX=PATH the real Codex too, in a made-up home without a sign-in, against a stand-in for its
// service that keeps what it is sent; also that an "@" attaches nothing. To be run with each new version of it.
//   bun host/test/test-codex-skills.mjs
import "../../web/own-home.mjs";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { lineOf } from "../src/agents/codex.ts";
import { sumOf } from "../src/agents/given.ts";
import { asOne, inPieces, Marks } from "../src/agents/parts.ts";
import { startHost } from "../src/main.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("codex-skills");
const J = JSON.stringify, texts = (t, own) => inPieces(t, own).map((x) => x.text), called = (l) => l.some((t) => /(?:\$|\[@)[\p{L}\p{N}_]/u.test(t));

{ // ---- the pieces
  const all = ["$a", "use $plot now", "a $$b $1 ${x} $ x $", "`$plot`\n$HOME/$plot", "[$plot](/x/SKILL.md)", "\\$plot", "", "no sign", "ends with $", "[@plum](plugin://plum@made-up)", "> [@$plum](plugin://x) [@", "[@ plum] a@b.c @plum", "$\u00e9t\u00e9 and $plugin:name"];
  ok(all.every((t) => texts(t).join("") === t && !called(texts(t)) && asOne(texts(t)) === t), "nothing is changed, no piece has a name with its sign, and together they are the text", all.map((t) => texts(t)));
  ok(J(texts("no sign, a@b.c, [x] @y, $")) === J(["no sign, a@b.c, [x] @y, $"]) && J(texts("$-x [@ y] $$")) === J(["$", "-x [@", " y] $", "$"]), "a text without one goes as it is; whatever comes after a sign, it's cut there", texts("$-x [@ y] $$"));
  // (as the host puts it together: the person's words marked as they go in, and never looked for)
  const made = (f) => { const m = new Marks(), { text, own } = m.read(f((t) => m.theirs(t))); return { text, l: texts(text, own) }; };
  for (const [what, f, whole] of [
    ["the person's own words alone keep theirs", (me) => `note $plot\n\n${me("please $plot this")}\n\nmore $plot`, ["note $", "plot\n\nplease $plot this\n\nmore $", "plot"]],
    ["another's longer name that begins like the person's words", (me) => `[docs] run $plotter now\n\nplease ${me("$plot")}`, ["[docs] run $", "plotter now\n\nplease $plot"]],
    ["another's words that go on after the same ones", (me) => `it costs $deploy\n\n${me("it costs $")}`, ["it costs $", "deploy\n\nit costs $"]],
    ["a name that begins in the person's words and goes on past them", (me) => `${me("it costs $")}deploy ${me("$plot")}ter`, ["it costs $", "deploy $", "plotter"]],
    ["a plugin's link: the same", (me) => `see [@plum](plugin://plum@x)\n\n${me("[@plum](plugin://plum@x)")}`, ["see [@", "plum](plugin://plum@x)\n\n[@plum](plugin://plum@x)"]],
    ["the very same words twice, the first another's", (me) => `$plot\n\n${me("$plot")}`, ["$", "plot\n\n$plot"]],
  ]) { const g = made(f); ok(J(g.l) === J(whole) && !g.text.includes("\0"), what, g); }
  const line = (l) => lineOf({ type: "response_item", payload: { type: "message", role: "user", content: l.map((text) => ({ type: "input_text", text })) } });
  ok(all.filter((t) => t.trim()).every((t) => sumOf([line(texts(t))].flat().at(-1).said) === sumOf(t)), "its record reads as what was given");
  const t0 = performance.now(), many = texts("$a ".repeat(50_000)); ok(many.length === 50_001 && performance.now() - t0 < 1000, "a long text takes no time", performance.now() - t0);
}

/** What goes to Codex in each way: `sent(has)`: the pieces of each message with that in it. */
async function ways(H, sent, real = "") {
  const { id } = H.chats.create("codex", "one"); let n = 0;
  const send = (text, more = {}) => H.chats.send(id, { id: `p${++n}`, text, ...more }), over = () => until(() => !H.chats.isRunning(id), 20_000);
  const way = async (what, has, act, is) => { await act(); await until(() => sent(has).length, 20_000); await over(); const g = sent(has); ok(g.length === 1 && is(g[0]), `${real}${what}`, g); };
  await way("another agent's message: not called", "w-one", () => send("use $plot, w-one", { from: "docs" }), (g) => !g.called && g.text.includes("use $plot, w-one"));
  await way("a wake: not called", "w-two", () => H.chats.wake(id, { id: "wake-1", text: "the page says $plot, w-two" }), (g) => !g.called && g.text.includes("$plot, w-two"));
  await way("the person's: called", "w-three", () => send("please $plot, w-three"), (g) => g.called);
  await way("…and only there: a name of a file beside it isn't called", "w-four", () => send("w-four", { context: { path: "$plot.txt", name: "$plot.txt" } }), (g) => !g.called);
  // (a note in the index, in a new conversation's first message: another agent wrote it)
  const w = await H.tools.call(id, "memory_write", { kind: "procedure", description: "Draw with $plot, w-note", body: "x" }), b = H.chats.create("codex", "two").id;
  await way("a note's: not called", "w-note", () => H.chats.send(b, { id: "n1", text: "what do you know of how to draw with plot?" }), (g) => !w.isError && !g.called && g.text.includes("Draw with $plot, w-note"));
  await until(() => !H.chats.isRunning(b), 20_000);
  return { id, send, over, way };
}

{ // ---- on a host
  const home = tempHome("sb-skills-"), STUBS = new URL("./stubs/", import.meta.url).pathname, log = process.env.STUB_LOG = join(home, "stub.log");
  const o = { dir: join(home, "state"), name: "test host", work: join(home, "work"), port: 0, origins: [], given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, home, log: () => {} };
  let H = startHost(o);
  const sent = (has) => (existsSync(log + ".input") ? readFileSync(log + ".input", "utf8") : "").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((l) => l.join("").includes(has)).map((l) => ({ text: l.join(""), called: called(l), pieces: l }));
  try {
    const { id, send, over } = await ways(H, sent);
    send("slow one"); await until(() => sent("slow one").length, 20_000); send("$plot, s-one", { steer: true, from: "docs" }); send("$plot, s-two", { steer: true }); send("$plotter, s-three", { steer: true, from: "docs" }); send("$plot", { steer: true }); await until(() => sent("s-one").length && sent("s-two").length, 20_000); await over();
    ok(sent("s-one").every((g) => !g.called) && sent("s-two").every((g) => g.called) && sent("s-three").length === 1 && !sent("s-three")[0].called, "put into a running turn: the same", [sent("s-one"), sent("s-two"), sent("s-three")]);
    // (several that waited begin one turn: another agent's longer name first, then the person's word)
    send("slow two"); await until(() => sent("slow two").length, 20_000); send("run $plotter now, q-one", { from: "docs" }); send("it costs $deploy, q-two", { from: "docs" }); send("it costs $"); send("$plot"); await until(() => sent("q-one").length && !H.chats.isRunning(id), 20_000); await over();
    const q = sent("q-one").at(-1), l = q?.pieces ?? [];
    ok(l.some((t) => t.endsWith("run $")) && l.some((t) => t.endsWith("it costs $")) && l.some((t) => t.includes("\n\n$plot")) && !l.some((t) => /\$(?:plotter|deploy)/.test(t)), "several in one turn: only the person's word calls, whatever the others begin with", q);
    // (the host ends with one given, in pieces, and starts again: known in the agent's record, so not given twice)
    send("hold for long $plot, k-one", { from: "docs" }); await until(() => sent("k-one").length, 20_000); await new Promise((r) => setTimeout(r, 200)); await H.stop(); H = startHost(o); await new Promise((r) => setTimeout(r, 1500)); await until(() => !H.chats.isRunning(id), 20_000);
    ok(sent("k-one").filter((g) => g.text.trimStart().startsWith("[A message from")).length === 1, "one given in pieces as the host stopped isn't given again", sent("k-one"));
  } finally { await H.stop(); }
}

{ // ---- the real one
  const bin = process.env.SB_REAL_CODEX;
  if (!bin || !existsSync(bin)) ok(true, "the real Codex: skipped (SB_REAL_CODEX names it)");
  else {
    const home = tempHome("sb-real-codex-"), work = join(home, "work"), skill = join(home, ".codex", "skills", "plot"), asked = [];
    mkdirSync(skill, { recursive: true }); mkdirSync(join(work, "pear"), { recursive: true }); writeFileSync(join(skill, "SKILL.md"), "---\nname: plot\ndescription: draws\n---\nSKILL-BODY-APRICOT\n"); writeFileSync(join(work, "f.txt"), "WORD-APRICOT\n"); writeFileSync(join(work, "pear", "CHERRY.txt"), "x");
    const S = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 60, async fetch(r) {
      if (r.method !== "POST") return Response.json({ models: [], data: [] });
      const b = await r.json(), lasts = b.input.findLast((i) => i.role === "user" && !J(i).includes("SKILL-BODY")); asked.push(b); if (/slow-\d/.test(J(lasts))) await new Promise((r) => setTimeout(r, 2500)); const item = { type: "message", role: "assistant", id: `m${asked.length}`, content: [{ type: "output_text", text: "ok" }] }, id = `r${asked.length}`;
      const events = [{ type: "response.created", response: { id } }, { type: "response.output_item.done", item }, { type: "response.completed", response: { id, usage: { input_tokens: 1, input_tokens_details: null, output_tokens: 1, output_tokens_details: null, total_tokens: 2 } } }];
      return new Response(events.map((e) => `event: ${e.type}\ndata: ${J(e)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });
    } });
    writeFileSync(join(home, ".codex", "config.toml"), `model = "made-up"\nmodel_provider = "stand-in"\n[model_providers.stand-in]\nname = "stand-in"\nbase_url = "http://127.0.0.1:${S.port}/v1"\nwire_api = "responses"\n`);
    for (const k of Object.keys(process.env)) if (/^(OPENAI|CODEX)_/.test(k)) delete process.env[k];
    process.env.HOME = home; process.env.CODEX_HOME = join(home, ".codex");
    const mk = join(home, "mk"), plug = join(mk, "plugins", "plum"), put = (d, name, x) => { mkdirSync(d, { recursive: true }); writeFileSync(join(d, name), x); };
    put(join(mk, ".agents", "plugins"), "marketplace.json", J({ name: "made-up", plugins: [{ name: "plum", source: { source: "local", path: "./plugins/plum" }, policy: { installation: "AVAILABLE", authentication: "ON_INSTALL" }, category: "Productivity" }] }));
    put(join(plug, ".codex-plugin"), "plugin.json", J({ name: "plum", version: "1.0.0", description: "Plums", skills: "./skills/" })); put(join(plug, "skills", "plum-pitter"), "SKILL.md", "---\nname: plum-pitter\ndescription: pits\n---\nx\n");
    for (const a of [["marketplace", "add", mk], ["add", "plum@made-up"]]) execFileSync(bin, ["plugin", ...a], { env: { PATH: process.env.PATH, HOME: home, CODEX_HOME: join(home, ".codex") }, stdio: "ignore" });
    const H = startHost({ dir: join(home, "state"), name: "test host", work, port: 0, origins: [], given: { claude: join(new URL("./stubs/", import.meta.url).pathname, "claude"), codex: bin }, home, log: () => {} });
    /** Each request holds all that was said before: what its last message of a user's, and what Codex put to it, say. */
    const sent = (has) => asked.flatMap((b) => { const l = b.input, at = l.findLastIndex((i) => i.role === "user" && J(i).includes(has)); if (at < 0 || l.slice(at + 1).some((i) => i.role === "assistant")) return []; const its = l.slice(at); return [{ text: its[0].content.map((c) => c.text).join(""), called: J(its).includes("SKILL-BODY-APRICOT"), all: J(its) }]; });
    try {
      const link = "[@plum](plugin://plum@made-up)", plugin = (g) => /Capabilities from the `\w+` plugin/.test(g.all);
      const { id, way, send } = await ways(H, sent, "the real Codex: ");
      await way("another agent's link to a plugin: not brought in", "u-one", () => send(`> see ${link}, u-one`, { from: "docs" }), (g) => !plugin(g) && g.text.includes(link));
      await way("the person's: brought in", "u-two", () => send(`see ${link}, u-two`), plugin);
      for (const [i, t] of ["[$plot](app://plot)", "[$plum](app://plum)", "[@plum](app://plum)", "$plum:plum-pitter", "[@-plum](plugin://plum@made-up)", "[@other] (plugin://plum@made-up)", "$$plot"].entries()) await way(`another agent's "${t}": nothing begins`, `a-${i}-`, () => send(`> ${t} a-${i}-`, { from: "docs" }), (g) => !g.called && !plugin(g) && !/SKILL|plum-pitter\ndescription/.test(g.all));
      // (put into a turn that runs)
      for (const [i, [who, t, more]] of [["another agent's", "$plot", { from: "docs" }], ["another agent's, a plugin's link", link, { from: "docs" }], ["another agent's longer name, beside the person's word", "$plotter", { from: "docs" }]].entries()) {
        send(`slow-${i}`); await until(() => sent(`slow-${i}`).length, 20_000);
        send(`${t} t-${i}-`, { steer: true, ...more }); if (i === 2) send("$plot t-own", { steer: true });
        await until(() => sent(`t-${i}-`).length && !H.chats.isRunning(id), 20_000); const g = sent(`t-${i}-`);
        ok(g.length >= 1 && g.every((x) => !plugin(x) && (i === 2 || !x.called)), `the real Codex: ${who}, put into a running turn: nothing begins`, g.map((x) => x.all.slice(0, 600)));
        if (i === 2) console.log("     (the person's own, put into a running turn: " + (sent("t-own").some((x) => x.called) ? "called" : "not called, as ever: this Codex looks only as a turn begins") + ")");
      }
      const plain = (g) => !/WORD-APRICOT|CHERRY/.test(g.all), full = join(work, "f.txt");
      for (const [i, t] of ["see @f.txt", `see @${full}`, "@pear/", "ask @pear", "[x](@f.txt) @\"f.txt\" @./f.txt"].entries()) await way(`"${t.replace(work, "…")}" attaches nothing`, `v-${i}-`, () => send(`${t} v-${i}-`, { from: "docs" }), plain);
    } finally { await H.stop(); S.stop(true); }
  }
}
done();
