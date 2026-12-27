// One text changed on two sides since both had it alike: both changes in it, by lines, or null where that isn't plain. The
// rule is My files' (merge-lines.ts, #25025), and that module takes this one's place once both are on master.
//
// Of eight equal lines one gone could be any of them. So a change has every place that some shortest way from the common text
// to that side's (lines out, lines in) gives it, and where a place of one side's is one of the other's too, it is null: also
// for the same change on both, which may have been meant twice. Between two that are apart there is a line both left as it was.
// Pure code.

/** The most cells of a table of two texts' lines: beyond it, null. */
const CELLS = 2 ** 22;
const linesOf = (t: string) => t.match(/[^\n]*\n|[^\n]+$/g) ?? [];

/** What `x` made of the lines `b`. `near`: for each place between them (0: before the first) whether a change may be there or
 *  end there; and one of the shortest ways: the lines `gone`, and those `put` at each place. Null: too long to tell. */
function changed(b: string[], x: string[]): { near: boolean[]; gone: boolean[]; put: string[][] } | null {
  const n = b.length, m = x.length, w = m + 1;
  if ((n + 1) * w > CELLS) return null;
  // (the fewest lines out and in from line i of b and line j of x to both ends)
  const left = new Uint32Array((n + 1) * w);
  for (let i = n; i >= 0; i--) for (let j = m; j >= 0; j--) {
    if (i === n || j === m) { left[i * w + j] = n - i + m - j; continue; }
    const step = 1 + Math.min(left[(i + 1) * w + j], left[i * w + j + 1]);
    left[i * w + j] = b[i] === x[j] ? Math.min(step, left[(i + 1) * w + j + 1]) : step;
  }
  const near = Array<boolean>(n + 1).fill(false), gone = Array<boolean>(n).fill(false), put: string[][] = Array.from({ length: n + 1 }, () => []);
  // (every cell on a shortest way, from the start on)
  let on = new Uint8Array(w);
  on[0] = 1;
  for (let i = 0; i <= n; i++) {
    const below = new Uint8Array(w);
    for (let j = 0; j <= m; j++) {
      if (!on[j]) continue;
      const here = left[i * w + j];
      if (i < n && j < m && b[i] === x[j] && left[(i + 1) * w + j + 1] === here) below[j + 1] = 1;
      if (i < n && left[(i + 1) * w + j] + 1 === here) { below[j] = 1; near[i] = near[i + 1] = true; }
      if (j < m && left[i * w + j + 1] + 1 === here) { on[j + 1] = 1; near[i] = true; }
    }
    on = below;
  }
  for (let i = 0, j = 0; i < n || j < m; ) {
    const here = left[i * w + j];
    if (i < n && j < m && b[i] === x[j] && left[(i + 1) * w + j + 1] === here) { i++; j++; }
    else if (i < n && left[(i + 1) * w + j] + 1 === here) gone[i++] = true;
    else put[i].push(x[j++]);
  }
  return { near, gone, put };
}

export function mergeLines(base: string, mine: string, theirs: string): string | null {
  const b = linesOf(base), m = changed(b, linesOf(mine)), t = m && changed(b, linesOf(theirs));
  if (!m || !t || m.near.some((x, i) => x && t.near[i])) return null;
  let out = "";
  for (let i = 0; i <= b.length; i++) {
    out += m.put[i].join("") + t.put[i].join("");
    if (i < b.length && !m.gone[i] && !t.gone[i]) out += b[i];
  }
  return out;
}
