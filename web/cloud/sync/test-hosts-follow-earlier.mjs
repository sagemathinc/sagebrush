// ci: web-sync.10 order=54 chrome
// An earlier version of the account's list of hosts turns up again, end to end (the kit: hosts-follow-kit.mjs):
//   - a host that was removed stays removed, also in a browser that was away meanwhile, and nothing is asked;
//   - a host that no browser here has seen isn't shown, opened or given anything: the person is asked whether it's theirs;
//   - theirs: it's there in each browser; not theirs: in none, and it isn't asked again.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome node web/cloud/sync/test-hosts-follow-earlier.mjs
import { A, DLG, follow, homeOf, J, lab, ok, SECTIONS, sleep, start } from "./hosts-follow-kit.mjs";

await follow("hosts-follow-earlier", 3, async ({ h, load, away, pair, shot, tab, text, now, title, has, seen, press, gone, saved, look, keepCode, approve, said }) => {
  const store = async (record) => { const r = await h.fetchAt(h.url, "/__test/e2e?account=" + A, { method: "POST", body: J({ record }) }); if (!r.ok) throw new Error(`the test's store: ${r.status}`); };
  const version = (P) => P.ev(`fetch("/api/sync/v1/e2e/record", { credentials: "same-origin" }).then((r) => r.json()).then((r) => r.version ?? r.record?.version ?? 0)`);
  const kept = (P) => P.ev(`(JSON.parse(localStorage.getItem("sb-hosts-v1")) ?? []).map((h) => h.name).sort().join()`);
  /** Until the account has a later version of the list than `v`; the browser's own word went up with it. */
  const past = async (P, v) => { for (let i = 0; i < 100; i++) { if ((await version(P)) > v) return; await sleep(200); } throw new Error(`no newer version than ${v}: ${await now(P)}`); };
  /** Until a browser keeps the host `name`, or no longer does. (Whether it does is said by the row after.) */
  const keeps = (P, name, on) => seen(P, `(JSON.parse(localStorage.getItem("sb-hosts-v1")) ?? []).some((h) => h.name === ${J(name)}) === ${on}`, 20000);
  const forget = async (P, name) => {
    const LIST = `document.querySelector("dialog.sb-hosts-dlg .sb-hosts-list")`;
    await P.ev(`(document.querySelector("#sb-hosts-btn").click(), true)`);
    await P.until(`!!${LIST}?.querySelector(".arts-item")`, 30000);
    await P.ev(`([...${LIST}.querySelectorAll(".arts-item")].find((x) => x.querySelector("b").textContent === ${J(name)}).querySelector(".sb-forget").click(), true)`);
    await P.until(`!${SECTIONS}.includes(${J("On " + name)})`, 30000);
    await P.ev(`(document.querySelector("dialog.sb-hosts-dlg")?.close(), true)`);
  };
  /** Its browser's own chats placed elsewhere in the order: a version of the list that has nothing else new. */
  const newer = async (P) => {
    const v = await version(P);
    await P.ev(`(() => { const H = [...document.querySelectorAll("#threads .thost")], f = H.at(-1), t = H[0], dataTransfer = new DataTransfer(); for (const [e, n] of [[f, "dragstart"], [t, "dragover"], [t, "drop"], [f, "dragend"]]) e.dispatchEvent(new DragEvent(n, { bubbles: true, cancelable: true, dataTransfer })); return true; })()`);
    await past(P, v);
  };

  await lab.start();
  const a = await tab(0); await keepCode(a); await gone(a); await saved(a);
  ok(await pair(a, lab.host), "a: a host, connected", await now(a));
  const b = await tab(1); await approve(a, b);
  const c = await tab(2); await approve(a, c);
  ok(await seen(b, `${SECTIONS}.includes("On my lab")`) && await seen(c, `${SECTIONS}.includes("On my lab")`), "b and c: the host is there", [await now(b), await now(c)]);

  // ---- added and removed while b and c were away
  await sleep(3000); await away(b); await away(c);
  const two = await start("old box", homeOf("old"), 0), v0 = await version(a);
  ok(await pair(a, two, 2), "a: another host, paired while the others are away", await now(a));
  await past(a, v0); await sleep(3000); await store("keep");
  const had0 = await version(a);
  await forget(a, "old box"); await past(a, had0); await sleep(3000);
  // (till it has taken the list that says what is gone: one that never saw it couldn't know)
  await load(b, 1); await b.until(`(JSON.parse(localStorage.getItem("sb-hosts-account-v1"))?.base?.gone?.hosts ?? []).length > 0`, 20000); await sleep(3000);
  const v1 = await version(b);
  await away(b); await store("back");
  await load(b, 1); await look(b); await sleep(4000); await load(a, 0); await sleep(4000); await past(a, v1);
  ok((await kept(a)) === "my lab" && (await kept(b)) === "my lab" && !(await b.ev(SECTIONS)).includes("On old box") && !(await text(b)) && !(await text(a)) && (await version(a)) > v1, "a host removed while a browser was away, and the version of the list from before that turns up: it stays removed in both, and nothing is asked", [await kept(a), await kept(b), await text(b), await version(a), v1]);

  // ---- a host that neither a nor b has seen
  for (const yes of [true, false]) {
    const name = yes ? "new box" : "odd box", had = await kept(a);
    const x = await start(name, homeOf(yes ? "new" : "odd"), 0);
    await away(b); await away(a); await store("keep");
    await load(c, 2); await sleep(2000);
    const v = await version(c);
    ok(await pair(c, x, had.split(",").length + 1), `c: ${name} paired there`, await now(c));
    await past(c, v); await sleep(3000); await away(c); await store("swap");
    await load(a, 0); await sleep(2000); await newer(a); await newer(a); await newer(a);
    await away(a); await store("swap");
    await load(a, 0);
    await title(a, `Use “${name}”?`, 60000).catch(() => {});
    const q = await text(a);
    ok(q?.includes(`An earlier list of your computers has one listed as “${name}”. `) && /”, which you still have, added it on /.test(q) && !/may still let in/.test(q) && /If you don't know it, or removed it, take it off the list, for all your browsers\. That deletes nothing on the computer\./.test(q) && !/may be one you removed/.test(q), "a: only an earlier version of the list has it: the person is asked", q);
    ok((await kept(a)) === had && !(await a.ev(SECTIONS)).includes("On " + name) && (await x.ask("devices")).length === 1, "…and till then it isn't shown, kept or opened here", [await kept(a), await x.ask("devices")]);
    if (yes) { await shot(a, "earlier-asks", [1280, 800]); await shot(a, "earlier-asks-dark", [1280, 800, "dark"]); await shot(a, "earlier-asks-narrow", [390, 760]); await shot(a, "x", [1280, 800]); }
    await press(a, yes ? "Use it" : "Take it off"); await gone(a);
    if (yes) ok(await seen(a, `${SECTIONS}.includes(${J("On " + name)})`, 60000), "a: theirs: it's there", await now(a));
    await sleep(3000); await load(b, 1); await sleep(4000); if (yes) await seen(b, `${SECTIONS}.includes(${J("On " + name)})`, 20000);
    ok((await b.ev(SECTIONS)).includes("On " + name) === yes && (await kept(a)).includes(name) === yes && !(await text(b)), yes ? "b: there too, and not asked again" : "not theirs: in neither, and not asked again", [await kept(a), await kept(b), await text(b)]);
    await load(c, 2); await sleep(4000); await keeps(c, name, yes);
    ok((await kept(c)).includes(name) === yes && !(await text(c)), yes ? "c: it has it still" : "c: gone from there too", [await kept(c), await text(c)]);
  }
  ok(!a.errors.length && !b.errors.length && !c.errors.length, "no error in the pages", [a.errors, b.errors, c.errors, said.slice(-5)]);
});
