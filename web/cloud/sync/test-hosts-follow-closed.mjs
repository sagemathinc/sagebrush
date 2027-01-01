// ci: web-sync.10 order=54 chrome
// A removal whose last step fails, and the page closed at that, end to end (the kit: hosts-follow-kit.mjs):
//   - a host that is connected refuses the removed browser while the page says "Not finished yet", which says so;
//   - the page closed there: a browser in by the recovery code has the account's hosts;
//   - it makes a new code: the next browser, in by that one, has them too.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome node web/cloud/sync/test-hosts-follow-closed.mjs
import { follow, lab, ok, ON, DLG, sleep } from "./hosts-follow-kit.mjs";

await follow("hosts-follow-closed", 4, async ({ away, pair, tab, text, now, title, has, seen, press, type, gone, menu, saved, look, keepCode, approve, writes, byCode, tickAll, goesOn, known }) => {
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

  // ---- b removed from a; nothing of the keys goes through after that
  await menu(a, "Browsers and recovery…");
  await a.until(`(${DLG}?.querySelectorAll(".mfk-row").length ?? 0) === 2`, 30000);
  await a.ev(`(() => { const real = window.fetch; let n = 0; window.fetch = (u, o) => { const url = String(u?.url ?? u), post = (o?.method ?? u?.method) === "POST" && url.includes("/e2e/chain"); if (n && (post || url.includes("/e2e/volume-key"))) return Promise.reject(new TypeError("Failed to fetch")); if (post) n++; return real(u, o); }; return true; })()`);
  await press(a, "Remove");
  await a.until(`/^Remove “/.test(${DLG}?.querySelector("h3")?.textContent ?? "")`);
  await has(a, "can't open anything new"); await press(a, "Remove");
  await title(a, "Not finished yet", 60000);
  const left = await known(1);
  ok(left.length === 1 && (await text(a)).includes("Not finished yet"), "a: b removed, and its last step fails: the host doesn't know b any more while the page says so", left);
  ok(await seen(a, `(${DLG}?.innerText ?? "").includes("my lab answered that it doesn't let it in any more")`, 15000), "…and it says what the host answered", await text(a));
  await sleep(2000);
  await away(a); await away(b);

  // ---- a is lost there: in by the recovery code, which is then replaced
  const c = await tab(2);
  await byCode(c, code); await tickAll(c); await press(c, "Remove the ticked ones");
  await title(c, "Make a new recovery code?", 60000); await press(c, "Make a new code");
  await title(c, "Your recovery kit", 60000);
  const code2 = await c.ev(`${DLG}.querySelector("pre").textContent`);
  await press(c, "I saved it"); await title(c, "Is it there?"); await type(c, code2); await press(c, "Go on");
  await has(c, "Your new code works now", 60000); await press(c, "Done");
  const said = await goesOn(c, /Your computers are listed again/);
  ok(said.some((t) => /Your computers are listed again: my lab\./.test(t)), "c: in by the recovery code: the account's hosts are listed, after a new code too", said.concat(await now(c)));
  await away(c);

  // ---- and c lost: in by the new code
  const d = await tab(3);
  await byCode(d, code2); await tickAll(d); await press(d, "Remove the ticked ones");
  await title(d, "Make a new recovery code?", 60000); await press(d, "Keep my code");
  const then = await goesOn(d, /which this browser can't rely on/);
  ok(code2 !== code && then.some((t) => /It has “my lab”, which this browser can't rely on/.test(t)), "d: in by the new code: they are asked about, as c, by whose word they are there, was in by the code and is removed", then.concat(await now(d)));
});
