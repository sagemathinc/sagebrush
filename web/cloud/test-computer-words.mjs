// ci: checks.3 order=136
// The words that people and their agents read. A machine that Sagebrush runs on is "a computer", or has its name, and
// the program on it is "Sagebrush" ("sagebrush-host" where it matters which program). "Host" stays in names in code, in
// the protocol, in stored data and in the program's name. This reads every string, template and page of the parts
// below, and names the file and line of a "host" that a person would read.
//   What may stay is KEPT: a piece of the text, by file. An entry that no text has any more is red too, so the list
//   can only get shorter by itself; add to it only what isn't read by a person, or is read back by a program.
//   "This computer" on the Agents page is the one the person sits at. A paired computer is called by its name. The
//   texts that say it are counted by file in HERE.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import ts from "typescript-api";

const PARTS = ["host/src", "host/install.sh", "web/agents", "web/workspace", "web/notebook", "web/cocalc", "web/index.html", "web/cloud/hostdrive", "web/cloud/hostrelay", "web/cloud/keys/page", "web/cloud/remote", "web/cloud/site/src"];
const NOT = /(^|\/)(test|bench|fake)-|\/(test|stubs|pilot|vendor)\/|-cases\.js$|\.gen\.(ts|js)$/;
/** "host" as a word of its own: not in a name (sb-host, host-key, hosts:), an address (host:/x, ?host=) or a tag's or
 *  a place's form (<host>, @host). */
