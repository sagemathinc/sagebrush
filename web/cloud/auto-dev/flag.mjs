// The automatic DEV deploy's one switch, scripts/auto-dev.config.json at main: {"enabled": true} turns on the
// automatic merge of a bump PR and the scheduled deploy; anything else (false, a missing file, any other shape) is
// off.  A person's dispatch (mode deploy) deploys whatever the switch says, and never merges a bump with it off.
//   enabledAt(show, main) -> boolean: show(rev, path) is gitOps's (bump-plan.mjs), read at main, the commit deciding
export const FLAG = "scripts/auto-dev.config.json";

export function enabledFrom(text) {
  try {
    const o = JSON.parse(text);
    return !!o && typeof o === "object" && !Array.isArray(o) && JSON.stringify(Object.keys(o)) === '["enabled"]' && o.enabled === true;
  } catch {
    return false;
  }
}

export function enabledAt(show, main) {
  let text;
  try { text = show(main, FLAG); } catch { return false; }
  return enabledFrom(text);
}
