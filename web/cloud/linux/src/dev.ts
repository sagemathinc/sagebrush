// DEV's Linux origin: the Agents page's frame (./frame-origin.ts), as production has it, and the standalone /linux/ page
// with its own files.
import { ASSETS } from "./assets.ts";
import { relayOrigin } from "./frame.ts";
import { linuxOrigin } from "./frame-origin.ts";
import { CLIENT } from "./linux-client.gen.ts";
import { CSS, PAGE, pageHeaders } from "./page.ts";
import { plain } from "./response.ts";

export default linuxOrigin(ASSETS, (path, env) => {
  if (path === "/linux") return new Response(null, { status: 308, headers: { location: "/linux/" } });
  if (path === "/linux/") {
    const relay = relayOrigin(env.RELAY_ORIGIN);
    return relay ? new Response(PAGE, { headers: { "content-type": "text/html; charset=utf-8", ...pageHeaders("'none'", relay) } }) : plain(503, "unavailable\n");
  }
  if (path === "/linux/app.js") return new Response(CLIENT, { headers: { "content-type": "text/javascript; charset=utf-8" } });
  if (path === "/linux/app.css") return new Response(CSS, { headers: { "content-type": "text/css; charset=utf-8" } });
  return null;
});
