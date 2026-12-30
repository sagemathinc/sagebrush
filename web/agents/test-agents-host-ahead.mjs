// ci: web-hosts.1 order=60 runner=bun chrome
// What's typed in a far host's terminal in the Agents page is shown before its echo is back (web/term/predict.ts), in
// headless Chromium with a real shell through a relay 150 ms away each way: at a prompt where the echo was seen, and only
// there; a wrong guess goes without a trace; never a password, whether the host says so or not; not in a full-screen
// program, not in the middle of a line; nothing at all when the host is near.
//   bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-ahead.mjs
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { VerbTable } from "../../host/src/verbs.ts";
import { hostPage } from "./host-term-kit.mjs";

// (a host from before it could say that typing isn't shown: with `mute`)
let mute = false;
const register = VerbTable.prototype.register;
VerbTable.prototype.register = function (v) {
  if (!/^term\.(input|open|attach)$/.test(v.name)) return register.call(this, v);
  register.call(this, { ...v, handler: async (p, c) => {
    const notify = c.conn.notify;
    const r = await v.handler(p, { ...c, conn: Object.create(c.conn, { notify: { value: (m, q) => (mute && m === "term.hidden") || notify(m, q) } }) });
    if (mute && r) delete r.hidden;
    return r;
  } });
};

