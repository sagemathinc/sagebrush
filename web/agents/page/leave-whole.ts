// A page left before its databases have opened (a first visit, as they're made: IndexedDB makes a new one for the page
// that asked) can be frozen in the back/forward cache holding them, and then every later page's open waits on it. So the
// page isn't one that can be frozen until they're open: an unload listener, there only meanwhile, as chats-early.js has
// for its own. Imported before anything that opens one.
const whole = () => {};
if (typeof addEventListener === "function") addEventListener("unload", whole);
/** The page's databases are open (or won't be): it may be kept in the back/forward cache from here on. */
export function databasesOpen() { if (typeof removeEventListener === "function") removeEventListener("unload", whole); }
