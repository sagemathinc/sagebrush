// A step's deadline that the step itself may extend while it runs: the fuzz picks its action inside the step, so a
// purge (whose deletion is paged, #43) asks for a longer one once it knows.  within() resets the deadline and only
// then starts the action, so an extension made before the action's first await holds (LIMIT-46-REV-D-1).

export function stepDeadline(defaultMs) {
  let ms = defaultMs;
  return {
    /** The current step's deadline becomes n ms, counted from the step's start. */
    extend(n) {
      ms = n;
    },
    get ms() {
      return ms;
    },
    /** make() started under the deadline: its value, or throws "deadline: <what> over <ms> ms". */
    within(make, what) {
      ms = defaultMs;
      const t0 = Date.now();
      let p;
      try {
        p = Promise.resolve(make());
      } catch (e) {
        p = Promise.reject(e);
      }
      let settled = false;
      p.then(() => (settled = true), () => (settled = true));
      return Promise.race([
        p,
        new Promise((_, rej) => {
          const tick = () => {
            if (settled) return;
            const left = ms - (Date.now() - t0);
            if (left <= 0) rej(new Error(`deadline: ${what} over ${ms} ms`));
            else setTimeout(tick, Math.min(250, left));
          };
          tick();
        }),
      ]);
    },
  };
}