await hostPage("host-ahead page", { ms: 150 }, async (K) => {
  const { ok, ev, seen, sleep, ch, enter, back, screen, has, line, home, far, send } = K, H = K.host("lab box", { origins: [] });
  await K.pair(H); await K.open();
  const body = `document.querySelector('#host-term .ht-body:not([hidden])')`;
  // (what's drawn ahead now, without the caret; and everything that was, as it changed)
  const ahead = () => ev(`(() => { const p = ${body}.querySelector('.sb-predict'); return p && p.style.display !== 'none' ? p.textContent.trimEnd() : ''; })()`);
  await ev(`(() => { window.drawn = []; const p = ${body}.querySelector('.sb-predict'); new MutationObserver(() => { if (p.style.display !== 'none') window.drawn.push(p.textContent.trimEnd()); }).observe(p, { childList: true, attributes: true, subtree: true }); return true; })()`);
  const drawn = async () => { const d = await ev(`window.drawn`); await ev(`(window.drawn = [], true)`); return d; };
  const row = async () => (await screen()).trimEnd().split("\n").at(-1);
  const keys = async (s) => { for (const c of s) await ch(c); };
  // (some round trips first, so that how far it is is known: the terminal takes the window's size)
  const measured = async () => { for (const width of [1200, 1300, 1400]) { await send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false }); await sleep(700); } };
  await measured();

  // ---- a prompt: the first character waits for its echo, the next ones don't
  await drawn();
  await ch("a");
  await sleep(60);
  ok("HA-first", (await ahead()) === "" && !/a/.test(await row()), "the first character at a prompt waits for its echo: it isn't known yet whether there is one", [await ahead(), await row()]);
  ok("HA-echo", await has(/^\$ a$/m, 3000), "…which comes");
  await keys("bcd");
  ok("HA-ahead", (await ahead()) === "bcd" && !/ab/.test(await row()), "the next ones are shown at once, before the host has them", [await ahead(), await row()]);
  ok("HA-under", await ev(`[...${body}.querySelectorAll('.sb-predict span')].slice(0, 3).every((s) => /underline/.test(s.style.textDecoration))`), "…underlined, as the host is far");
  await back();
  ok("HA-back", (await ahead()) === "bc", "…and a backspace takes one away at once", await ahead());
  ok("HA-there", await has(/^\$ abc$/m, 3000) && await seen(`${body}.querySelector('.sb-predict').style.display === 'none'`, 3000) && (await row()) === "$ abc", "…then they're the host's own, and nothing is drawn over them", [await ahead(), await row()]);
  await back(); await back();
  ok("HA-back-real", (await ahead()).trim() === "" && await ev(`${body}.querySelector('.sb-predict').style.display !== 'none'`), "a backspace over what the host has shows at once too");
  ok("HA-back-there", await has(/^\$ a$/m, 3000), "…and so does the host", await row());
  await back(); await back(); await back();
  await sleep(900);
  ok("HA-prompt", (await row()) === "$", "backspaces past what was typed never take the prompt away", await row());

  // ---- the same prompt again: from the first character
  await line("true"); await sleep(900); await drawn();
  await keys("ls");
  ok("HA-again", (await ahead()) === "ls", "at the same prompt again, the first character is shown at once", await ahead());
  await back(); await back(); await sleep(900);

  // ---- a password: never
  // (joined again, for what the host says as it's joined)
  const rejoin = async () => { far.cut(); await sleep(3000); await has(/^\$/m, 15000); await measured(); };
  for (const m of [false, true]) {
    mute = m; if (m) await rejoin();
    const say = m ? "a host that doesn't say so" : "the host says so";
    await line(`printf '%s' '$ '; stty -echo; read p; stty echo; echo; echo got=$p.`);
    await sleep(1000); await drawn();
    if (!m) {
      await keys("secret"); await sleep(1200);
      const d = await drawn();
      ok("HA-password", d.length === 0, `a password (${say}): nothing of it is ever drawn, at a prompt just like the shell's too`, d);
    } else {
      await keys("sec"); await sleep(1500); await keys("ret"); await sleep(900);
      const d = await drawn();
      ok("HA-password-old", d.length === 0 && (await ahead()) === "", `a password (${say}): nothing of it either, as such a host's prompts aren't trusted`, d);
    }
    await enter();
    ok(`HA-typed${m ? "-old" : ""}`, await has(/^got=secret\.$/m, 3000), "…and it was typed", await screen());
    await line("clear"); await sleep(900);
  }
  await line(`printf 'Password: '; stty -echo; read p; stty echo; echo; echo got=$p.`);
  await sleep(1000); await drawn(); await keys("hunter"); await sleep(1500);
  const other = await drawn();
  ok("HA-password-other", other.length === 0, "…and at a prompt of its own, nothing at all, whatever the host says", other);
  await enter(); await sleep(700); mute = false;
  await rejoin();
  // (one that ended while the page was away)
  await line(`clear; stty -echo; sleep 3; stty echo; echo do''ne`); await sleep(1200);
  far.hold(true); far.cut(); await sleep(3500); far.hold(false);
  await has(/^done$/m, 20000); await sleep(1200);
  await keys("l"); await sleep(900); await keys("s"); await sleep(60);
  ok("HA-password-away", (await ahead()) === "s", "a password's prompt that ended while the page was away: typing is shown ahead again", [await ahead(), await row()]);
  await back(); await back(); await sleep(900);

  // ---- wrong guesses
  writeFileSync(join(home, "upper.sh"), `printf '$ '; stty raw -echo; while :; do c=$(dd bs=1 count=1 2>/dev/null); [ "$c" = q ] && break; printf '%s' "$c" | tr a-z A-Z; done; stty sane; echo; echo o''ver\n`);
  await line("clear; sh ~/upper.sh".replace("~", home)); await sleep(900); await drawn();
  await keys("wxy");
  await sleep(1200);
  ok("HA-wrong", (await row()) === "$ WXY" && (await ahead()) === "", "a program that shows something else than what's typed: the guess goes, and the line is the program's", [await row(), await ahead()]);
  await ch("q"); await has(/^over/m, 3000); await sleep(500);

  // ---- in the middle of a line, and in a full-screen program
  await line("clear; bash --norc --noprofile"); await sleep(1200);
  await line("PS1='$ '"); await sleep(900);
  await line("clear"); await sleep(900);
  await keys("abc"); await sleep(900); await drawn();
  await K.key("ArrowLeft", "ArrowLeft", 37); await sleep(900);
  await keys("x"); await sleep(60);
  ok("HA-middle", (await drawn()).length === 0, "in the middle of a line nothing is guessed", await ahead());
  ok("HA-middle-there", await has(/^\$ abxc$/m, 3000), "…and it's typed", await row());
  await K.ctrl("c"); await sleep(700);
  await keys("ec"); await sleep(700); await drawn(); await keys("ho");
  ok("HA-bash", (await ahead()).endsWith("ho"), "a shell that edits its own line: the same", await ahead());
  await K.type(" pas''ted"); await enter();
  ok("HA-fast", await has(/^pasted$/m, 3000), "…all of it in order, with a paste and an Enter right after", await screen());
  await sleep(500);
  await line(`printf '\\033[?1049h$ '; stty raw; cat | head -c 9 > /dev/null; stty sane; printf '\\033[?1049l'`);
  await sleep(1000); await drawn(); await keys("abc"); await sleep(1000); await keys("def"); await sleep(60);
  ok("HA-full", (await drawn()).length === 0, "in a full-screen program nothing is guessed", await drawn());
  await keys("ghi"); await sleep(900);

  // ---- near: nothing
  await K.ctrl("c"); await line("clear");
  far.ms = 2; await sleep(700);
  // (until the page has measured it: a busy machine is further away)
  await keys("nnnnnn");
  for (let still = 0, t = Date.now(); still < 4 && Date.now() - t < 30000;) { await sleep(300); await drawn(); await ch("n"); await sleep(100); still = (await drawn()).length ? 0 : still + 1; }
  await sleep(500); await drawn();
  await keys("near"); await sleep(300);
  const near = await drawn();
  ok("HA-near", near.length === 0 && await has(/nnnnnnnnnnear$/m, 2000), "a host that's near: nothing is drawn ahead of it", [near, await row()]);
});
