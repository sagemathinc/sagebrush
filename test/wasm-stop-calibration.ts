// The Stop-latency tests on the production engine module (qpoly-scale-wasm,
// qpoly-divrem-wasm) need one call long enough that a Stop at a quarter or
// half of it is tested, not outrun by the call's own end. A fixed shape gets
// faster with the hardware, so each shape grows, a step at a time, until a
// calibration run is long enough; the engine's caps bound the growth. A shape
// that is still too short at its caps is skipped: the native Stop tests pin
// the engine's poll cadence whatever the hardware.

/** The engine module's request cap for these ops (1 << 24 bytes), less room for the JSON. */
export const REQUEST_BYTES = (1 << 24) - (64 << 10);

export interface Calibrated {
  req: string;
  out: string;
  ms: number;
  /** at least the minimum: a Stop can be tested */
  long: boolean;
}

/** Grow make(step) (step 0, 1, ...; null: past the request cap) until one run
 * is at least minMs. Step 0's result is returned whatever it is (the caller
 * checks it); a later refusal (the engine's caps) ends the growth at the last
 * accepted shape. */
export function calibrate(make: (step: number) => string | null, run: (req: string) => { out: string; ms: number }, minMs: number, maxSteps = 16): Calibrated {
  let best: Calibrated | null = null;
  for (let step = 0; step < maxSteps; step++) {
    const req = make(step);
    if (req === null || req.length > REQUEST_BYTES) break;
    const { out, ms } = run(req);
    if (best !== null && !out.startsWith('{"ok"')) break;
    best = { req, out, ms, long: ms >= minMs };
    if (best.long || !out.startsWith('{"ok"')) break;
  }
  if (best === null) throw new Error("the first shape is past the request cap");
  return best;
}

/** n grown by 1.25 per step. */
export const grown = (n: number, step: number) => Math.round(n * 1.25 ** step);
