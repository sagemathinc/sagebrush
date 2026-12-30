// The host, and its person's browser, of web/cloud/hostdrive/test-hostdrive-site.mjs: one JSON order on standard input,
// one line of JSON back. `save`: the host's own saving (host/src/drive) of `folder` with `grant`, once; `read`: a file of
// the copy, read as a browser does, through the site's routes with `cookie` and the host's `password`. Not a suite.
import { join } from "node:path";
import { Drive } from "../src/drive/drive.ts";
import { wasmCore } from "../../web/workspace/cloud-core-wasm.ts";
import { partsOf } from "../../web/workspace/cloud-core.ts";
import { tempHome, until } from "./kit.mjs";

const o = JSON.parse(await Bun.stdin.text()), out = {};
if (o.save) {
  const home = tempHome(), said = [];
  const d = new Drive({ dir: join(home, "state"), host: o.host, home, log: (s) => said.push(s), times: { quiet: 100, gap: 100, start: 100 } });
  d.on({ folder: o.folder, site: o.site, volume: o.volume, grant: o.grant, git: false, skip: [], rate: 0 });
  await until(() => d.status().saved || d.status().state === "stopped", 40_000);
  Object.assign(out, { files: d.status().saved?.files, state: d.status().state, password: d.access().password, said });
  d.close();
}
if (o.read) {
  const get = async (p) => { const r = await fetch(`${o.site}/api/drive/v1/${p}`, { headers: { cookie: o.cookie } }); if (!r.ok) throw new Error(`${p}: ${r.status}`); return r; };
  const object = async (k) => new Uint8Array(await (await get(`object?host=${o.host}&key=${encodeURIComponent(k)}`)).arrayBuffer());
  const head = JSON.parse(new TextDecoder().decode(await object("HEAD"))), { keys } = await (await get(`keys?host=${o.host}`)).json();
  const repo = await wasmCore.open(await object("repo/config"), await object(`repo/keys/${keys[0]}`), o.password), f = partsOf((k) => object(`repo/${k}`));
  await repo.loadIndex(head.index, f);
  out.text = new TextDecoder().decode(await repo.read(await repo.snapshot(head.snapshot, f), o.read, f));
}
console.log(JSON.stringify(out));
process.exit(0);
