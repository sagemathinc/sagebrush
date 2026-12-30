// history.ts numbers arrows between the same ends in list order. Moving an arrow or deleting
// its neighbour can change that number. Follow a single in-place edit across the renumbering
// only when the arrows can be told apart. If the edit meets a deletion, let the ordinary
// merge see that conflict at the vacated slot.
type Edge = Record<string, unknown>;
type Index = Map<string, Edge>;

export function alignParallelEdges(base: Index, a: Index, b: Index, canon: (x: unknown) => string, charge?: (n: number) => void) {
  const groups = new Map<string, Set<string>>();
  for (const side of [base, a, b]) for (const [key, r] of side) if (r.type === "edge") {
    charge?.(1);
    const pair = JSON.stringify([r.page, r.from, r.to]);
    let keys = groups.get(pair);
    if (!keys) groups.set(pair, keys = new Set());
    keys.add(key);
  }

  const content = ({ id, pos, ...fields }: Edge) => canon(fields);
  for (const keys of groups.values()) {
    if (keys.size < 2) continue;
    charge?.(keys.size);
    const follow = (edited: Index, moved: Index) => {
      let changed: string | undefined;
      for (const k of keys) {
        const old = base.get(k), now = edited.get(k);
        if (!old && !now) continue;
        if (!old || !now || old.pos !== now.pos) return;
        if (content(old) !== content(now)) {
          if (changed !== undefined) return;
          changed = k;
        }
      }
      if (changed === undefined) return;
      const original = base.get(changed)!, wanted = content(original);
      const remaining = new Set<string>();
      for (const k of keys) {
        const old = base.get(k);
        if (!old) continue;
        const value = content(old);
        if (k !== changed && value === wanted) return;
        remaining.add(value);
      }
      let last = -1;
      let to: string | undefined, vacant: string | undefined, subset = true;
      for (const k of keys) {
        const now = moved.get(k);
        if (!now) {
          if (vacant === undefined || Number(base.get(k)!.pos) < Number(base.get(vacant)!.pos)) vacant = k;
          continue;
        }
        last = Math.max(last, Number(now.pos));
        const value = content(now);
        if (!remaining.delete(value)) subset = false;
        if (value === wanted) {
          if (to !== undefined) return;
          to = k;
        }
      }
      // A missing arrow was deleted only if all survivors are unchanged.
      if (to === undefined && subset) to = vacant;
      if (to === undefined || (to === changed && moved.has(to))) return;
      const slot = moved.get(to) ?? base.get(to)!;
      const edit = { ...edited.get(changed)!, id: slot.id, pos: slot.pos };
      edited.set(changed, original);
      if (moved.has(to)) moved.set(to, edit);
      else {
        // The vacant key follows all surviving arrows of this pair. If they
        // moved past its old position, keep that order when numbering them again.
        edit.pos = Math.max(Number(slot.pos), last + 1);
        base.set(to, { ...original, id: slot.id, pos: slot.pos });
        edited.set(to, edit);
      }
      return true;
    };
    if (!follow(a, b)) follow(b, a);
  }
}
