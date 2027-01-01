// A host for the page suites that run in Node (web/cloud/hostdrive/test-hostdrive-keys.mjs): the assembled host on this
// computer's loopback, with a home folder of its own, its saves soon after a change. Its options come as one line of JSON on
// standard input: {root, name, origins, port?, files: {path: base64}} (`port`: the one it had, where it is started again); it answers {id, home, port, query}, the way to pair with it. After
// that each line is a call: {fn: "write", path, bytes} (a file of the home folder), {fn: "status"}, {fn: "name", name}
// (started again under another name). It ends with its input. Not a suite.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { startHost } from "../src/main.ts";

const STUBS = new URL("./stubs/", import.meta.url).pathname;
const lines = [];
let wake = null, buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => { buf += d; for (let i; (i = buf.indexOf("\n")) >= 0; ) { lines.push(buf.slice(0, i)); buf = buf.slice(i + 1); } wake?.(); });
process.stdin.on("end", () => process.exit(0));
const line = async () => { while (!lines.length) await new Promise((r) => { wake = r; }); return JSON.parse(lines.shift()); };
const say = (x) => process.stdout.write(JSON.stringify(x) + "\n");

const o = await line(), home = join(o.root, "home"), put = (path, bytes) => { mkdirSync(dirname(join(home, path)), { recursive: true }); writeFileSync(join(home, path), Buffer.from(bytes, "base64")); };
for (const [p, b] of Object.entries(o.files)) put(p, b);
process.env.STUB_LOG = join(o.root, "stub.log");
const start = (name, port) => startHost({ dir: join(home, ".sagebrush-host"), name, home, work: join(o.root, "work"), origins: o.origins, site: o.origins[0], port, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {}, drive: { times: { quiet: 200, gap: 200, start: 200, retry: 500 } } });
let H = start(o.name, o.port ?? 0);
const port = H.transport.loopbackPort;
say({ id: H.transport.keys.id, home, port, query: H.transport.pairing().query });
for (;;) {
  const c = await line();
  if (c.fn === "write") { put(c.path, c.bytes); say({}); }
  else if (c.fn === "status") say(H.drive.status());
  else if (c.fn === "name") { await H.stop(); H = start(c.name, port); say({}); }
}
