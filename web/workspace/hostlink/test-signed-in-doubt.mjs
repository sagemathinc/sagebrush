// ci: web-runner order=613 runner=bun
// Who is signed in here isn't certain once the site has named another account and said no more (../signed-in.ts): what
// ends that, by its rules alone, with one storage and a clock of the test's own. In the page: test-agents-signed-out.mjs.
import { check } from "../../../host/test/kit.mjs";
const { ok, done } = check("signed-in-doubt");
const m = new Map();
globalThis.localStorage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, String(v)), removeItem: (k) => void m.delete(k) };
const S = await import("../signed-in.ts"), O = await import("./sign-out.ts");
let t = 1_800_000_000_000;
Date.now = () => t;
const at = (ms) => (t += ms);
const now = () => `${O.hostsHidden() ? "hidden" : "shown"}, ${O.inDoubt() ? "asked" : "certain"}`;
const is = (want, what) => ok(now() === want, what, now());
// (acct-1's computers are here, and it is signed in, or its sign-in has run out)
const start = async (out) => {
  m.clear(); m.set(O.OWNER_KEY, "acct-1"); m.set(O.HOSTS_KEY, '[{"id":"h"}]');
  await S.setSignedInHere("acct-1", at(1000));
  if (out) await S.setSignedInHere(null, at(1000));
};
for (const out of [false, true]) {
  const how = out ? "signed out" : "signed in";
  for (const late of ["acct-1", null]) {
    await start(out);
    is(out ? "hidden, certain" : "shown, certain", `${how}: ${out ? "hidden" : "shown"}, and certain`);
    const early = at(1000);
    await S.doubtHere("acct-2", at(1000));
    is("hidden, asked", `${how}: another account is named: hidden, and it isn't certain`);
    at(3000); await S.setSignedInHere(late, early);
    is("hidden, asked", `${how}: an answer asked for before that comes late (${late ?? "nobody"}): as before it`);
    await S.setSignedInHere("acct-1", at(1000));
    is("shown, certain", `${how}: an answer asked for since: shown again`);
  }
  await start(out); await S.doubtHere("acct-2", at(1000)); await S.setSignedInHere(null, at(1000));
  is("hidden, certain", `${how}: …that nobody is signed in: as signed out`);
  await start(out); await S.doubtHere("acct-2", at(1000));
  at(-3_600_000); await S.setSignedInHere("acct-1", t);
  is("shown, certain", `${how}: the clock is set back an hour, and then an answer: shown again`);
  await S.setSignedInHere("acct-1", at(60_000));
  is("shown, certain", `${how}: …and so it stays`);
  await start(out); await S.doubtHere("acct-2", at(1000)); m.set(S.DOUBT_KEY, "{");
  await S.setSignedInHere("acct-1", at(1000));
  ok(!m.has(S.DOUBT_KEY) && now() === "shown, certain", `${how}: what is kept of it can't be read: gone with the next answer`, now());
}
// (a page's first answer, come as another tab has written the next account's number and not yet its name: that number isn't this one's)
for (const other of [true, false]) {
  m.clear();
  await S.setSignedInHere("acct-1", at(1000));
  const page = await import(`../signed-in.ts?page=${other}`), owner = S.signedInHere();
  if (!other) m.clear();
  const seen = page.accountsSeen();
  if (other) m.set("sagebrush-signed-in-count", `${at(1000)} ${"b".repeat(owner.length)} ${seen.n}`);
  await page.setSignedInHere("acct-1", at(1000));
  ok(page.othersSince(seen, owner) === other, other ? "another account's number, before its name is there: not taken for the page's own" : "control: the page's own account, the first here: its number is the page's", page.accountsSeen());
}
done();
