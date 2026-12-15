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

// Fail the launch gate until the database names are pinned. Exercise the storage
// callbacks independently with a fixture even when the pin is missing.
ok(DATABASES.length > 0 && DATABASES.every((name) => typeof name === "string" && name.length), "verified unkernel data-disk names are pinned");
const diskNames = DATABASES.length ? DATABASES : ["fixture-disk"];
const moduleSource = js.replace(/^export /gm, "");
const code = DATABASES.length ? moduleSource : moduleSource.replace("await cleanup();", 'DATABASES.push("fixture-disk"); await cleanup();');
const extra = PREFIX ? [PREFIX + "extra"] : [];
const seen = new Map(), deleted = [];
async function visit(outcome, source = code) {
  const els = { notice: {}, status: {} };
  const browser = {
    document: { getElementById: (id) => els[id] },
    localStorage: { getItem: (key) => seen.get(key), setItem: (key, v) => seen.set(key, v) },
    indexedDB: {
      databases: async () => ["notebooks", "other-unkernel", ...diskNames, ...extra].map((name) => ({ name })),
      deleteDatabase(name) {
        deleted.push(name);
        const req = {};
        queueMicrotask(() => req[outcome]());
        return req;
      },
    },
  };
  await runInNewContext(`(async () => { ${source} })()`, browser);
  return els;
}
if (!DATABASES.length) {
  const v = await visit("onsuccess", moduleSource);
  ok(!deleted.length && !seen.size && !v.notice.textContent && /Could not remove/.test(v.status.textContent), "no pin: refuse to delete or signal success");
}
for (const failure of ["onblocked", "onerror"]) {
  const v = await visit(failure);
  ok(deleted.length > 0 && !seen.size && !v.notice.textContent && /Could not remove/.test(v.status.textContent), `${failure}: can retry, no success notice`);
}
deleted.length = 0;
const first = await visit("onsuccess");
ok(deleted.length === diskNames.length + extra.length && [...diskNames, ...extra].every((name) => deleted.includes(name)), "delete the listed disks once and leave unrelated data alone");
ok(first.notice.textContent === "Linux in a tab moved to https://linux-dev.sagebrush.space. Your old Linux disk in this browser was removed, including any Claude or Codex sign-in on it. Sign in again there, and sign out of or revoke the old CLI sessions.", "exact sign-in and revocation notice after deletion");
deleted.length = 0;
const again = await visit("onsuccess");
ok(!again.notice.textContent && !deleted.length && /stayed on the old origin and were removed/.test(again.status.textContent), "second visit: explanation alone");

ok(!pagePolicy().includes("wss:"), "the site's general page policy still has no relay");
ok(/handleLinux\(request/.test(src("./src/dev.ts")), "the DEV entry answers /linux/");
for (const p of ["./src/index.ts", "./src/prod.ts"]) ok(!/linux/i.test(src(p)), `${p.slice(6)} never imports it (production has no route)`);
const config = src("./cloudflare.config.ts");
const prodAt = config.search(/\n\s+: \{\n/);
ok(prodAt > 0 && config.slice(0, prodAt).includes('LINUX_OLD_CLEANUP: bindings.text("1")') &&
  !/LINUX_/.test(config.slice(prodAt)) && !/LINUX_ASSETS/.test(config), "cleanup on DEV only, no Linux bucket on the site");

console.log(failures ? `${failures} of ${count} FAILED` : `all ${count} passed`);
process.exit(failures ? 1 : 0);
