// ci: web-hosts.1 order=71 runner=bun chrome
// Whom a message goes to (#28139), in headless Chromium against two assembled hosts: the chat's header has the agent's name
// first, then its computer, and not what it runs on, from a phone to a wide window; an agent without a name has its chat's
// title there; a long name; two agents of one name on two computers; another agent chosen while a draft is in the box; and
// the model with its thinking level inside the message box, just before Send, which stays on its row also while a turn runs.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-whom.mjs
//   SHOTS=<a folder that is there>: pictures
import "../own-home.mjs";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { hostPage } from "./host-page-kit.mjs";

await hostPage("agents-whom", { ms: 5 }, async (K) => {
  const { ok, ev, until, seen, sleep } = K, js = JSON.stringify;
  const size = async (w, h = 800, dpr = 1, touch = false) => { await K.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: dpr, mobile: touch }); await K.send("Emulation.setTouchEmulationEnabled", { enabled: touch }); await sleep(350); };
  const shot = async (n) => { if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, `${n}.png`), Buffer.from((await K.send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
  const A = K.host("hub"), B = K.host("sagebrush-dev");
  await K.pair(A); await K.pair(B);
  const make = async (H, title, handle) => {
    const { id } = H.chats.create("claude", title);
    // (one that asks first: what one that doesn't says beside its model is test-agents-host-may's)
    H.chats.set(id, { model: "claude-opus-5-6", effort: "high", mode: "default" });
    H.chats.send(id, { id: `m-${id.slice(0, 12)}`, text: "Which suites are left?" });
    for (let i = 0; i < 400 && H.chats.isRunning(id); i++) await sleep(50);
    H.messages.setAgent(id, { handle: handle ?? "", tags: [] });
    return id;
  };
  const LONG = "the-relay-tests-on-the-second-machine";
  const a = await make(A, "Coordination of the release", "sagebrush"), b = await make(B, "Coordination over there", "sagebrush"), long = await make(A, "Relay", LONG), bare = await make(A, "Elliptic curves over number fields");
  const NAMES = { [a]: "@sagebrush", [b]: "@sagebrush", [long]: `@${LONG}`, [bare]: "Elliptic curves over number fields" };
  await K.go(`${K.origin}/agents/?speed=91&chat=${a}`);
  const go = async (id) => { await until(`!!document.querySelector('#threads .thread[data-thread="${id}"]')`); await ev(`(document.querySelector('#threads .thread[data-thread="${id}"]').click(), true)`); await until(`document.querySelector("#who b")?.textContent === ${js(NAMES[id])} && !!document.querySelector("#who .conn.on") && !!document.querySelector("#agent-opts .om-line")`, 10000); await sleep(250); };
  const now = () => ev(`(() => {
    const q = (s) => document.querySelector(s), r = (e) => { const x = e.getBoundingClientRect(); return { l: x.left, r: x.right, t: x.top, b: x.bottom, w: x.width, h: x.height }; }, seen = (e) => !!e && e.checkVisibility() && r(e).w > 0;
    const who = q("#who"), n = who.querySelector("b"), s = who.querySelector("small"), line = q("#agent-opts .om-line"), send = q("#send"), box = q(".composer"), row = q(".composer .row");
    // (the letters of the computer that are drawn: those whole inside its box, before the "…" where it's cut)
    const drawn = (e) => { if (!seen(e)) return ""; const c = getComputedStyle(e), cut = e.scrollWidth > e.clientWidth, g = document.createElement("canvas").getContext("2d"); g.font = c.font; const end = r(e).r - (cut && c.textOverflow === "ellipsis" ? g.measureText("…").width : 0) + .5, W = document.createTreeWalker(e, 4); let out = ""; for (let n; (n = W.nextNode()); ) for (let i = 0; i < n.data.length; i++) { const R = document.createRange(); R.setStart(n, i); R.setEnd(n, i + 1); const b = R.getClientRects()[0]; if (b && b.right <= end) out += n.data[i]; } return out.trim(); };
    return { words: who.textContent, letters: drawn(s), nameW: n?.clientWidth, name: n?.textContent, nameCut: !!n && n.scrollWidth > n.clientWidth, needs: n?.scrollWidth, first: !!n && who.children[1] === n && (!seen(s) || r(n).l < r(s).l), computer: seen(s) ? r(s).w : 0, inTop: r(who).l >= r(q("main > .top")).l && r(who).r <= r(q("main > .top")).r + .5,
      size: parseFloat(getComputedStyle(n ?? who).fontSize), line: line && line.innerText.trim(), says: line?.getAttribute("aria-label"), inBox: r(line).l >= r(box).l && r(line).r <= r(box).r && r(line).b <= r(box).b, before: r(line).r <= r(send).l + .5 && r(line).w >= 14, oneRow: r(send).t < r(q("#attach-add")).b && r(line).t < r(send).b && r(line).b > r(send).t, under: r(box).b, wrap: r(q(".composer-wrap")).b, hint: q("#editor [data-placeholder]")?.dataset.placeholder ?? "" };
  })()`);

  // (on a phone, 361 to 480 px, a name has what it needs up to 6.5em, 104 px: this one is whole but in a wide font. Its
  //  computer stands there without "on", and what is drawn of it, not only what the text says, tells two computers apart)
  //  (at 320 px it may be cut only once its computer has given it all its room)
  const phone = (w) => w > 360 && w < 481, starts = (x, host) => x.letters.length > 0 && host.startsWith(x.letters);
  for (const [w, touch] of [[1280], [1000], [600], [390, true], [375, true], [320, true], [223, true]]) {
    await size(w, 800, 1, touch); await go(a);
    const x = await now();
    ok(`WH-name-${w}`, x.first && x.name === "@sagebrush" && (w < 281 || (phone(w) ? x.nameW >= Math.min(x.needs, 104) - 1 : !x.nameCut || (w < 361 && x.computer === 0))) && (w < 361 || x.computer >= 14) && x.inTop && x.size >= 16 && !/Opus|Claude|high/.test(x.words), `${w} px: the agent's name first and whole, its computer after it, and nothing of what it runs on`, x);
    ok(`WH-model-${w}`, x.inBox && x.before && x.oneRow && /Opus 5\.6, high/.test(x.says) && (w < 600 || /^Opus 5\.6 · high$/.test(x.line)), "…the model and its level in the message box, before Send, on its row", x);
    ok(`WH-line-${w}`, x.wrap - x.under < 20, "…and no line under the box", x);
    await go(long); const y = await now();
    ok(`WH-long-${w}`, y.first && y.name === `@${LONG}` && (w < 361 || (phone(w) ? starts(y, "hub") : y.computer >= 30)) && y.inTop, "a long name: cut where it has to be, and its computer still there", y);
    await go(bare); const z = await now();
    ok(`WH-bare-${w}`, z.first && z.name === "Elliptic curves over number fields" && (w < 361 || (phone(w) ? starts(z, "hub") : z.computer >= 30)) && z.inTop, "one without a name: its chat's title, then the computer", z);
    if (phone(w)) { await go(b); const o = await now(); ok(`WH-two-${w}`, starts(x, "hub") && starts(o, "sagebrush-dev") && o.letters !== x.letters && o.nameW >= Math.min(o.needs, 104) - 1, "two agents of one name: what is drawn of their computers tells them apart", { hub: x.letters, other: o.letters, x, o }); }
  }

  // (a name and its computer are of two sizes on one line: in some fonts that is a pixel more than the line)
  for (const w of [1280, 600]) {
    await size(w); await go(a);
    const high = await ev(`(() => { const w = document.querySelector("#who"), top = () => document.querySelector("main > .top").getBoundingClientRect().height, was = document.body.style.fontFamily, kept = [...w.childNodes], all = []; for (const f of ["", "DejaVu Sans", "Liberation Sans"]) { document.body.style.fontFamily = f; const named = top(); w.replaceChildren(); w.removeAttribute("data-named"); all.push([f, named, top()]); w.replaceChildren(...kept); w.setAttribute("data-named", ""); } document.body.style.fontFamily = was; return all; })()`);
    ok(`WH-height-${w}`, high.every(([, named, empty]) => Math.abs(named - empty) < 0.1), "the header is as high before the name is there as with it, whatever the font", high);
  }

  await size(1280); await go(a);
  ok("WH-box", await seen(`document.querySelector("#editor [data-placeholder]")?.dataset.placeholder.startsWith("Message @")`) && (await now()).hint === "Message @sagebrush on hub… Shift+Enter to send", "the empty box says it too", (await now()).hint);
  await go(bare); ok("WH-box-title", (await now()).hint === "Message “Elliptic curves over number fields” on hub… Shift+Enter to send", "…and for one without a name, its chat's title", (await now()).hint);
  await ev(`(document.querySelector('#threads .thread[data-thread="${b}"]')?.click(), true)`);
  ok("WH-two", await seen(`document.querySelector("#who").textContent.trim() === "@sagebrush on sagebrush-dev"`), "the other of the same name: its own computer", (await now()).words);
  await K.press(`document.querySelector("#who")`);
  ok("WH-menu", await seen(`/Claude Code/.test(document.querySelector("dialog.host-chat-dlg[open]")?.textContent ?? "")`), "what it runs on is in what the name opens"); await ev(`(document.querySelector("dialog[open]")?.close(), true)`);
  await K.press(`document.querySelector("#agent-opts .om-line")`);
  ok("WH-line-menu", await seen(`(() => { const m = document.querySelector(".om-menu")?.getBoundingClientRect(), l = document.querySelector("#agent-opts .om-line").getBoundingClientRect(); return !!m && m.bottom <= l.top + 1 && m.top >= 0 && m.right <= innerWidth; })()`), "the model's menu opens above it, whole"); await K.press(`document.querySelector("#agent-opts .om-line")`);
  // (a draft in the box: it's this chat's, and the other agent's box is its own)
  const [ex, ey] = await ev(`(() => { const r = document.querySelector("#editor .mb-block").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
  for (const type of ["mousePressed", "mouseReleased"]) await K.send("Input.dispatchMouseEvent", { type, x: ex, y: ey, button: "left", clickCount: 1 });
  await seen(`!!document.querySelector("#editor textarea")`, 5000); await K.send("Input.insertText", { text: "for the one on sagebrush-dev" }); await sleep(600);
  await ev(`(document.querySelector('#threads .thread[data-thread="${long}"]')?.click(), true)`);
  ok("WH-draft", await seen(`document.querySelector("#who b").textContent === "@${LONG}" && !document.querySelector("#editor").innerText.includes("sagebrush-dev")`), "another agent chosen with a draft in the box: the header is that one's, the draft stays with the first", await now());
  await ev(`(document.querySelector('#threads .thread[data-thread="${b}"]')?.click(), true)`);
  ok("WH-draft-back", await seen(`/on sagebrush-dev/.test(document.querySelector("#who").textContent) && document.querySelector("#editor").innerText.includes("for the one on sagebrush-dev")`), "…and is there again with its agent");
  // (while a turn runs: Stop and the way Send goes are there too, all on Send's row, and the model where it was)
  for (const [w, touch] of [[1280], [600], [390, true], [320, true]]) {
    await size(w, 800, 1, touch); await go(b); const at = `(() => { const r = document.querySelector("#agent-opts .om-line").getBoundingClientRect(); return Math.round(r.right); })()`, before = await ev(at);
    B.chats.send(b, { id: `m-slow-${w}`, text: "slow, please" }); await until(`!document.querySelector("#stop").hidden`, 8000); await sleep(200);
    const x = await now(), r = await ev(at), word = await ev(`getComputedStyle(document.querySelector("#agent-opts"), "::before").content`), apart = await ev(`parseFloat(getComputedStyle(document.querySelector("#agent-opts"), "::before").paddingRight)`), stop = await ev(`(() => { const s = document.querySelector("#stop").getBoundingClientRect(), n = document.querySelector("#send").getBoundingClientRect(); return s.top < n.bottom && s.bottom > n.top && s.width > 20; })()`);
    ok(`WH-running-${w}`, stop && x.oneRow && x.before && x.inBox && r === before && /Queue|Steer|Send now/.test(word) && apart >= 5, `${w} px, a turn running: Stop, the way Send goes, the model and Send on one row, and the model hasn't moved`, { stop, before, r, word, apart, x });
    await shot(`whom-running-${w}`); await until(`document.querySelector("#stop").hidden`, 15000);
  }
  if (process.env.SHOTS) {
    await size(1280, 800, 2); await go(a); await shot("whom-1280");
    await size(600, 800, 2); await go(a); await shot("whom-600"); await go(long); await shot("whom-600-long");
    await size(390, 800, 2, true); await go(a); await shot("whom-390"); await go(bare); await shot("whom-390-bare"); await go(long); await shot("whom-390-long");
    await size(1280, 800, 2); await go(bare); await shot("whom-1280-bare"); await size(223, 800, 2, true); await go(a); await shot("whom-223");
    // (a file open beside the chat)
    writeFileSync(join(K.home, "notes.md"), "# Notes\n\nThe suites that are left.\n"); await size(1440, 820, 2); await go(a);
    await ev(`([...document.querySelectorAll(".ft-row")].find((r) => /notes\\.md/.test(r.textContent)).click(), true)`); await seen(`document.body.classList.contains("has-artifact")`, 8000); await sleep(500);
    const at = await ev(`(() => { const r = document.querySelector("#editor .mb-block").getBoundingClientRect(); return [r.x + 40, r.y + r.height / 2]; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await K.send("Input.dispatchMouseEvent", { type, x: at[0], y: at[1], button: "left", clickCount: 1 });
    await seen(`!!document.querySelector("#editor textarea")`, 5000); await K.send("Input.insertText", { text: "Feature request: a search button for files" }); await sleep(600); await shot("whom-beside");
  }
});
