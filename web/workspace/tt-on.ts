// Whether TimeTravel's versions go to a file's place (the drive of My files, a host), for every browser of the person's.
// Not in this version of the page and of the host: each browser keeps its own, as before, sends none, asks for none and
// says nothing of others'; and a host has no calls for them. `sbHistories` is for the suites of what sends them.
const ON = false;
export const everywhereOn = (): boolean => ON || (globalThis as { sbHistories?: unknown }).sbHistories === true;
/** Where the versions are, for a sentence about them. */
export const keptWhere = (): string => (everywhereOn() ? "" : ", kept in this browser");
