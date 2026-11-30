// The release registry's one automatic change (web/cloud/sync/releases.json; its rules are web/cloud/sync/check-releases.mjs): an
// automatic bump appends exactly {n: last + 1, core: the new core.lock}, in the file's own layout, one entry a line.
//   appendRelease(text, core) -> { text, n }: the registry with the entry appended; it refuses a registry that isn't
//     well formed or isn't in that layout byte for byte (so the bump never reformats anything)
//   oneAppend(baseText, headText, core) -> reasons, [] when the head is exactly the base with that one entry appended
export const RELEASES = "web/cloud/sync/releases.json";
const SHA = /^[0-9a-f]{40}$/;

const layout = (list) => "[\n" + list.map((e) => `  {"n": ${e.n}, "core": "${e.core}"}`).join(",\n") + "\n]\n";

function parse(text) {
  let list;
  try { list = JSON.parse(text); } catch { throw new Error(`${RELEASES} isn't JSON`); }
  if (!Array.isArray(list) || !list.length) throw new Error(`${RELEASES} isn't a non-empty list`);
  list.forEach((e, i) => {
    if (!e || typeof e !== "object" || JSON.stringify(Object.keys(e)) !== '["n","core"]' || e.n !== i + 1 || !SHA.test(e.core ?? "")) throw new Error(`${RELEASES} entry ${i} isn't {"n": ${i + 1}, "core": <40 hex>}`);
  });
  if (new Set(list.map((e) => e.core)).size !== list.length) throw new Error(`${RELEASES} registers a core twice`);
  if (layout(list) !== text) throw new Error(`${RELEASES} isn't in its one-entry-a-line layout: a person fixes it first`);
  return list;
}

export function appendRelease(text, core) {
  if (!SHA.test(core ?? "")) throw new Error(`not a full core commit: ${core}`);
  const list = parse(text);
  if (list.some((e) => e.core === core)) throw new Error(`core ${core.slice(0, 8)} is already registered`);
  const n = list.length + 1;
  return { text: layout([...list, { n, core }]), n };
}

export function oneAppend(baseText, headText, core) {
  let want;
  try { want = appendRelease(baseText, core); } catch (e) { return [e.message]; }
  return headText === want.text ? [] : [`${RELEASES} at its head isn't main's with exactly {"n": ${want.n}, "core": "${String(core).slice(0, 8)}…"} appended`];
}
