// How long a key takes to be seen in a host's terminal in the Agents page: from the key to the frame that shows it, at a
// prompt, through a relay 0, 30 and 100 ms away each way, in headless Chromium. Not a test: it prints a table.
//   bun web/build.ts && CHROME=google-chrome bun web/agents/bench-host-term.mjs
import { hostPage } from "./host-term-kit.mjs";

await hostPage("bench", { ms: 0 }, async (K) => {
  const { ev, sleep, far } = K, H = K.host("lab box", { origins: [] });
  await K.pair(H); await K.open();
  await ev(`(() => {
    const body = document.querySelector('#host-term .ht-body:not([hidden])'), screen = body.querySelector('.xterm-screen');
    // (how far the line reaches as it's seen: its text, or what's drawn ahead of it)
    const reach = () => {
      const row = [...body.querySelectorAll('.xterm-rows > div')].map((r) => r.textContent.replace(/\\u00a0/g, ' ').trimEnd()).filter(Boolean).at(-1) ?? '';
      const p = body.querySelector('.sb-predict');
      return Math.max(row.length, p && p.style.display !== 'none' ? Math.round((p.offsetLeft + p.offsetWidth) / (p.offsetWidth / p.children.length)) - 1 : 0);
    };
    window.start = () => { window.from = reach() + 1; window.keys = []; window.times = []; };
    // (the change is made in the frame that shows it)
    const look = () => { const r = reach(), t = performance.now(); for (let i = 0; i < window.keys.length; i++) if (window.times[i] === undefined && r >= window.from + i + 1) window.times[i] = t - window.keys[i]; };
    new MutationObserver(look).observe(screen, { childList: true, characterData: true, subtree: true, attributes: true });
    addEventListener('keydown', (e) => { if (e.key.length === 1) window.keys.push(e.timeStamp); }, true);
    return true;
  })()`);
  for (const ms of [0, 30, 100]) {
    far.ms = ms;
    await sleep(6500);
    const all = [];
    for (let l = 0; l < 4; l++) {
      await ev(`(window.start(), true)`);
      for (const c of "echohelloatheres") { await K.ch(c); await sleep(120); }
      await sleep(4 * ms + 200);
      all.push(await ev(`window.times`));
      await K.enter(); await sleep(6 * ms + 300);
    }
    if (process.env.EACH) for (const l of all) console.log(l.map((x) => x?.toFixed(0)).join(" "));
    const s = all.flat().sort((a, b) => a - b), q = (p) => s[Math.min(s.length - 1, Math.floor(s.length * p))]?.toFixed(0);
    console.log(`${String(ms).padStart(3)} ms each way: ${s.length} keys, middle ${q(0.5)} ms, 95% within ${q(0.95)} ms, slowest ${q(1)} ms; each line's first key ${all.map((l) => l[0]?.toFixed(0)).join(", ")} ms`);
  }
});
