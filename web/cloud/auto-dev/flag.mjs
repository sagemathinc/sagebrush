// The automatic DEV deploy's one switch, web/cloud/deploy/auto-dev.config.json at master's head: {"enabled": true}
// turns on the scheduled deploy; anything else (false, a missing file, any other shape) is
// off.  A person's dispatch (mode deploy) deploys whatever the switch says.
//   enabledAt(show, main) -> boolean: show(rev, path) is gitOps's (git.mjs), read at M, the commit deciding
export const FLAG = "web/cloud/deploy/auto-dev.config.json";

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
