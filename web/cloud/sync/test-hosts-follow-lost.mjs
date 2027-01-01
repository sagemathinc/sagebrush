// ci: web-sync.10 order=54 chrome
// A removal whose answer is lost, and one of two that fails, end to end (the kit: hosts-follow-kit.mjs):
//   - the page that removed a browser and got no answer, opened again: the host refuses that browser, with nothing pressed;
//   - in by the recovery code, two browsers to remove, and only the first removal goes through, before the page closes: the
//     next browser in by that code has the account's hosts.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome node web/cloud/sync/test-hosts-follow-lost.mjs
import { follow, lab, ok, ON, DLG, sleep } from "./hosts-follow-kit.mjs";

await follow("hosts-follow-lost", 5, async ({ away, load, pair, tab, text, now, title, has, seen, press, gone, menu, saved, look, keepCode, approve, writes, byCode, tickAll, goesOn, known }) => {
  await lab.start();
  const a = await tab(0), code = await keepCode(a);
  await gone(a); await saved(a);
  ok(await pair(a, lab.host), "a: a host paired, and connected", await now(a));
  const b = await tab(1);
  await approve(a, b);
  ok(await seen(b, ON, 60000), "b: approved, and the host lets it in", await now(b));
  await known(2); await gone(a).catch(() => {});
  await writes(b);
  await sleep(10_500); await look(a); await sleep(2000);

  // ---- b removed from a: it's stored, and a hears nothing of it
  await menu(a, "Browsers and recovery…");
  await a.until(`(${DLG}?.querySelectorAll(".mfk-row").length ?? 0) === 2`, 30000);
  await a.ev(`(() => { const real = window.fetch; let lost = false; window.fetch = async (u, o) => { const url = String(u?.url ?? u); if (!lost && (o?.method ?? u?.method) === "POST" && url.includes("/e2e/chain")) { lost = true; window.stored = (await real(u, o)).status; } if (lost && url.includes("/e2e/")) throw new TypeError("Failed to fetch"); return real(u, o); }; return true; })()`);
  await press(a, "Remove");
  await a.until(`/^Remove “/.test(${DLG}?.querySelector("h3")?.textContent ?? "")`);
  await has(a, "can't open anything new"); await press(a, "Remove");
  await has(a, "It isn't known yet whether that worked", 60000);
  ok((await a.ev(`window.stored`)) === 201, "a: b removed, and the answer lost: it says that it isn't known", await text(a));
  await away(a); await load(a, 0);
  const left = await known(1, 60000);
  ok(left.length === 1, "a, opened again: the host doesn't know b any more, with nothing pressed", left.concat(await now(a)));
  await away(b);

  // ---- another one approved, and both lost: of the two removals only the first goes through
  await saved(a);
  const e = await tab(4);
  await approve(a, e);
  ok(await seen(e, ON, 60000), "e: approved, and the host lets it in", await now(e));
  await writes(e);
  await away(a); await away(e);
  const c = await tab(2);
  await byCode(c, code);
  await c.ev(`(() => { const real = window.fetch; let n = 0; window.fetch = (u, o) => { if ((o?.method ?? u?.method) === "POST" && String(u?.url ?? u).includes("/e2e/chain") && n++) return Promise.reject(new TypeError("Failed to fetch")); return real(u, o); }; window.posts = () => n; return true; })()`);
  await tickAll(c); await press(c, "Remove the ticked ones");
  for (let i = 0; i < 300 && (await c.ev(`posts()`)) < 2; i++) await sleep(100);
  await sleep(5000);
  ok((await c.ev(`posts()`)) >= 2, "c: in by the recovery code: the first of two removed, and the second not", await now(c));
  await away(c);
  const d = await tab(3);
  await byCode(d, code); await tickAll(d); await press(d, "Remove the ticked ones");
  await title(d, "Make a new recovery code?", 60000); await press(d, "Keep my code");
  const said = await goesOn(d, /which this browser can't rely on/);
  // (a, which added it, is removed by now)
  ok(said.some((t) => /It has “my lab”, which this browser can't rely on/.test(t)), "d: in by the same code after that: the account's hosts are asked about", said.concat(await now(d)));
});
