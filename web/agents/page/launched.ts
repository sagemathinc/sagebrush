// The installed app opened with files of the computer's (.ipynb, .py, .sage) at the site's first page, as a manifest from
// when that was the notebook page has it (a browser reads the manifest again when it likes): each is a new file here, and the
// last is shown.
import type { Entry, Workspace } from "../../workspace/api";
import { browserLocation } from "../../workspace/location-browser";
import { freePath, safeName, splitExt } from "../../workspace/paths";
import { toast } from "./dom";

export function openLaunched(w: Workspace, open: (e: Entry) => unknown) {
  const queue = (window as any).launchQueue;
  if (location.pathname !== "/" || !queue) return;
  queue.setConsumer(async (o: { files?: readonly { name: string; getFile(): Promise<File> }[] }) => {
    const loc = browserLocation(w);
    for (const h of o.files ?? []) {
      try {
        const f = await h.getFile(), bytes = new Uint8Array(await f.arrayBuffer()), names = new Set((await w.list("/")).map((e) => e.path));
        const path = freePath("/", ...splitExt(safeName(f.name)), (p) => names.has(p))!;
        await loc.createByPerson!(path, bytes);
        const e = await w.stat(path);
        if (e) await open(e);
      } catch (e) { toast(`Couldn't open ${h.name}: ${String((e as Error)?.message ?? e)}`, 8000); }
    }
  });
}
