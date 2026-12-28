// In the site's build Home is at / and the notebook page is at /notebook. The CLI and
// app still have the notebook page at /. Use the same address for a copy and Open ↗.
export function notebookPage(ref: string) {
  const site = location.pathname === "/" || location.pathname === "/index.html" || document.documentElement.hasAttribute("data-home-site");
  return (site ? "/notebook" : "/") + "?nb=" + encodeURIComponent(ref);
}
