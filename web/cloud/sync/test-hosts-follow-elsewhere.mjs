// ci: web-sync.10 order=54 chrome
// A browser removed where nobody tells the hosts, as by the Sync panel of a notebook's page, end to end (the kit:
// hosts-follow-kit.mjs): the next look of an open page tells them, with nothing pressed, and the removed browser is refused.
// LONG=1: with no page open but the removed browser's own, which stays connected: how long the host still lets it in.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome node web/cloud/sync/test-hosts-follow-elsewhere.mjs
import { follow, lab, ok, ON } from "./hosts-follow-kit.mjs";

await follow("hosts-follow-elsewhere", 2, async ({ away, pair, tab, now, seen, gone, saved, keepCode, approve, known }) => {
  await lab.start(process.env.OLDER ? { OLDER: "1" } : {});
  const a = await tab(0); await keepCode(a);
  await gone(a); await saved(a);
  ok(await pair(a, lab.host), "a: a host paired, and connected", await now(a));
  const b = await tab(1);
  await approve(a, b);
  ok(await seen(b, ON, 60000), "b: approved, and the host lets it in", await now(b));
  await known(2); await gone(a).catch(() => {});
  // (the panel's own call: the keys loaded for themselves, and nothing said to this page)
  const did = await a.ev(`(async () => {
    const m = await import("/sagebrush-e2e.js"), db = await new Promise((r) => { const o = indexedDB.open("sagebrush-e2e-v1"); o.onsuccess = () => r(o.result); });
    const [id] = await new Promise((r) => { const q = db.transaction("devices").objectStore("devices").getAllKeys(); q.onsuccess = () => r(q.result); });
    db.close();
    const k = await m.DeviceKeys.load(id), other = (await k.devices()).find((d) => !d.current);
    await k.removeDevice(other.device.id);
    return (await k.devices()).length;
  })()`);
  const t0 = Date.now(), secs = () => Math.round((Date.now() - t0) / 1000);
  if (process.env.LONG) await away(a);
  const left = await known(1, process.env.LONG ? 900_000 : 100_000);
  console.log(`(${left.length === 1 ? "refused" : "still let in"} after ${secs()} s)`);
  ok(did === 1 && left.length === 1, process.env.LONG ? "b removed, and no page of the person's open: the host refuses it by itself" : "b removed without a word to the hosts: a's next look tells them", [did, left, await now(a).catch(() => null)]);
  ok(await seen(b, `!(${ON})`, 30000), "…and b isn't connected any more");
});