const HOST = /(?<![\w<@:/.=#$?&-])hosts?(?![\w=/-]|[:.][\w/~<*$])/i;
/** a label of that one word */
const LABEL = /^Hosts?[:…]?$/;
const SQL = /^\s*(SELECT|INSERT|UPDATE|DELETE|WITH|AND|WHERE|FROM)\b/;

const KEPT = {
  // the first words of what Sagebrush writes into a conversation: the page and the program find its lines by them
  "host/src/agentfile/take.ts": ["[From this host, not the person's words: "],
  "host/src/chats/chats.ts": ["[after the host's update] Go on", "[From this host] Your message", "[From this host: the person cleared", "[From this host] Your person archived you", "[From this host (Sagebrush): your provider's", "[From this host (Sagebrush): "],
  "host/src/chats/endings.ts": ["[From this host, not the person's words: "],
  "host/src/chats/goes-on.ts": ["[From this host, not the person's words: ", "[From this host: the earlier request", "[From this host (Sagebrush): the person cleared", "[From this host (Sagebrush): your last turn"],
  "host/src/messages/ends.ts": ["[From this host (Sagebrush), about other agents' turns."],
  "host/src/tools/sensor-tools.ts": ["[From this host: another session of yours"],
  "host/src/watches/budget.ts": ["[From this host (Sagebrush): "],
  "host/src/watches/watches.ts": ["[From this host (Sagebrush): what your watches"],
  "web/workspace/hostlink/host-chats.ts": ["[after the host's update]"],
  // a connection's last word, and what else goes between the programs and the page
  "host/src/link/direct.ts": ["the host is stopping"],
  "host/src/peers/peers.ts": ["the host is stopping", "sagebrush two hosts, v1\0", "[hosts] this computer works", "[hosts] the key of", "[hosts] connected to", "[hosts] the connection to"],
  "host/src/term/terms.ts": ["the host is stopping"],
  "host/src/transport.ts": ["the host is stopping", "this host was stopped once: link/stop.ts\n"],
  "host/src/relay/wire.ts": ["another computer is running as this host"],
  "web/agents/page/host-term.ts": ["the host is stopping"],
  "host/src/relay/relay.ts": ["host not connected", "the host didn't answer", "too much before the host answered", "refused host "],
  "web/cloud/hostrelay/relay.ts": ["host not connected", "the host didn't answer", "too much before the host answered", "not admitted: not your host", "not admitted: the host's token was revoked"],
  // what a page from before this version knows a removed model by
  "host/src/agents/openmodel/driver.ts": ["This conversation's open model isn't on this host any more"],
  // the scope of a note or a thread: its value is "host"
  "host/src/board/store.ts": ["scope is host (every agent on this computer)"],
  "host/src/memory/read.ts": ["has the scope host or a group"],
  "host/src/memory/store.ts": ["scope is global, host or group:<tag>", "use scope host, or a group it's in", "use scope host, or a group you're in"],
  "host/src/tools/board-tools.ts": ["host (default: every agent on this computer)"],
  "host/src/tools/memory-tools.ts": ["host (default: this computer's agents)"],
  "host/src/verbs/board.ts": ["scope is host, global, or group:<tag>"],
  "web/agents/chat-clone.ts": [" · memory: host"],
  "web/agents/global/upload.ts": ["scope is global, host or group:<tag>"],
  // keys, fields, classes and stored names
  "host/src/board/person.ts": ["not {host, place, seq, posts, mac}"],
  "host/src/link/keys.ts": ["host keys", "sagebrush host derived key v1\0"],
  "host/src/release/service.ts": ["host config", "the site's address with nothing after the host", "a page's address with nothing after the host"],
  "host/src/link/loopback.ts": ["a loopback host name only"],
  "web/agents/fleet/page.ts": ["sagebrush-agent host pair --fleet", "host refused"],
  "web/agents/memory/view.ts": ["host new"],
  "web/agents/page/host-files.ts": ["host files:"],
  "web/workspace/api.ts": ["an author is given by the agent's host"],
  "web/workspace/author.ts": ["or {host, fingerprint}", "an author's host is a short name"],
  "web/workspace/e2e/host-secret.ts": ["not a host's password and id", "this copy is another host's"],
  "web/workspace/e2e/volume-wrap.ts": ["or a host copy's"],
  "web/workspace/hostlink/device-key.ts": ["host device key\n"],
  "web/cloud/hostdrive/server.ts": ["GET hosts", "POST hosts", "host: a host's id", "hosts' copies: the daily job", "host = substr("],
  // words that a search in Settings finds a setting by
  "web/agents/settings/list.ts": ["computer host machine ", "hosts share notes board", "computer host notes remember", "host machine pair connect"],
  // the program's own first line, and a relay's log and options (the one who runs a relay)
  "host/src/main.ts": ["Sagebrush agent host "],
  "host/src/relay/main.ts": ["the one hosts sign for", "to admit every host and client", "(open: every host admitted)"],
  // a file's name, a shell function and the start script's own comments
  "host/src/release/starter.ts": ["the host then counts it", "no child of the host's"],
  "host/install.sh": ["host\\.log", "host() { exec"],
  // the site that has a CoCalc page in it and keeps the notebook's records: no computer of the person's
  "web/cocalc/conat-wire.js": ["the host gave no reply prefix"],
  "web/cocalc/history-author.js": ["or {host, fingerprint}", "an author's host is a short name"],
  "web/cocalc/history-reader.js": ["host log does not match", "missing host record", "host record does not match", "unexpected host record", "host record has no file"],
  "web/cocalc/history-view.js": ["Could not read host records.", "after the host recorded it", "no host records"],
  "web/cocalc/session.js": ["a host outside the hub's domain"],
};
/** Texts of the Agents page that say "this computer": the one that the person sits at, how many by file. */
const HERE = {
  "web/agents/connect/index.html": 2, "web/agents/delegate-ui.ts": 5, "web/agents/notebook-chrome.ts": 1, "web/agents/om/open-model.ts": 1, "web/agents/om/picker.ts": 3, "web/agents/page/connection.ts": 1,
};
/** Files of the program whose texts a person reads in the browser, maybe on another computer: "this computer" would be
 *  the wrong one there, so its name stands in them, or none. (What an agent reads says "this computer": it runs there.) */
const NAMED = ["host/src/agents/claude.ts", "host/src/jobs/jobs.ts", "host/src/verbs/board.ts", "host/src/verbs/drive.ts", "host/src/watches/budget.ts", "host/src/board/person.ts"];
/** ...and calls that tell the person something, in files that tell an agent too. */
const TOLD = /^(limit|alert|alertOnce|notice)$/;

let fails = 0, n = 0;
const ok = (c, m) => { n++; if (!c) { fails++; console.log(`FAIL ${m}`); } };
/** Every text of a file, with its line. */
export function texts(file, s) {
  if (/\.(html|sh)$/.test(file)) {
    // (a page's words, titles and labels; its script's and style's lines are no texts, nor a comment)
    const bare = file.endsWith(".sh") ? s.replace(/(^|\s)#.*$/gm, "$1") : s.replace(/<!--[^]*?-->|<(script|style)\b[^]*?<\/\1>/g, (x) => x.replace(/[^\n]/g, " "));
    return bare.split("\n").flatMap((l, i) => (file.endsWith(".sh") ? [...l.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]) : [...l.matchAll(/(?:title|aria-label|placeholder|alt)="([^"]*)"|>([^<>]+)(?=<|$)/g)].map((m) => m[1] ?? m[2])).map((text) => ({ text, line: i + 1 })));
  }
  const out = [], sf = ts.createSourceFile(file, s, ts.ScriptTarget.Latest, true), K = ts.SyntaxKind;
  const walk = (x) => {
    if (ts.isStringLiteralLike(x) || x.kind === K.TemplateHead || x.kind === K.TemplateMiddle || x.kind === K.TemplateTail) out.push({ text: x.text, line: sf.getLineAndCharacterOfPosition(x.getStart()).line + 1 });
    ts.forEachChild(x, walk);
  };
  walk(sf);
  return out;
}
/** The texts of `file` that say "host" to a person, without what `kept` names. */
export const says = (file, s, kept = []) => texts(file, s).filter(({ text }) => LABEL.test(text.trim()) || /\s/.test(text.trim()) && !SQL.test(text) && HOST.test(kept.reduce((t, k) => t.replaceAll(k, " "), text)));
const shown = (t) => { const i = Math.max(0, t.search(HOST) - 50); return JSON.stringify(t.slice(i, i + 130)); };

// ---- the test finds what it's for
{
  const at = (file, s, kept) => says(file, s, kept).map((x) => x.line).join();
  ok(at("a.ts", 'const a = 1;\nconst b = "Forget this host";') === "2", "a text that says host is found, by its line");
  ok(at("a.ts", "const a = `${x}: the host on ${y} stopped`;") === "1" && at("a.ts", "f(`Hosts of ${n} people`)") === "1", "...in a template");
  ok(at("a.html", '<p>\n<button title="On every host">x</button> <b>your hosts</b></p>') === "2,2", "...in a page's words and titles");
  ok(at("a.sh", '# the host here\nsay "The host is stopped."') === "2", "...in a script's words, not its comments");
  ok(at("a.ts", 'field("Host", x);\nbutton("Hosts", y);\npick("host", z);') === "1,2", "...as a label of one word, which a name in code isn't");
  ok(at("a.ts", '// the host\nconst a = "sb-host big", b = "host", c = "wss://h/v1?host=x y", d = "<host>:~/x is a file", e = "sagebrush-host pair now", f = "SELECT host FROM t";') === "", "a name, an address and a query aren't texts");
  ok(at("a.ts", 'const a = "scope is host, or a host";', ["scope is host,"]) === "1", "what is kept is that piece alone");
}

/** The texts within calls that tell the person (TOLD). */
function toldIn(file, s) {
  const out = [], sf = ts.createSourceFile(file, s, ts.ScriptTarget.Latest, true);
  const walk = (x) => {
    if (ts.isCallExpression(x) && TOLD.test(x.expression.name?.text ?? x.expression.text ?? "")) out.push(...x.arguments.flatMap((a) => texts(file, `(${a.getText()})`).map((t) => ({ text: t.text, line: sf.getLineAndCharacterOfPosition(x.getStart()).line + 1 }))));
    ts.forEachChild(x, walk);
  };
  walk(sf);
  return out;
}
ok(toldIn("a.ts", 'c.limit({ text: `x ${y} on this computer` });\nno("on this computer");').filter((x) => /this computer/.test(x.text)).map((x) => x.line).join() === "1", "what a call tells the person is found, and what an agent is answered isn't");

const files = execFileSync("git", ["ls-files", "-z", "--", ...PARTS], { encoding: "utf8" }).split("\0").filter((f) => /\.(ts|js|html|sh)$/.test(f) && !NOT.test(f));
ok(files.length > 500, `the parts are read (${files.length} files)`);
const here = {};
for (const f of files) {
  const s = readFileSync(f, "utf8"), kept = KEPT[f] ?? [];
  if (/\bhost/i.test(s)) for (const x of says(f, s, kept)) ok(false, `${f}:${x.line} says "host" to a person: ${shown(x.text)}. A machine is "a computer" or has its name; the program is "Sagebrush".`);
  for (const k of kept) ok(texts(f, s).some((x) => x.text.includes(k)), `${f} no longer says ${JSON.stringify(k)}: take it out of KEPT`);
  if (f.startsWith("web/agents/") && /this computer/i.test(s)) { const c = texts(f, s).filter((x) => /\bthis computer\b/i.test(x.text)); if (c.length) here[f] = c; }
}
for (const f of files.filter((x) => x.startsWith("host/src/"))) {
  const s = readFileSync(f, "utf8"); if (!/this computer/i.test(s)) continue;
  for (const x of NAMED.includes(f) ? texts(f, s) : toldIn(f, s)) if (/\bthis computer\b/i.test(x.text)) ok(false, `${f}:${x.line} says "this computer" to a person, who may sit at another one: ${JSON.stringify(x.text.slice(0, 130))}. Give its name.`);
}
for (const f of NAMED) ok(files.includes(f), `${f} is in NAMED and isn't read`);
for (const f of Object.keys(KEPT)) ok(files.includes(f), `${f} is in KEPT and isn't read`);
for (const [f, c] of Object.entries(here)) ok(c.length <= (HERE[f] ?? 0), `${f}:${c.map((x) => x.line).join()} say "this computer" ${c.length} times, not ${HERE[f] ?? 0}: a paired computer is called by its name`);
for (const [f, c] of Object.entries(HERE)) ok((here[f]?.length ?? 0) >= c, `${f} says "this computer" ${here[f]?.length ?? 0} times now: put that number into HERE`);
console.log(`${n - fails}/${n} checks passed${fails ? " (FAILED)" : ""}: ${files.length} files`);
process.exit(fails ? 1 : 0);
