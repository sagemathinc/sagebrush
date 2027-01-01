// ci: web-sync.10 order=53 chrome
// A host added by a browser that came in with the recovery code, end to end (the kit: hosts-follow-kit.mjs):
//   - it's in the account's list, and the person's other browser doesn't show it, open it or give it anything; the window
//     about that browser names it;
//   - pressed through: that browser isn't let in at the person's hosts, nor its host used in the other browser;
//   - that browser removed: its host is named, and forgotten with it; and what is said of a host that has a browser which
//     never said who it is: where to look.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome node web/cloud/sync/test-hosts-follow-word.mjs
import { DLG, follow, home2, lab, ok, ON, SECTIONS, sleep, start } from "./hosts-follow-kit.mjs";

await follow("hosts-follow-word", 3, async ({ away, pair, shot, tab, text, now, title, has, seen, press, type, gone, menu, saved, look, keepCode, said }) => {
  await lab.start();
  const a = await tab(0), code = await keepCode(a); await gone(a); await saved(a);
  ok(await pair(a, lab.host), "a: a host, connected", await now(a));
  const two = await start("their box", home2, 0), c = await tab(1);
  await title(c, "Approve this browser"); await has(c, "Open Sagebrush in a browser you already use");
  await press(c, "Use my recovery code"); await title(c, "Use my recovery code"); await type(c, code); await press(c, "Go on");
  await has(c, "Your recovery code still works"); await press(c, "Go on"); await title(c, "Your other browsers"); await has(c, "I still have all of these"); await press(c, "I still have all of these"); await has(c, "These can still open your files"); await press(c, "Go on");
  await title(c, "Your computers"); await press(c, "Go on"); await gone(c);
  ok(await pair(c, two), "c: in by the recovery code, a host of its own paired there", await now(c));
  await sleep(1500);
  // (a looks: the question comes once it has read the list)
  await look(a);
  await title(a, "Is this browser yours?", 90000); await has(a, "It added their box", 90000).catch(() => {});
  const q = await text(a);
  ok(/It added their box, which isn't used here\./.test(q) && /It can't use your computers: my lab\./.test(q), "a: the window names the host it added", q);
  await shot(a, "word-asks", [1280, 800]); await shot(a, "word-asks-dark", [1280, 800, "dark"]); await shot(a, "word-asks-narrow", [390, 760]); await shot(a, "x", [1280, 800]);
  const hosts = () => a.ev(`JSON.parse(localStorage.getItem("sb-hosts-v1")).map((h) => h.name).join()`);
  ok(!(await a.ev(SECTIONS)).includes("On their box") && (await hosts()) === "my lab" && (await two.ask("devices")).length === 1, "…and it isn't shown, kept or opened here", [await a.ev(SECTIONS), await hosts(), await two.ask("devices")]);
  await press(a, "Leave it so"); await gone(a); await look(a); await sleep(4000);
  ok(!(await a.ev(SECTIONS)).includes("On their box") && (await two.ask("devices")).length === 1 && (await lab.host.ask("devices")).length === 1 && await c.ev(`document.querySelectorAll("#threads .thost .conn.on").length === 1`), "a: pressed through: neither browser is let in at the other's host", [await a.ev(SECTIONS), await now(c), await lab.host.ask("devices")]);
  ok(await pair(c, lab.host, 2), "c: in by the host's link", await now(c));

  // ---- removed
  // (a browser that never said who it is, at the first host)
  ok(await lab.host.ask("unsaid"), "(an old browser at the first host)");
  await away(c);
  await menu(a, "Browsers and recovery…");
  await a.until(`(${DLG}?.querySelectorAll(".mfk-row").length ?? 0) === 2`, 30000);
  // (it came in with the recovery code: first whether that was the person)
  await press(a, "Remove"); await has(a, "It came in with your recovery code"); await press(a, "Only remove it"); await has(a, "It added these computers");
  const asks = await text(a);
  ok(/The ticked ones are forgotten in all your browsers:\s*their box/.test(asks) && !/browsers:[^]*my lab/.test(asks), "a: its host is named before it's removed, and only that one", asks);
  await press(a, "Remove"); await title(a, "Make a new recovery code?", 60000);
  const offer = await text(a); await shot(a, "word-new-code", [1280, 800]);
  ok(/came in with your recovery code, which still works\. If that wasn't you, make a new code now/.test(offer), "a: a browser removed that came in with the code: a new code is offered at once, and why", offer);
  await press(a, "Keep my code"); await title(a, "Browsers at your computers", 60000); const at1 = await text(a); await shot(a, "word-computers", [1280, 800]); await press(a, "Done"); await has(a, "Removed “");
  ok(/my lab\s+Removed there: this computer answered/.test(at1) && !/their box/.test(at1) && /never said whose it is/.test(at1) && !/may be the one you removed/.test(at1), "a: whom the host lets in, once it answered that it refuses the removed one; the old browser there is marked", at1);
  const words = await text(a);
  ok(/my lab answered that it doesn't let it in any more\./.test(words) && /Forgot their box in your browsers\./.test(words) && !(await a.ev(SECTIONS)).includes("On their box"), "a: removed: a host that knew who it was doesn't let it in any more, and the one it added is gone", [words, await a.ev(SECTIONS)]);
  await press(a, "Close").catch(() => press(a, "Done")); await gone(a);
  // ---- another one in by the code, which the host may know by a key it never said was its own
  const d = await tab(2);
  await title(d, "Approve this browser"); await has(d, "Open Sagebrush in a browser you already use");
  await press(d, "Use my recovery code"); await title(d, "Use my recovery code"); await type(d, code); await press(d, "Go on");
  await has(d, "Your recovery code still works"); await press(d, "Go on"); await title(d, "Your other browsers"); await has(d, "I still have all of these"); await press(d, "I still have all of these"); await has(d, "These can still open your files"); await press(d, "Go on"); await title(d, "Your computers"); await press(d, "Go on"); await gone(d);
  await sleep(1500); await look(a); await title(a, "Is this browser yours?", 90000); await has(a, "Only remove it"); await press(a, "Only remove it"); await has(a, "can't open anything new"); await press(a, "Remove");
  await title(a, "Make a new recovery code?", 60000); await press(a, "Make a new code"); const code2 = await keepCode(a); await has(a, "Your new code works now", 60000); await press(a, "Done"); await title(a, "Browsers at your computers", 60000);
  const at2 = await text(a), n2 = (await lab.host.ask("devices")).length, inOld = (l) => a.ev(`(() => { const r = [...${DLG}.querySelectorAll(".rl-row")].find((x) => /never said whose it is/.test(x.innerText)); [...r.querySelectorAll("button")].find((b) => b.textContent === ${JSON.stringify(l)}).click(); return true; })()`);
  await inOld("Remove"); await inOld("Remove it"); await has(a, "Removed there"); const n3 = (await lab.host.ask("devices")).length; await press(a, "Done"); await has(a, "Removed “");
  ok(/my lab\s+This computer hasn't confirmed the removal/.test(at2) && !/Removed there/.test(at2) && /so it may be the one you removed/.test(at2) && n3 === n2 - 1, "a: a host that can't tell hasn't confirmed it, and the old browser there may be the one: Remove ends it, by the host's own answer", [at2, n2, n3]);
  const unsure = await text(a); await shot(a, "word-removed", [1280, 800]);
  ok(/my lab may still know it from before\. If it's listed under “Paired with” in that computer's window, remove it there\./.test(unsure) && !/answered that/.test(unsure), "a: removed, and the host has a browser it can't tell apart: said so, and where to look", unsure);
  // (with the new code in use, the one that the removed browser came in with opens nothing)
  const said2 = await a.ev(`(async () => { const s = (await (await fetch("/api/sync/v1/e2e/chain?from=0")).json()).entries.map((x) => JSON.parse(x).body.op); return s; })()`);
  ok(code2 !== code && said2.includes("replace-recovery") && said2.lastIndexOf("replace-recovery") > said2.lastIndexOf("recover"), "a: the new code taken: it replaced the one that was used", said2);
  ok(!a.errors.length && !c.errors.length && await a.ev(ON), "no error in the pages", [a.errors, c.errors, said.slice(-5)]);
});
