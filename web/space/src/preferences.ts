// These preferences also work for the current visit when storage is unavailable.
function read(key: string) {
  try { return localStorage.getItem("space3d:" + key); } catch { return null; }
}
function save(key: string, value: string) {
  try { localStorage.setItem("space3d:" + key, value); } catch {}
}

// Budget by the time between displayed frames, including browser and GPU work.
// Drop a step quickly, but require sustained headroom before trying a step up.
// Auto also goes flat (Low's flat colours and no glow) when even the lowest resolution stays under 30 fps for 3 s,
// and leaves flat only after 6 s at 55 fps or more, so it never flips back and forth. `changed` hears each switch.
// (mean frame times, in ms, at 55 and 30 fps; 55's with 0.05 ms to spare, as browsers round frame timestamps (to
//  0.1 ms or coarser), so a steady 55 fps can average a little over 1000/55 across a window)
const FPS55 = 1000 / 55 + 0.05, FPS30 = 1000 / 30;
export function qualityControl(select: HTMLSelectElement, renderer, changed: () => void = () => {}) {
  const saved = read("quality");
  select.value = saved === "high" || saved === "low" ? saved : "auto";
  let level = 2, elapsed = 0, frames = 0, stable = 0, headroom = 0, slow = 0, flat = false;
  const autoOption = select.querySelector<HTMLOptionElement>('option[value="auto"]');
  function setFlat(on: boolean) {
    if (flat === on) return;
    flat = on;
    if (autoOption) autoOption.textContent = on ? "Auto (low)" : "Auto";
    changed();
  }
  function apply() {
    elapsed = frames = stable = headroom = 0;
    const ratio = Math.min(devicePixelRatio, [0.7, 1, 1.4, 2][level]);
    if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio);
  }
  function reset() {
    level = select.value === "low" ? 0 : select.value === "high" ? 3 : 2;
    slow = 0;
    setFlat(false);
    apply();
  }
  reset();
  select.onchange = () => { save("quality", select.value); reset(); };
  const tick = (ms: number) => {
    if (select.value !== "auto" || document.hidden || ms <= 0 || ms > 500) return;
    frames++;
    elapsed += ms;
    if (elapsed < 750) return;
    const mean = elapsed / frames;
    // (stable: room to raise the resolution (above ~58 fps); headroom: 55 fps or better, enough to bring patterns
    //  back; slow: under 30 fps at the lowest resolution, which goes flat after 3 s)
    stable = mean < 17.1 ? stable + elapsed : 0;
    headroom = mean <= FPS55 ? headroom + elapsed : 0;
    slow = level === 0 && mean > FPS30 ? slow + elapsed : 0;
    if (!flat && slow >= 3000) { setFlat(true); stable = headroom = 0; }
    else if (flat && headroom > 6000) { setFlat(false); stable = headroom = 0; }
    else if (mean > 18 && level > 0) { level--; apply(); }
    else if (!flat && stable > 6000 && level < 2 && renderer.getPixelRatio() < devicePixelRatio) { level++; apply(); }
    elapsed = frames = 0;
  };
  // (whether Auto has gone flat for speed: Low's look without choosing Low)
  tick.flat = () => flat;
  return tick;
}

// A quiet open fifth with a slow beat between the two upper voices. Even with
// sound remembered, wait for a gesture in this viewer before making a context.
export function soundControl(button: HTMLButtonElement) {
  let enabled = read("sound") === "on";
  let ctx: AudioContext | undefined;
  function label() {
    button.setAttribute("aria-pressed", String(enabled));
    button.textContent = enabled ? "Sound on" : "Sound off";
  }
  label();
  if (!window.AudioContext) { button.disabled = true; button.textContent = "No audio"; return () => {}; }

  function start() {
    if (!enabled || document.hidden) return;
    if (!ctx) {
      ctx = new AudioContext();
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.gain.setTargetAtTime(0.012, ctx.currentTime, 0.65);
      gain.connect(ctx.destination);
      for (const hz of [146.83, 220, 293.66, 293.84]) {
        const voice = ctx.createOscillator();
        voice.frequency.value = hz;
        voice.connect(gain);
        voice.start();
      }
    }
    if (ctx.state === "suspended") void ctx.resume();
  }
  function tick(hz = 660) {
    if (!ctx || !enabled || document.hidden) return;
    const t = ctx.currentTime, voice = ctx.createOscillator(), gain = ctx.createGain();
    voice.frequency.setValueAtTime(hz, t).exponentialRampToValueAtTime(hz / 2, t + 0.065);
    gain.gain.setValueAtTime(0, t).linearRampToValueAtTime(0.045, t + 0.004).exponentialRampToValueAtTime(0.0001, t + 0.085);
    voice.connect(gain).connect(ctx.destination);
    voice.start(t);
    voice.stop(t + 0.09);
  }
  button.onclick = () => {
    enabled = !enabled;
    save("sound", enabled ? "on" : "off");
    label();
    if (enabled) start();
    else { void ctx?.close(); ctx = undefined; }
  };
  addEventListener("pointerup", start, true);
  addEventListener("keydown", start, true);
  addEventListener("click", (ev) => { if ((ev.target as Element).closest("button")) tick(); });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) void ctx?.suspend();
    else if (ctx) start();
  });
  return tick;
}
