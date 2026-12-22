// ci: web-runner order=481 runner=bun
// The file sidebar never draws an older list over a newer one (web/workspace/serial-refresh.ts, which browser.ts's
// refresh is). Its refresh reads the workspace's list and draws it; two refreshes at once (a change while one reads)
// could answer out of order, and the older list, answered last, was drawn: a file just made missing from the sidebar
// until the next change (CI's test-workspace-browser "the default sidebar (272 px)…: null", twice in a day).
// Here the refresh's own code, on a list() that reads the files at once and answers only when this test says, and a
// draw that records what it was given, with no browser and no clock: the helper's own rules. The sidebar's wiring of
// it (the watch callback, the public refresh()) stays in test-browser-refresh-order.mjs, deterministic. Waits are on
// the event loop going quiet, never on time.
//   bun web/workspace/test-refresh-serial.mjs
import { serialRefresh } from "./serial-refresh.ts";

let failures = 0, checks = 0;
const check = (ok, what) => { checks++; if (!ok) { failures++; console.log("FAIL " + what); } else console.log("ok   " + what); };
const J = JSON.stringify;
// (one macrotask turn: every microtask queued before it has run)
const turn = () => new Promise((r) => setTimeout(r, 0));

/** The sidebar's refresh over a fake workspace: `files` as the workspace has them, `calls` every list() read. */
function sidebar() {
  const s = { files: [], calls: [], drawn: [], hold: false, armGap: false, gapDone: null };
  const list = () => {
    const read = s.files.slice(), c = { read };
    s.calls.push(c);
    return s.hold ? new Promise((r) => { c.answer = () => { c.answered = true; r(read); }; }) : Promise.resolve(read);
  };
  // (refreshOnce: read the list, draw it; then the host's current(), read at the end of each draw: armed, it asks for
  // one more refresh two microtasks later, the step between the last read of whether to read again and the refresh's
  // end (#1805))
  const once = async () => {
    s.drawn = (await list()).slice().sort();
    if (s.armGap) {
      s.armGap = false;
      queueMicrotask(() => queueMicrotask(() => { s.files.push("/gap.ipynb"); s.gapDone = s.refresh().then(() => s.drawn.slice()); }));
    }
  };
  s.refresh = serialRefresh(once);
  return s;
}

/** Answers every waiting list call, the newest first, until none waits for three quiet turns (an older one answered
 *  after a newer one, if two ever wait at once). */
async function answerAll(s) {
  for (let quiet = 0, rounds = 0; quiet < 3; rounds++) {
    if (rounds > 10_000) throw new Error("list calls still waiting after 10000 rounds of answering");
    const open = s.calls.flatMap((c, i) => (c.answer && !c.answered ? [i] : []));
    if (!open.length) { quiet++; await turn(); continue; }
    quiet = 0;
    for (const i of open.reverse()) { s.calls[i].answer(); await turn(); }
  }
}

// ---- two files made while a refresh reads: the sidebar ends with both, whatever order the lists answer in
{
  const s = sidebar();
  await s.refresh();
  const from = s.calls.length;
  s.hold = true;
  s.files.push("/x.ipynb");
  const r1 = s.refresh(); // (the change's refresh: its list reads x and waits)
  s.files.push("/y.ipynb");
  const r2 = s.refresh(); // (y made while it reads: a refresh asked for)
  await answerAll(s);
  await Promise.all([r1, r2]);
  const read = s.calls.slice(from).map((c) => c.read);
  check(read.some((r) => r.length === 1) && read.some((r) => r.length === 2), "the control: one list read before y was made, one after: " + J(read));
  check(J(s.drawn) === J(["/x.ipynb", "/y.ipynb"]), "after every list answered, the newest last or not, the sidebar shows both files: " + J({ rows: s.drawn, read }));

  // a caller's refresh while another runs: its promise ends with what was there at its call drawn
  const p1 = s.refresh();
  s.files.push("/z.ipynb");
  const p2 = s.refresh().then(() => s.drawn.slice());
  const answering = answerAll(s);
  const atP2 = await p2;
  await answering;
  await p1;
  check(atP2.includes("/z.ipynb"), "a refresh asked for while another reads: when it ends, the file made before it is shown: " + J(atP2));
  check(J(s.drawn) === J(["/x.ipynb", "/y.ipynb", "/z.ipynb"]), "…and stays shown: " + J(s.drawn));

  // a refresh asked for in the step between a refresh's last read of whether to read again and its end: its promise
  // ends with a list read after its call (#1805: one cleared a microtask later handed back a promise no read followed)
  s.hold = false;
  s.armGap = true;
  s.gapDone = null;
  await s.refresh();
  for (let i = 0; i < 100 && !s.gapDone; i++) await turn();
  check(!!s.gapDone, "the refresh asked for at the seam was asked for");
  const gapRows = s.gapDone ? await s.gapDone : null;
  check(gapRows?.includes("/gap.ipynb"), "a refresh asked for at a refresh's end: when it ends, the file made before it is shown: " + J(gapRows));
}

console.log(failures ? `FAIL: ${failures} of ${checks} checks` : `ok: the sidebar never draws an older list over a newer one, ${checks} checks`);
process.exit(failures ? 1 : 0);
