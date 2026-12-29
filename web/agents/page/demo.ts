/** Whether the scripted stand-in for an agent may answer a chat that has none: only for the tests, on this device's own
 *  address and asked for there (`?speed=`, its pace, or localStorage sb-agent-demo=1). A person never gets it: nothing on
 *  the page would say the answers aren't real. */
export const DEMO = (() => {
  if (!/^(127\.0\.0\.1|localhost)$/.test(location.hostname)) return false;
  if (new URLSearchParams(location.search).has("speed")) return true;
  try { return localStorage.getItem("sb-agent-demo") === "1"; } catch { return false; }
})();
