// A copy's name beside the file it copies: "name (copy).ext", "name (copy 2).ext", ... A two-part extension the app
// opens by (.board.json, .space.json) stays whole; a name that is only a dot's ("." first: .bashrc) has none.

/** Where a name's extension starts (.space.json and .board.json whole), or -1. */
export const extAt = (n: string) => { const m = /\.(?:space|board)\.json$/i.exec(n); return m ? m.index : n.lastIndexOf("."); };
/** The `i`th copy's name for the file at `path` (a path or a bare name), from 1. */
export function copyPath(path: string, i = 1): string {
  const cut = path.lastIndexOf("/") + 1, name = path.slice(cut), at = extAt(name), dot = at > 0 ? at : name.length;
  return `${path.slice(0, cut)}${name.slice(0, dot)} (copy${i > 1 ? ` ${i}` : ""})${name.slice(dot)}`;
}
