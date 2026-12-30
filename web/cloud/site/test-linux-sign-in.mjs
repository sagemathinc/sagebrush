// ci: web-sync.11 order=51 runner=bun
// The Agents page puts what a person trusts with a sign-in above Linux's terminal as the frame's short status announces
// one (web/agents/page/linux-frame.ts), and takes it away as that same program's status changes: the words of the real
// frame (../linux/src/frame-client.js) are the ones the page goes by.
//   bun web/cloud/site/test-linux-sign-in.mjs
import { readFileSync } from "node:fs";

let failures = 0;
const ok = (c, msg) => { console.log((c ? "ok   " : "FAIL ") + msg); if (!c) failures++; };
const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const frame = src("../linux/src/frame-client.js"), page = src("../../agents/page/linux-frame.ts");

const products = [...frame.matchAll(/^    product: "([^"]+)"/gm)].map((m) => m[1]);
ok(products.join() === "Claude Code,Codex", "the frame's two programs: " + products.join(", "));
// (the page's own function, as it is written there)
const body = /const signInAfter = \(whose: string, short: string\): string =>\n([^;]+);\n/.exec(page)?.[1];
const after = body ? new Function("whose", "short", `return ${body}`) : () => null;
// (every short status of the frame's sign-in, by its template there)
const says = (t) => { ok(frame.includes("`" + t + "`"), "the frame says: " + t); return (product) => t.replace("${agent.product}", product).replace("${ver}", "1.2.3"); };
const asks = says("${agent.product}: sign in"), stopped = says("${agent.product}: not signed in"), done = says("${agent.product} ${ver} · signed in"), installs = says("installing ${agent.product}");
ok(frame.includes('"turned off"') && frame.includes('"couldn\'t start"'), "...and: turned off, couldn't start");
for (const p of products) {
  const other = products.find((x) => x !== p);
  ok(after("", asks(p)) === p && after(other, asks(p)) === p, `${p} asks for its sign-in: the page knows whose it is`);
  ok([stopped(p), done(p), "turned off"].every((s) => after(p, s) === ""), "  ...and that it's over: signed in, asked for no more, or turned off");
  ok([installs(other), done(other), stopped(other), "couldn't start", "Linux running"].every((s) => after(p, s) === p && after("", s) === ""), `  ...and what's said of ${other} ends nothing and begins nothing`);
}
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
