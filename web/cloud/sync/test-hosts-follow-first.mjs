// ci: web-sync.10 order=54 chrome
// A browser removed, and the page that removed it lost before its next question is answered, end to end (the kit:
// hosts-follow-kit.mjs):
//   - a host that is connected refuses the removed browser while the person is still asked about a new recovery code;
//   - the page closed there: a browser in by the recovery code still has the account's hosts;
//   - and so has the next one, in by the same code, with every browser before it removed.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome node web/cloud/sync/test-hosts-follow-first.mjs
import { follow, lab, ok, ON, DLG, sleep } from "./hosts-follow-kit.mjs";

await follow("hosts-follow-first", 4, async ({ away, pair, tab, text, now, title, has, seen, press, gone, menu, saved, look, keepCode, approve, writes, byCode, tickAll, goesOn, known }) => {
  await lab.start();
  const a = await tab(0), code = await keepCode(a);
  await gone(a); await saved(a);
  ok(await pair(a, lab.host), "a: a host paired, and connected", await now(a));
  const b = await tab(1);
  await approve(a, b);
  ok(await seen(b, ON, 60000), "b: approved, and the host lets it in", await now(b));
  await known(2); await gone(a).catch(() => {});
  await writes(b);
  // (a has just looked: it does so again by itself only after a minute)
  await sleep(10_500); await look(a); await sleep(2000);

  // ---- b removed from a, and the question after it left open
  await menu(a, "Browsers and recovery…");
  await a.until(`(${DLG}?.querySelectorAll(".mfk-row").length ?? 0) === 2`, 30000);
  await press(a, "Remove");
  await a.until(`/^Remove “/.test(${DLG}?.querySelector("h3")?.textContent ?? "")`);
  await has(a, "can't open anything new"); await press(a, "Remove");
  await title(a, "Make a new recovery code?", 60000);
  const left = await known(1);
  ok(left.length === 1 && (await text(a)).includes("Make a new recovery code?"), "a: b removed: the host, which is connected, doesn't know it any more while a new code is still in question", left);
  ok(await seen(a, `(${DLG}?.innerText ?? "").includes("my lab answered that it doesn't let it in any more")`, 15000), "…and the question says what the host answered", await text(a));
  await sleep(2000);
  await away(a); await away(b);

  // ---- a is lost there: in by the recovery code, on another; and that one lost too
  for (const [i, name] of [[2, "c"], [3, "d"]]) {
    const c = await tab(i);
    await byCode(c, code); await tickAll(c); await press(c, "Remove the ticked ones");
    await title(c, "Make a new recovery code?", 60000); await press(c, "Keep my code");
    const said = await goesOn(c, i === 2 ? /Your computers are listed again/ : /which this browser can't rely on/);
    // (d has them by the word of c alone, which was in by the code and is removed)
    ok(said.some((t) => (i === 2 ? /Your computers are listed again: my lab\./ : /It has “my lab”, which this browser can't rely on/).test(t)), `${name}: in by the recovery code after that: the account's hosts are ${i === 2 ? "listed" : "asked about"}`, said.concat(await now(c)));
    ok(said.some((t) => (i === 2 ? /my lab isn't connected, and still lets it in, for example on the same network.*once one of your browsers reaches it/ : /“my lab” hasn't been told yet/).test(t)), "…and that the host still has to hear of the others", said);
    await away(c);
  }
});
