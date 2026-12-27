// ci: web-hosts.1 order=69 runner=bun chrome
// An agent whose turn ended without an answer, as the person sees it, in headless Chrome with two hosts: its row in the
// list, its project's window, Activity and its tip say why, until it's set going again; "Go on" under the error in its
// chat; an agent the provider's filter stopped twice is among those that wait for the person; and one whose provider
// refuses every message says so, with "Clear context and go on".
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-turn-ended.mjs
import { rig, until } from "./projects-kit.mjs";

await rig("agents-turn-ended", async (K) => {
  const { ok, P, H1, H2, seen } = K, js = JSON.stringify;
  const relay = K.chat(H1, "Relay tests"), docs = K.chat(H1, "The manual"), far = K.chat(H2, "Upgrade the kernels");
  // (nothing goes on by itself till the end: TE-again)
  for (const H of [H1, H2]) H.chats.times.waits = [];
  let n = 0;
  const say = async (H, chat, text) => { const ends = () => H.chats.endsOf(chat).length, k = ends(); H.chats.send(chat, { id: `p${++n}`, text }); await until(() => ends() > k && !H.chats.isRunning(chat), 15_000); };
  const texts = (H, chat, author) => H.chats.get(chat).after(0, 100_000).filter((e) => e.method === "chat.message" && e.params.author === author).map((e) => e.params.text);
  await K.pair(H1); await K.pair(H2);
  const S = await K.project("Sagebrush");
  H1.messages.setAgent(relay, { handle: "relay-tests", tags: [S] }); H2.messages.setAgent(far, { handle: "kernels", tags: [S] });
  await K.has("Sagebrush", ["Relay tests", "Upgrade the kernels"]);
  const D = `document.querySelector("dialog.project-page[open]")`, row = (id) => `document.querySelector(${js(K.row(id))})`, mark = (id) => `(${row(id)}?.querySelector(".tstop")?.title ?? "")`, words = (id) => `(${row(id)}?.querySelector(".tstopped")?.textContent ?? "")`;
  const shown = (id) => P.ev(`(${row(id)}.click(), true)`), last = `[...document.querySelectorAll("#log .turn")].at(-1)`, buttons = `[...(${last}?.querySelectorAll("button.retry") ?? [])].map((b) => b.textContent).join()`;
  const click = async (sel) => { const p = await K.at(sel); await K.mouse("mousePressed", p); await K.mouse("mouseReleased", p); };

  // ---- a passing fault, on the other host, in a chat nobody looks at
  await shown(docs); await say(H2, far, "do:step,overloaded Rebuild them");
  ok(await seen(`${mark(far)} === "Stopped: the provider was overloaded" && ${words(far)} === "overloaded"`), "TE-row: its row in the list says that it stopped, and why", await P.ev(`${row(far)}.outerHTML`));
  ok(await P.ev(`${mark(docs)} === "" && ${mark(relay)} === ""`), "…and no other's");
  await P.ev(`(document.querySelector('${K.sec(S)} .thost-name').click(), true)`);
  const line = (id) => `(${D}?.querySelector('.pp-row[data-agent="${id}"]')?.textContent ?? "")`;
  ok(await seen(`/stopped: the provider was overloaded, /.test(${line(far)}) && /“.*verloaded.*”/.test(${line(far)}) && !!${D}.querySelector(".pp-stop") && / · 1 stopped/.test(${D}.innerText)`), "TE-project: in its project's window too, with what the provider said, and how many are", await P.ev(line(far)));
  ok(await P.ev(`${row(far)}.title.includes("stopped: the provider was overloaded") && /idle|not started/.test(${line(relay)})`), "…the same in the row's tip; an agent that is well stays as it was");
  await K.shot("te-project"); await P.ev(`(${D}.close(), true)`);
  const side = `[...document.querySelectorAll("button")].find((b) => /^Activity: /.test(b.title))`;
  ok(await seen(`/\\b1 stopped\\b/.test(${side}?.title ?? "")`), "TE-activity: Activity's button counts it", await P.ev(`${side}?.title`));
  await P.ev(`(${side}.click(), true)`);
  ok(await seen(`/^Upgrade the kernelsStopped: the provider was overloaded, .*, on big-serverOpen$/.test(document.querySelector('[data-stopped="${far}"]')?.textContent ?? "")`), "…its window lists it", await P.ev(`document.querySelector('[data-stopped="${far}"]')?.textContent`));
  await K.shot("te-activity");
  await P.ev(`(document.querySelector('[data-stopped="${far}"] button').click(), true)`);
  ok(await seen(`${row(far)}.classList.contains("on") && ${buttons} === "Go on"`), "TE-goon: …and opens its chat, where Go on is under the error, and no Retry beside it", await P.ev(buttons));
  await K.shot("te-chat");
  await click(`#log [data-go-on]`);
  ok(await until(() => texts(H2, far, "person").at(-1) === "Go on. Your last turn was cut short.", 5000) && await seen(`${mark(far)} === "" && ${words(far)} === "" && !document.querySelector('[data-stopped]')`), "…pressed: the agent is asked to go on, and nothing says stopped any more", texts(H2, far, "person"));

  // ---- the provider's filter
  await say(H1, relay, "do:step,filter Test the relay");
  ok(await seen(`${mark(relay)} === "Stopped: flagged by the provider"`) && !(await P.ev(`!!document.querySelector("#threads .asks-h")`)), "TE-filter: flagged once: its row says so");
  await shown(relay);
  ok(await seen(`/flagged|Usage Policy/.test(${last}?.innerText ?? "") && ${buttons} === "Clear context and go on,Retry" && /^The provider's filter stopped this\\./.test(${last}.querySelector(".turn-stuck").innerText) && !${last}.querySelector(".turn-stuck input").checked`), "…nothing offers to go on as if nothing was; Retry, or its context cleared", await P.ev(buttons));
  await shown(docs); await say(H1, relay, "do:step,filter Once more");
  const inbox = `(document.querySelector('#threads .asks-row[data-asks="${relay}"]')?.textContent ?? "")`;
  ok(await seen(`/^The provider's filter stopped it twice in a row\\. Look at its chat\\./.test(${inbox}) && document.querySelector("#threads .asks-n").textContent === "1"`), "TE-twice: twice in a row: it's among those that wait for the person", await P.ev(inbox));
  await K.shot("te-twice");
  await say(H1, relay, "do:filter a hello of mine");
  await seen(`!!${mark(relay)} && !!document.querySelector('#threads .asks-row')`); await P.ev(`(document.querySelector('#threads .asks-row').click(), true)`);
  const stuck = `${last}?.querySelector(".turn-stuck")`;
  ok(await seen(`/^Something earlier in this chat sets off the provider's filter, so it will refuse every message\\./.test(${stuck}?.innerText ?? "") && ${buttons} === "Clear context and go on" && !${stuck}.querySelector("input").checked`), "TE-stuck: refused at once: every message will be, said in the chat, with the one way on; no Retry", await P.ev(`${last}?.innerText`));
  await K.shot("te-stuck");
  await P.ev(`(document.querySelector("[data-afresh]").click(), true)`); await new Promise((r) => setTimeout(r, 500));
  ok(!texts(H1, relay, "host").length, "…only by the person's own press");
  await click(`#log [data-afresh]`);
  ok(await until(() => texts(H1, relay, "host").length === 1, 5000) && /You're @relay-tests, in project "?Sagebrush"?\./.test(texts(H1, relay, "host")[0]) && !/a hello of mine/.test(texts(H1, relay, "host")[0]), "TE-afresh: pressed: its context is cleared, and it's told who it is, without what was refused", texts(H1, relay, "host"));
  ok(await seen(`${mark(relay)} === "" && !document.querySelector("#threads .asks-h") && /Test the relay[^]*Context cleared[^]*Its host told it/.test(document.querySelector("#log").innerText) && /Its host told it to start afresh and go on/.test(document.querySelector("#log").innerText) && /Test the relay/.test(document.querySelector("#log").innerText)`), "…nothing says stopped any more, and all that was said is still there", await P.ev(`document.querySelector("#log").innerText.slice(-600)`));
  H1.chats.set(relay, { goBack: false }); // (else it goes back by itself: TE-back)
  await say(H1, relay, "do:filter one"); await say(H1, relay, "do:filter two of mine");
  ok(await seen(`!!${stuck}`), "…refused at once twice, again so");
  await click(`#log .turn-stuck summary`); await click(`#log .turn-stuck label input`); await click(`#log .turn-stuck [data-afresh]`);
  ok(await until(() => texts(H1, relay, "host").length === 2, 5000) && /^> do:filter two of mine$/m.test(texts(H1, relay, "host")[1]), "…ticked: with the message that was refused, as it was", texts(H1, relay, "host")[1]);

  // ---- one that did something before: its agent goes back to that
  { const notes = K.chat(H1, "Field notes"), entry = `(document.querySelector("#log")?.innerText ?? "")`;
    await say(H1, notes, "remember pear"); await say(H1, notes, "poison the well of examples"); await seen(`!!${row(notes)}`); await shown(notes);
    ok(await seen(`${stuck}?.querySelector("[data-go-back]")?.textContent === "Go back to before this" && /The agent forgets what came after\\. The chat stays here for you, and files stay as they are\\./.test(${stuck}.innerText) && !${stuck}.querySelector("details").open && !${stuck}.querySelector("[data-afresh]").checkVisibility()`), "TE-back: flagged once, in a chat that went well before: going back is the first way, clearing is behind a line", await P.ev(`${stuck}?.innerText`));
    await K.shot("te-back"); await click(`#log .turn-stuck summary`);
    ok(await seen(`${stuck}.querySelector("[data-afresh]").checkVisibility()`), "…which opens"); await click(`#log .turn-stuck summary`);
    await P.ev(`(document.querySelector("[data-go-back]").click(), true)`); await new Promise((r) => setTimeout(r, 500));
    ok(!H1.chats.get(notes).after(0, 1e6).some((e) => e.method === "chat.back"), "…only by the person's own press");
    await click(`#log [data-go-back]`);
    ok(await seen(`/poison the well[^]*The agent's context is back to \\d+:\\d\\d [AP]M: it doesn't know what came after\\. Files are as they were left\\./.test(${entry}) && !${stuck} && ${mark(notes)} === ""`), "TE-back-done: pressed: a line says to when, all that was said is still there, and nothing asks for anything", await P.ev(entry));
    await say(H1, notes, "what fruit"); ok(await seen(`/what fruit: pear/.test(${last}?.innerText ?? "") && !/its context|From this host/.test(${last}.innerText)`), "…and its agent goes on from there", await P.ev(`${last}?.innerText`));
    await K.shot("te-back-done");
    await say(H1, notes, "poison the second well"); await say(H1, notes, "And the tables?");
    ok(await seen(`/Refused twice in a row\\. The agent's context is back to /.test(${entry}) && ${mark(notes)} === ""`), "TE-back-auto: flagged twice in a row: it went back by itself, and the chat says so", await P.ev(entry));
    await K.shot("te-back-auto"); await K.size(390, 844, true); await K.shot("te-back-phone"); await K.size(1280, 900);
    const pick = `document.querySelector('dialog.host-chat-dlg[open] [data-k="After 2 refusals"]')`; await click("#who");
    ok(await seen(`${pick}?.value === "1" && ${pick}.selectedOptions[0].textContent === "Go back to before them"`), "TE-back-set: that it does is among its settings, on", await P.ev(`document.querySelector("dialog.host-chat-dlg")?.innerText`));
    await K.shot("te-back-set"); await P.ev(`(${pick}.value = "", ${pick}.dispatchEvent(new Event("change", { bubbles: true })), true)`); await click("dialog.host-chat-dlg .primary");
    ok(await until(() => H1.chats.list().find((c) => c.id === notes).goBack === false, 5000), "…turned off there");
    await say(H1, notes, "poison the third well"); await say(H1, notes, "And now?");
    ok(await seen(`/^Something earlier in this chat/.test(${stuck}?.innerText ?? "") && !!${stuck}.querySelector("[data-go-back]")`) && H1.chats.get(notes).after(0, 1e6).filter((e) => e.method === "chat.back").length === 2, "…then it stays, and the person can still have it go back", await P.ev(`${stuck}?.innerText`));
    await K.shot("te-back-off"); await shown(relay);
  }

  // ---- a chat too long for its model
  await say(H1, relay, "do:full the long log");
  ok(await seen(`${mark(relay)} === "Stopped: the chat is too long for its model" && ${words(relay)} === "too long" && /^This chat has become too long for its agent's model\\./.test(${stuck}?.innerText ?? "") && ${stuck}.querySelector("input").checked && ${buttons} === "Clear context and go on,Retry"`), "TE-full: a chat too long for its model: said, with the same way on, its last message with it", await P.ev(`${last}?.innerText`));
  await K.shot("te-full");
  await click(`#log [data-afresh]`);
  ok(await until(() => texts(H1, relay, "host").length === 3, 5000) && /this chat had become too long for your model/.test(texts(H1, relay, "host")[2]) && /^> do:full the long log$/m.test(texts(H1, relay, "host")[2]), "…pressed: cleared, and that message given again", texts(H1, relay, "host")[2]);

  // ---- a host that isn't connected; the person's own Stop
  await say(H2, far, "do:network Fetch them"); ok(await seen(`${mark(far)} === "Stopped: couldn't reach the provider"`), "TE-kinds: another reason, in its words", await P.ev(mark(far)));
  H1.chats.send(docs, { id: "slow", text: "slower Write it" }); await until(() => H1.chats.isRunning(docs)); H1.chats.interrupt(docs); await until(() => !H1.chats.isRunning(docs));
  await new Promise((r) => setTimeout(r, 600));
  ok(await P.ev(`${mark(docs)} === ""`), "TE-stop: one the person stopped isn't marked");

  // ---- one that goes on by itself: said, and nothing to do
  H2.chats.times.waits = [3_600_000]; await shown(far); await say(H2, far, "do:step,overloaded Fetch more");
  const again = `(${row(far)}?.querySelector(".tagain")?.textContent ?? "")`, turn = `(${last}?.innerText ?? "")`;
  ok(await seen(`/^goes on (?:on .*)?at \\d/.test(${again}) && ${mark(far)} === "" && /Stopped: the provider was overloaded\\. It goes on by itself (?:on .*)?at \\d/.test(${row(far)}.querySelector(".tagain").title)`), "TE-again: a turn that goes on by itself: its row says when, with no mark", await P.ev(`${row(far)}.outerHTML`));
  ok(await seen(`/It goes on by itself (?:on .*)?at \\d[^.]*\\./.test(${turn}) && ${buttons} === "Go on now,Don't go on"`), "…its chat too, with Go on now and Don't go on", await P.ev(`${turn} + ${buttons}`)); await K.shot("te-again");
  { // (beside a long name the name is cut, not the time; wide and on a phone)
    const was = H2.chats.get?.(far)?.title, name = "A very long name for a chat, longer than any row of the list";
    H2.chats.set(far, { title: name }); const cut = `(() => { const r = ${row(far)}, a = r?.querySelector(".tagain"), n = r?.querySelector(".tname"); return n?.textContent === ${JSON.stringify(name)} && a.scrollWidth <= a.clientWidth && a.getBoundingClientRect().right <= r.getBoundingClientRect().right && n.scrollWidth > n.clientWidth && n.clientWidth >= 40; })()`;
    const wide = await seen(cut); await K.shot("te-again-long"); await K.size(390, 844, true); await P.ev(`(document.querySelector("nav.side")?.getBoundingClientRect().right > 0 || document.querySelector("button[title^='Show or hide the chats']")?.click(), true)`);
    const phone = await seen(cut); await K.shot("te-again-phone"); ok(wide && phone, "TE-again-long: beside a long name the time is whole", await P.ev(`${row(far)}.innerText`));
    await P.ev(`(document.querySelector("button[title^='Show or hide the chats']")?.click(), true)`); await K.size(1280, 900); if (was) H2.chats.set(far, { title: was }); await shown(far);
  }
  await click(`#log [data-dont]`);
  ok(await until(() => !H2.chats.goesOnAt(far), 5000) && await seen(`${again} === "" && !/goes on by itself/.test(${turn}) && !${buttons}.includes("Don't")`), "…pressed: it doesn't", await P.ev(`${turn} + ${buttons}`));
  H2.chats.times.waits = [900]; await say(H2, far, "do:overloaded Once more"); await until(() => H2.chats.endsOf(far).at(-1).kind && !H2.chats.goesOnAt(far), 8000);
  ok(await seen(`document.querySelector("#log").innerText.includes("Went on by itself, after its turn was cut short: the provider was overloaded") && !document.querySelector("#log").innerText.includes("Lines that begin with")`), "…and when it did, one line in the chat says so");

  // ---- its host offline: nothing can be done about it now, so its mark asks for nothing
  H2.chats.times.waits = []; await say(H2, far, "do:odd The last"); await seen(`${mark(far)} === "Stopped: an error"`); const colour = `getComputedStyle(${row(far)}.querySelector(".tstop")).backgroundColor`, was = await P.ev(colour);
  await K.stop(H2); ok(await seen(`${row(far)}?.querySelector(".tstop.off") && ${colour} !== ${js(was)}`, 20_000), "TE-off: its host is offline: the mark is grey", [was, await P.ev(colour)]); await K.shot("te-off");
});
