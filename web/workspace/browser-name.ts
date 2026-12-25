/** What this browser is called in a list of a person's browsers (a host's, the account's), so they can be told apart:
 *  "Chrome on Linux". No more than that: the server, or the host, sees it. */
export function browserName(): string {
  const ua = typeof navigator === "undefined" ? "" : navigator.userAgent;
  const b = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Mac OS X/.test(ua) ? "macOS" : /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${b} on ${os}` : b;
}
