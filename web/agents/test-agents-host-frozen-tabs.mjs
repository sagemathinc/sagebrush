// ci: web-hosts.1 order=58 runner=bun chrome
// A connection to a host that freezes, and the same message is in several tabs (host-frozen-kit.mjs): taken back in one,
// it's so in all, and none sends it; one too old to go by itself is given back in one box.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-frozen-tabs.mjs
import "../own-home.mjs";
import { frozenHost } from "./host-frozen-kit.mjs";

await frozenHost(async ({ whileFrozen, otherClock, ok, sleep, origin, H, held, thaw, send, ev, until, seen, go, log, enter, box, say, turns, inBox, said, row, press, inDoubt, once, A, withdrawn, count, connected, cdpPort }, line) => {
  // ---- the same message in several tabs: taken back in one while nothing is reached, the others don't send it
  {
    const B = H.chats.create("claude", "Another").id, others = [];
    const tab = async (id) => {
      const { targetId } = await send("Target.createTarget", { url: "about:blank" });
      let t; for (let i = 0; i < 200 && !(t = (await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json())).find((x) => x.id === targetId)); i++) await sleep(50);
      const ws = new WebSocket(t.webSocketDebuggerUrl), w = new Map(); let k = 0;
      await new Promise((r) => (ws.onopen = r));
      ws.onmessage = (e) => { const m = JSON.parse(e.data); w.get(m.id)?.(m.result); w.delete(m.id); };
      // A new tab reads the same wall time as the one that wrote the draft.
      const call = (method, params) => new Promise((r) => { w.set(++k, r); ws.send(JSON.stringify({ id: k, method, params })); });
      const run = async (expression) => (await call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }))?.result?.value;
      // (without this the script below isn't run)
      await call("Page.enable", {});
      await call("Page.addScriptToEvaluateOnNewDocument", { source: otherClock() });
      await call("Page.navigate", { url: `${origin}/agents/?speed=20&chat=${id}` });
      const moved = Function(`const Date = { now: () => 0 }; ${otherClock()} return Date.now();`)();
      let off; for (let i = 0; i < 100 && !(Math.abs(off - moved) < 5000); i++) { off = (await run(`location.pathname === "/agents/" ? Date.now() : NaN`)) - Date.now(); if (!(Math.abs(off - moved) < 5000)) await sleep(50); }
      if (!(Math.abs(off - moved) < 5000)) throw new Error(`the new tab's clock is ${off} ms ahead, not ${moved}`);
      // (`front`: the tab looked at; the others aren't drawn meanwhile)
      return { id: targetId, run, front: () => send("Target.activateTarget", { targetId }), until: async (expr, ms = 60000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await run(`!!(${expr})`)) return true; await sleep(100); } return false; } };
    };
    for (const [n, gone] of [[2, true], [2, false], [10, true]]) {
      const words = `${gone ? "first tab gone" : "first tab kept"}, not in any of ${n} tabs`, n0 = count(), w0 = withdrawn(), how = `taken back in one of ${n} tabs${gone ? ", which goes" : ""}`;
      line.frozen = true;
      await say(words);
      await whileFrozen(inDoubt(words), 20000, words);
      await go(`${origin}/agents/?speed=20&chat=${A}`); // (now it's in the browser's record)
      await until(inDoubt(words), 8000);
      for (let i = 1; i < n; i++) others.push(await tab(i === 1 ? A : B));
      ok("HZ-tabs-there", (await Promise.all(others.map((t) => t.until(`document.querySelector('#editor .mb')`)))).every(Boolean) && (await others[0].front(), await others[0].until(inDoubt(words), 10000)), `(${n - 1} more, one showing it, in doubt)`);
      await press(words, "Take back");
      await others[0].front();
      ok("HZ-tabs-heard", await others[0].until(`!${row(words)}`, 5000) && !String(await others[0].run(inBox)).includes(words) && (await ev(inBox)).includes(words), `${how}, nothing reached: gone from the other's chat too, and its words are in the first's box only`, { other: await others[0].run(log), box: await others[0].run(inBox) });
      if (gone) await send("Page.navigate", { url: `${origin}/robots.txt` });
      held.splice(0); // (that line never delivers it)
      thaw();
      const up = await Promise.all(others.map((t) => t.until(`document.querySelector("#threads .thost .conn.on")`)));
      await sleep(1500);
      ok("HZ-tabs-never", up.every(Boolean) && !once(words) && count() === n0 && withdrawn() > w0, "…the others connected: none sends it, and the host knows it was taken back", { up, said: said(A).slice(-3), withdrawn: withdrawn() - w0 });
      for (const t of others.splice(0)) await send("Target.closeTarget", { targetId: t.id });
      if (gone) await go(`${origin}/agents/?speed=20&chat=${A}`);
      await connected();
      ok("HZ-tabs-kept", await seen(`${inBox}.includes(${JSON.stringify(words)})`, 5000) && !once(words), "…its words are still the person's", { box: await ev(inBox) });
      await box(); await enter(); await until(turns(n0 + 1), 15000);
    }
    // (one too old to go by itself, every tab connected at once; `slow`: the last one reads the browser's record as it was
    //  till another has written that it gave the message back and the third has heard, and then writes what it had read)
    for (const slow of [false, true]) {
      const words = slow ? "given back beside a slow tab" : "given back to one", tabs = slow ? 3 : 6, n0 = count();
      line.frozen = true;
      await say(words);
      await whileFrozen(inDoubt(words), 20000, words);
      // (from a page that isn't this one, which would write what it knows as it goes)
      await send("Page.navigate", { url: `${origin}/robots.txt` }); await until(`location.pathname === "/robots.txt" && document.readyState === "complete"`);
      await ev(`(() => { const k = "sb-host-sent-v1"; localStorage.setItem(k, JSON.stringify(JSON.parse(localStorage.getItem(k)).map((x) => (x.doubt ? { ...x, doubt: x.doubt - 600000 } : x)))); })()`);
      await send("Page.navigate", { url: `${origin}/robots.txt` });
      for (let i = 0; i < tabs; i++) others.push(await tab(A));
      const each = async (expr) => { const l = []; for (const t of others) { await t.front(); l.push(await t.until(expr)); } return l; };
      const doubts = await each(inDoubt(words));
      if (slow) await others.at(-1).run(`(() => {
        const k = "sb-host-sent-v1", P = Storage.prototype, get = P.getItem, old = get.call(localStorage, k), id = JSON.parse(old).find((x) => x.text === ${JSON.stringify(words)}).id;
        let late; window.slow = 0;
        // (nor is it the one that gives it back)
        const L = LockManager.prototype, ask = L.request;
        L.request = function (n, o, f) { return n.startsWith("sb-sent:") && !window.slow ? Promise.resolve(f(null)) : ask.apply(this, arguments); };
        P.getItem = function (n) { const now = get.call(this, n); if (n !== k || window.slow) return now; if (!late && JSON.parse(now ?? "[]").some((x) => x.id === id && x.done)) late = setTimeout(() => { window.slow = 1; this.setItem(k, old); }, 1500); return old; };
        return true;
      })()`), await others[0].front();
      held.splice(0); thaw();
      // (a page that never reached its host tries again when it's looked at: its first try is over by then)
      await Promise.all(others.map((t) => t.until(`document.querySelector("#threads .thost .conn.on, #threads .thost .conn.off")`)));
      const gone = await each(`document.querySelector("#threads .thost .conn.on") && !${row(words)}`);
      await sleep(1500);
      const wrote = !slow || await others.at(-1).run(`window.slow === 1`);
      const boxes = await Promise.all(others.map((t) => t.run(inBox)));
      ok(slow ? "HZ-tabs-slow" : "HZ-tabs-one-box", wrote && doubts.every(Boolean) && gone.every(Boolean) && boxes.filter((x) => String(x).includes(words)).length === 1 && !once(words) && count() === n0, `one given back, ${slow ? "one of three tabs writing over what another wrote of it" : "six tabs connected at once"}: its words are in one box`, { wrote, doubts, gone, boxes, said: said(A).slice(-2) });
      for (const t of others.splice(0)) await send("Target.closeTarget", { targetId: t.id });
      await go(`${origin}/agents/?speed=20&chat=${A}`); await connected();
      await until(`${inBox}.includes(${JSON.stringify(words)})`, 5000);
      await box(); await enter(); await until(turns(n0 + 1), 15000);
    }
  }
}, { clock: true });
