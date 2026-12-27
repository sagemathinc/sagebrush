// What the suites of a host's histories share (test-history.mjs, test-history-moves.mjs): a browser paired with a host, over
// the real transport and the page's own side (web/workspace/tt-host.ts), and versions as the editors make them.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { startHost } from "../src/main.ts";
import { newId, readLogs } from "../../web/workspace/tt-logs.ts";
import { hostTimeTravel } from "../../web/workspace/tt-host.ts";
import { newDevice, pairedClient } from "./client.mjs";

const STUBS = new URL("./stubs/", import.meta.url).pathname;
/** What a host says in its log. */
export const said = [];
/** The host browsers are paired with, unless they say another. */
export const host = { now: null };
export const start = (home, name = "Test Box", dir = join(home, ".sagebrush-host")) => startHost({ dir, name, work: join(home, "work"), home, port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: (l) => said.push(l) });
const at = (H) => ({ url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw });

/** A browser: its connection as the page has it, and its place for this host's histories. */
export async function browser(name, on = () => host.now) {
  const device = newDevice(), notify = new Set(), state = new Set(), calls = [];
  let client = null, n = 0, timer = null, code = on().pairingLink().code;
  const B = {
    calls, change: null, get client() { return client; },
    async connect() {
      const r = await pairedClient({ ...at(on()), device }, { kind: "browser", name, ...(code ? { code } : {}) });
      if (!r.reply?.result) throw new Error(JSON.stringify(r));
      code = undefined; client = r.client; n++;
      let fed = 0;
      clearInterval(timer);
      timer = setInterval(() => { for (; fed < client.notes.length; fed++) for (const f of notify) f(client.notes[fed].method, client.notes[fed].params); }, 10);
      for (const f of state) f();
    },
    off() { clearInterval(timer); client?.close(); client = null; for (const f of state) f(); },
    conn: {
      call: async (m, p, ms) => { calls.push(m); return B.change?.(m, p) ?? client.call(m, p, ms); },
      online: () => !!client, ensure: async () => !!client, gen: () => n,
      onNotify: (f) => (notify.add(f), () => notify.delete(f)), onState: (f) => (state.add(f), () => state.delete(f)),
    },
  };
  await B.connect();
  B.tt = hostTimeTravel(B.conn, { host: "h1", account: "acc" });
  return B;
}
export const md = (path) => ({ path, kind: "text" });
let clock = Date.now();
export const line = (text = "x", extra = {}) => { const time = `${(clock++).toString(36).padStart(11, "0")}_${newId().slice(0, 8)}`; return { id: `e ${time}`, at: { time, parents: [], patch: [text], ...extra } }; };
export const linesOf = async (files) => (files ? await readLogs(files) : null);
export const idsOf = async (files) => [...((await linesOf(files))?.lines.keys() ?? [])].filter((id) => id.startsWith("e ")).sort();
export const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
export const all = (d) => (existsSync(d) ? readdirSync(d, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name)) : []);
export const why = (p) => p.then((v) => ({ got: v }), (e) => e);
