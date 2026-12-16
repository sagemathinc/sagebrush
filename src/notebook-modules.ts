// A cached module's top-level package, source lookups and the package
// roots used while initializing it. A cell can import unrelated packages
// together without either package depending on the other.
export interface CachedModule {
  root: string;
  paths: string[];
  uses: string[];
}

// The worker drops whole packages (including bound child attributes).
// A cached module that retained a sibling from such a package must go
// too. Use the same closure to hold cells before the next explicit run.
export function affectedRoots(modules: CachedModule[], changed: Set<string>): Set<string> {
  const roots = new Set<string>();
  const users = new Map<string, Set<string>>();
  for (const { root, paths, uses } of modules) {
    if (paths.some((p) => changed.has(p))) roots.add(root);
    for (const dep of uses) {
      if (dep === root) continue;
      if (!users.has(dep)) users.set(dep, new Set());
      users.get(dep)!.add(root);
    }
  }
  for (const root of roots) for (const user of users.get(root) ?? []) roots.add(user);
  return roots;
}

// Packages together with every package that uses one of them, transitively (a
// module importing it, through a package __init__ or a re-export): what a reload
// of them must evict, and whose importers it makes stale.
export function usersClosure(modules: CachedModule[], start: Iterable<string>): Set<string> {
  const roots = new Set(start);
  const users = new Map<string, Set<string>>();
  for (const { root, uses } of modules) for (const dep of uses) {
    if (dep === root) continue;
    if (!users.has(dep)) users.set(dep, new Set());
    users.get(dep)!.add(root);
  }
  for (const root of roots) for (const user of users.get(root) ?? []) roots.add(user);
  return roots;
}
