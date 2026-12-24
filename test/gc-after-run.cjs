// Preloaded (node --expose-gc --require) by test/iterator-release.test.ts: when the program has run, collects over a few
// turns of the event loop, so that the callbacks of dead weak references run while the program's globals are still held.
let turns = 0;
process.on("beforeExit", () => {
  if (turns++ > 0) return;
  const step = () => {
    global.gc();
    if (++turns < 8) setTimeout(step, 5);
  };
  step();
});
