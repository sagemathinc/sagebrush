// ci: web-sync.11 order=63 runner=bun
// What the Agents page says while Linux gets ready in a tab (web/agents/page/linux-progress.ts) is read from the frame's own
// words (status(…) in src/frame-client.js). Here each of them is taken from that file as it is, for each agent, and given to
// the page's reader: one that is changed, added or gone there, without the page knowing it, is red here.
//   bun web/cloud/linux/test-linux-words.mjs
import { readFileSync } from "node:fs";
import { progressWords } from "../../agents/page/linux-progress.ts";

const src = readFileSync(new URL("./src/frame-client.js", import.meta.url), "utf8");
/** The arguments of the call at i, as written. */
const args = (i) => { let deep = 0, q = "", at = i; const out = []; for (let k = i; ; k++) { const c = src[k]; if (q) { if (c === "\\") k++; else if (c === q) q = ""; else if (q === "`" && c === "$" && src[k + 1] === "{") { let d = 1; for (k += 2; d; k++) d += src[k] === "{" ? 1 : src[k] === "}" ? -1 : 0; k--; } } else if ("\"'`".includes(c)) q = c; else if (c === "/" && src[k - 1] === "(") { while (src[++k] !== "/") if (src[k] === "\\") k++; } else if ("([{".includes(c)) deep++; else if (deep && ")]}".includes(c)) deep--; else if (c === ")" || (c === "," && !deep)) { out.push(src.slice(at, k).trim()); at = k + 1; if (c === ")") return out; } } };
const calls = [...src.matchAll(/(?<![\w.]|function )status\(/g)].map((m) => args(m.index + m[0].length));
const said = {};
for (const id of ["claude", "codex"]) {
  const its = src.slice(src.indexOf(`\n  ${id}: {`, src.indexOf("const AGENTS = {"))), one = (k) => new RegExp(`\\b${k}: (?:"([^"\\n]*)"|\`([^\`\\n]*)\`)`).exec(its).slice(1).find((x) => x !== undefined).replace(/\$\{\w+\}/g, "9.9.9");
  const agent = { product: one("product"), installing: one("installing"), signIn: one("signIn"), firstAnswer: one("firstAnswer") };
  const label = [...its.matchAll(/progress\(null, null, `([^`]*)`\)/g)][0][1].replace(/\$\{\w+\}/, "9.9.9");
  const say = (a, more = {}) => { const v = { agent, id, ver: "9.9.9", T: { boot: 12, [id]: 30 }, unkept: false, carded: false, UNKEPT: "Not kept.", e: new Error("no"), why: "Off.", STUCK: "Close this tab.", REMOVED: "Removed.", frac: 0.4, what: "10 of 166 MB", label, ...more }, [text, frac, short] = a.slice(0, 3).map((x) => new Function(...Object.keys(v), `return (${x})`)(...Object.values(v))); return progressWords({ text, frac, short }, id)?.text ?? null; };
  said[id] = calls.map((a) => say(a)).concat(["installing", "10 of 166 MB: the connection is lost, trying again"].map((what) => say(calls.find((a) => a[1] === "frac"), { what })));
}
// (what's said of a download: page/linux-progress.ts takes it from after the agent's own line)
const downloads = /\(n\) => `\$\{\(n \/ 1e6\)\.toFixed\(0\)\} of \$\{\(p\.size \/ 1e6\)\.toFixed\(0\)\} MB`/.test(src) && /mb\(n\) : "installing"\)/.test(src) && /: the connection is lost, trying again`/.test(src);
const want = (n) => [null, null, null, "Getting Linux ready", "Getting Linux ready", "Starting Linux", "Linux is running", null, null, `Getting ${n} ready`, `Starting ${n}`, `Installing ${n}: 10 of 166 MB`, `Waiting for you to sign in to ${n}, in the terminal`, null, null, `Starting ${n}`, `Installing ${n}: checking and copying it`, `Installing ${n}: 10 of 166 MB: the connection is lost, trying again`];
const good = downloads && JSON.stringify(said) === JSON.stringify({ claude: want("Claude Code"), codex: want("Codex") });
console.log(good ? `linux-words: all ${calls.length} of the frame's status words, for both agents, are read by the page` : `FAIL linux-words: what the frame really says, from its own file, isn't what the page reads: ${JSON.stringify({ downloads, said }, null, 1)}`);
process.exit(good ? 0 : 1);
