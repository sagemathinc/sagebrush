// ci: checks.1 order=70 runner=bun
// The relay token asked for by install --relay-token (host/src/release/token.ts): at a terminal nothing of it is shown, from a
// file or a pipe it's read as it is, and what isn't one is refused without a word of it.
//   bun host/test/test-relay-token.mjs
import { PassThrough } from "node:stream";
import { fileURLToPath } from "node:url";
import { askToken } from "../src/release/token.ts";
import { check } from "./kit.mjs";

const { ok, done } = check("relay-token"), T = "sbr_made-up.TOKEN+0123";
/** `parts` typed at a terminal, or (`file`) read from a file; what came, what was shown, and whether the terminal shows what's typed again */
async function given(parts, { file = false, hides = true } = {}) {
  const i = new PassThrough(), raw = [], shown = [];
  if (!file) { i.isTTY = true; if (hides) i.setRawMode = (on) => raw.push(on); }
  const r = askToken(i, (s) => shown.push(s)).then((token) => ({ token }), (e) => ({ no: e.message }));
  for (const p of parts) { i.write(p); await new Promise((ok) => setImmediate(ok)); }
  if (file) i.end();
  return { ...(await r), raw, shown: shown.join("") };
}
const typed = await given([T.slice(0, 5), T.slice(5), "\r"]);
ok(typed.token === T && typed.raw.join() === "true,false", "typed at a terminal: the token, and the terminal is as it was after it", typed);
ok(/Paste .*relay token/.test(typed.shown) && !typed.shown.includes(T.slice(0, 5)) && !/[*•]/.test(typed.shown), "…asked for in words; nothing of it is shown, not even how long it is", typed.shown);
ok((await given([`\x1b[200~${T}\x1b[201~`, "\n"])).token === T, "pasted, with the terminal's marks around it");
ok((await given(["x", "\x7f", T, "y\b", "\r"])).token === T && (await given(["wrong", "\x15", T + "\r"])).token === T, "a key taken back, and all of it");
const stop = await given([T, "\x03"]); ok(/^stopped\. Nothing was changed$/.test(stop.no) && stop.raw.at(-1) === false, "Ctrl-C: stopped, and the terminal is as it was", stop);
const none = await given(["\r"]); ok(/no relay token was given/.test(none.no) && none.raw.at(-1) === false, "only Enter: none", none);
const blind = await given([], { hides: false }); ok(/can't hide/.test(blind.no) && !blind.shown, "a terminal that can't hide it: not asked there", blind);
ok((await given([T + "\n"], { file: true })).token === T && (await given([T], { file: true })).shown === "", "from a file, with a line's end or without: read, and nothing asked");
for (const [what, s] of [["nothing", ""], ["two words", `${T} more`], ["two lines", `${T}\n${T}\n`], ["a control character", `${T}\x07`], ["a letter no token has", `${T}é`], ["far too much", T.repeat(200)]]) {
  const r = await given([s], { file: true }); ok(r.no?.endsWith("Nothing was changed") && !r.no.includes("made-up"), `a file with ${what}: refused, and none of it is said`, r);
}
// (a real terminal: util-linux's script gives one)
if (process.platform === "linux" && Bun.which("script")) {
  const file = fileURLToPath(new URL("../src/release/token.ts", import.meta.url)), code = `import(${JSON.stringify(file)}).then((m) => m.askToken()).then((t) => { console.log("LENGTH " + t.length); process.exit(0); })`;
  const p = Bun.spawn(["script", "-qec", `'${process.execPath}' -e '${code}'`, "/dev/null"], { stdin: "pipe", stdout: "pipe", stderr: "pipe" });
  let out = ""; const read = (async () => { const d = new TextDecoder(); for await (const c of p.stdout) { const had = /shown\)/.test(out); out += d.decode(c, { stream: true }); if (!had && /shown\)/.test(out)) { p.stdin.write(`${T}\r`); p.stdin.flush(); } } })();
  const late = setTimeout(() => p.kill(), 20_000); await read; await p.exited; clearTimeout(late);
  ok(out.includes(`LENGTH ${T.length}`) && !out.includes("made-up"), "at a real terminal: taken, and never on the screen", out);
}
done();
