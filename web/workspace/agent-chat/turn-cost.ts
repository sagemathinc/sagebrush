/** The line in the chat at each full dollar a turn has cost, where its provider says what it costs: its message's id and
 *  words, or null while there's no new one. `part`: some of its requests came without their cost. Asked as the turn goes on
 *  to its next call, so never after its answer. */
export function dollarsOf() {
  let said = 0;
  return (usd: number, part = false): { id: string; text: string } | null => {
    // (a sum of many small amounts can be a hair under the dollar it makes)
    const n = Math.floor(usd + 1e-9);
    if (!(n > said) || !Number.isFinite(n)) return null;
    said = n;
    return { id: `cost-${n}`, text: `_This turn has cost ${part ? "at least " : ""}$${n.toLocaleString("en-US")} so far._` };
  };
}
/** Whether a message of a turn is such a line, by its id (view.ts puts Stop beside the last one while the turn runs). */
export const isDollars = (id: string) => /^cost-\d+(?:-|$)/.test(id);
