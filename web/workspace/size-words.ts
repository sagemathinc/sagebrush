/** A size in a few characters, as drives count it: 950 KB, 12 MB, 1.4 GB. */
export function sizeWords(n: number): string {
  if (n < 1000) return `${n} B`;
  for (const [unit, at] of [["KB", 1e3], ["MB", 1e6], ["GB", 1e9], ["TB", 1e12]] as const) {
    const x = n / at, t = x < 9.95 ? x.toFixed(1).replace(/\.0$/, "") : x.toFixed(0);
    if (Number(t) < 1000 || unit === "TB") return `${t} ${unit}`;
  }
  return "";
}
