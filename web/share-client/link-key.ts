// The key in a private link, /s/<id>#k=<key> (web/workspace/e2e/link-seal.ts): taken out of the address as the page
// starts, before anything else is done, so it isn't in the address bar, the tab's back list, a bookmark or a picture of the
// screen. This tab keeps it until it's closed (sessionStorage), for a phone loads a page again whenever it likes, and a
// link without its key opens nothing.
const AT = /^\/s\/([a-z2-7]{12})(?:@[0-9a-f]{8,64})?\/?$/, KEPT = "sagebrush-link-key:";
const kept = (id: string) => { try { return sessionStorage.getItem(KEPT + id); } catch { return null; } };

/** This address's key, taken from it, or as this tab kept it; null: it has none. */
export function takeKey(): string | null {
  const id = AT.exec(location.pathname)?.[1];
  if (!id) return null;
  const has = /^#k=(.*)$/.exec(location.hash)?.[1];
  if (has === undefined) return kept(id);
  history.replaceState(history.state, "", location.pathname + location.search);
  try { sessionStorage.setItem(KEPT + id, has); } catch {}
  return has;
}
/** The link `path` (of this share) with its key, to go to or to give to somebody. */
export const withKey = (path: string, key: string) => `${path}#k=${key}`;
