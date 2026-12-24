// Emit reducible control flow directly. A forward edge breaks out of the
// labelled block ending at its target. A back edge continues the corresponding
// natural loop. The dispatch loop remains available for arbitrary CFGs and
// for side entrances into the integer continuation.
import { type Block, successors } from "./ir";

export function structured(order: Block[], body: Map<Block, string[]>): string[] {
  const index = new Map(order.map((b, k) => [b, k]));
  const pred = new Map(order.map(b => [b, [] as Block[]]));
  for (const b of order) for (const [to] of successors(b)) pred.get(to)!.push(b);
  const loops = new Map<Block, Set<Block>>();
  for (const b of order) for (const [to] of successors(b)) {
    if (index.get(to)! > index.get(b)!) continue;
    const members = loops.get(to) ?? new Set([to]);
    loops.set(to, members);
    const pending = [b];
    while (pending.length) {
      const v = pending.pop()!;
      if (members.has(v)) continue;
      members.add(v);
      pending.push(...pred.get(v)!);
    }
  }

  // Within each region reverse postorder visits the header of each
  // subloop before its members. Emit that subloop as one unit.
  const lines: string[] = [];
  function region(blocks: Block[]) {
    const seen = new Set<Block>(), units: Block[] = [];
    for (const b of blocks) {
      if (seen.has(b)) continue;
      units.push(b);
      if (b !== blocks[0]) {
        const sub = loops.get(b);
        if (sub) for (const member of sub) seen.add(member);
      }
    }
    for (let k = units.length - 1; k > 0; k--) lines.push(`f${units[k].id}: {`);
    for (const b of units) {
      if (b !== blocks[0]) lines.push("}");
      const sub = loops.get(b);
      if (sub && b !== blocks[0]) {
        lines.push(`l${b.id}: for (;;) {`);
        region(blocks.filter(x => sub.has(x)));
        lines.push("}");
      } else lines.push(...body.get(b)!);
    }
  }
  region(order);
  return lines;
}
