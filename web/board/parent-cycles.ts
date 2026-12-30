// A merged item has at most one parent. Follow each path once, iteratively.
// A return to the current path closes a cycle. Cut its smallest key, never
// a descendant on the way in, so both tabs choose the same new root.
export function cycleCuts<T extends object>(items: Iterable<T>, parent: (item: T) => T | undefined,
    key: (item: T) => string, charge?: (n: number) => void): T[] {
  const state = new Map<T, number>(), cuts: T[] = []; // 1: on this path, 2: done
  for (const start of items) {
    if (state.has(start)) continue;
    const path: T[] = [];
    let item: T | undefined = start;
    while (item !== undefined && !state.has(item)) {
      charge?.(1);
      state.set(item, 1);
      path.push(item);
      item = parent(item);
    }
    if (item !== undefined && state.get(item) === 1) {
      let cut = item;
      for (let i = path.indexOf(item) + 1; i < path.length; i++) if (key(path[i]) < key(cut)) cut = path[i];
      cuts.push(cut);
    }
    for (const p of path) state.set(p, 2);
  }
  return cuts;
}
