/** All the arguments of a call, by position, with the defaults of those left out. Null: Python has to bind them. */
export function withDefaults(py: any, args: any[], names: string[] = [], values: any[] = []): any[] | null {
  const sig = py.$sig;
  if (!sig || sig.vararg || sig.kwarg || sig.kwonly?.length) return null;
  const n = sig.args.length;
  if (args.length === n && !names.length) return args;
  const defaults: any[] = py.__defaults__ ?? [], all = args.slice();
  if (args.length > n) return null;
  for (let i = 0; i < names.length; i++) {
    const at = sig.args.indexOf(names[i]);
    if (at < args.length || at < (sig.posonly ?? 0) || at in all) return null;
    all[at] = values[i];
  }
  for (let i = args.length; i < n; i++) if (!(i in all)) {
    const k = i - (n - defaults.length);
    if (k < 0) return null;
    all[i] = defaults[k];
  }
  return all;
}
