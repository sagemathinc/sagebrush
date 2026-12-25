// ci: web-sync.11 order=50 runner=bun
// The old origin only removes its own guest disks and points to the new origin.
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { pagePolicy } from "../../csp-policy.mts";
import { handleLinux } from "./src/linux.ts";
import { DATABASES, PREFIX } from "./src/linux-cleanup.js";
import { render } from "./gen-linux-cleanup.mjs";

let failures = 0, count = 0;
const ok = (c, msg) => { count++; console.log((c ? "ok   " : "FAIL ") + msg); if (!c) failures++; };
const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const DEST = "https://linux-dev.sagebrush.space/linux/";
const run = (path, flag = "1", method = "GET") => handleLinux(new Request("https://dev.sagebrush.space" + path, { method }), { LINUX_OLD_CLEANUP: flag });
ok(run("/linuxx/") === null && run("/api/linux") === null, "another path is left alone");
ok(run("/linux/", "1", "POST").status === 405, "no POST");
for (const flag of ["1", null, "0"]) {
  for (const path of ["/linux", "/linux/app.js", "/linux/assets/unkernel-0.2.0-261123-8f039c5/web.mjs", "/linux/assets/debian-13.7-08e8344aae97.erofs", ...(flag === "1" ? [] : ["/linux/", "/linux/cleanup.js"])]) {
    const r = run(path, flag);
    ok(r.status === 301 && r.headers.get("location") === DEST, `${path} (flag ${flag}): permanent redirect`);
  }
}
const page = run("/linux/"), html = await page.text();
ok(page.status === 200 && page.headers.get("cache-control") === "no-store" &&
  page.headers.get("content-security-policy") === "default-src 'none'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'", "opt-in cleanup page, only same-origin scripts");
ok(html.includes(`href="${DEST}"`) && html.includes('<script type="module" src="/linux/cleanup.js"></script>') &&
  (html.match(/<script/g) ?? []).length === 1 && !/ on\w+=|\/linux\/assets\//.test(html), "new link and one external cleanup script");
ok(!run("/linux/", "1", "HEAD").body && !run("/linux/cleanup.js", "1", "HEAD").body, "HEAD without a body");
const script = run("/linux/cleanup.js"), js = await script.text();
ok(script.status === 200 && script.headers.get("content-type") === "text/javascript; charset=utf-8" &&
  src("./src/linux-cleanup.gen.ts") === render(src("./src/linux-cleanup.js")), "cleanup.js is fresh and served as JavaScript");

// unkernel's disk names (linux-cleanup.js): every "kwdisk:" database and the OPFS "kwdisk" directory go; the
// app's own databases stay.
ok(PREFIX === "kwdisk:" && DATABASES.includes("kwdisk:kwdata-v1") && DATABASES.includes("kwdisk:lp-claude-v1") &&
  DATABASES.every((name) => name.startsWith(PREFIX)), "unkernel disk names pinned: the prefix and both known disks");
const moduleSource = js.replace(/^export /gm, "");
const APP = ["sagebrush", "sagebrush-workspace", "sagebrush-history", "sagebrush-board-history", "notebooks"];
const OLD = ["kwdisk:kwdata-v1", "kwdisk:lp-claude-v1", "kwdisk:other-disk-v2"];
const seen = new Map();
async function visit(outcome, { list = true, opfs = "present" } = {}) {
  const els = { notice: {}, status: {} }, deleted = [], removed = [];
  const browser = {
    document: { getElementById: (id) => els[id] },
    localStorage: { getItem: (key) => seen.get(key), setItem: (key, v) => seen.set(key, v) },
    indexedDB: {
      ...(list ? { databases: async () => [...APP, ...OLD].map((name) => ({ name })) } : {}),
      deleteDatabase(name) {
        deleted.push(name);
        const req = {};
        queueMicrotask(() => req[outcome]());
        return req;
      },
    },
    navigator: { storage: { getDirectory: async () => ({ async removeEntry(name, opts) {
      removed.push([name, opts?.recursive]);
      if (opfs === "missing") throw Object.assign(new Error("gone"), { name: "NotFoundError" });
    } }) } },
  };
  await runInNewContext(`(async () => { ${moduleSource} })()`, browser);
  return { ...els, deleted, removed };
}
for (const failure of ["onblocked", "onerror"]) {
  const v = await visit(failure);
  ok(v.deleted.length > 0 && !seen.size && !v.notice.textContent && /Could not remove/.test(v.status.textContent), `${failure}: retried on the next load, no notice`);
}
const first = await visit("onsuccess");
ok(OLD.every((n) => first.deleted.includes(n)) && !first.deleted.some((n) => APP.includes(n)), "every kwdisk: database is deleted and the app's own databases stay");
ok(first.removed.length === 1 && first.removed[0][0] === "kwdisk" && first.removed[0][1] === true, "the OPFS kwdisk directory is removed recursively");
ok(first.notice.textContent === "Linux in a tab moved to https://linux-dev.sagebrush.space. Your old Linux disk in this browser was removed, including any Claude or Codex sign-in on it. Sign in again there, and sign out of or revoke the old CLI sessions.", "exact sign-in and revocation notice after deletion");
const again = await visit("onsuccess", { opfs: "missing" });
ok(OLD.every((n) => again.deleted.includes(n)) && !again.notice.textContent && /stayed on the old origin and were removed/.test(again.status.textContent),
  "second visit: deletes again (the notice informs, it isn't consent), notice not shown again; a missing OPFS directory is fine");
const noList = await visit("onsuccess", { list: false });
ok(noList.deleted.length === DATABASES.length && DATABASES.every((n) => noList.deleted.includes(n)), "without indexedDB.databases(): the known names");

ok(!pagePolicy().includes("wss:"), "the site's general page policy still has no relay");
ok(/handleLinux\(request/.test(src("./src/dev.ts")), "the DEV entry answers /linux/");
for (const p of ["./src/index.ts", "./src/prod.ts"]) ok(!/linux/i.test(src(p)), `${p.slice(6)} never imports it (production has no route)`);
const config = src("./cloudflare.config.ts");
const prodAt = config.search(/\n\s+: \{\n/);
ok(prodAt > 0 && config.slice(0, prodAt).includes('LINUX_OLD_CLEANUP: bindings.text("1")') &&
  !/LINUX_OLD_CLEANUP/.test(config.slice(prodAt)) && !/LINUX_ASSETS/.test(config), "cleanup on DEV only, no Linux bucket on the site");

console.log(failures ? `${failures} of ${count} FAILED` : `all ${count} passed`);
process.exit(failures ? 1 : 0);
