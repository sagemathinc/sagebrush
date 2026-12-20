// `?cloud=mock` (DEV): the mock Cloud source (mock-source.ts) with a few volumes, so the Files section's Cloud nodes can
// be seen and tried before the real source lands (C1, plans/cloud-drive-interfaces.md §5): one volume with files, a
// folder kept on this device, a file going up, a damaged file and something in Trash; one locked (no key here). Nothing
// here touches the workspace or the network.
import { mockCloud } from "./mock-source";
import { registerCloudVolumes } from "./location";

/** The demo's volumes, made fresh. */
export function demoCloud(now: () => number = Date.now) {
  const m = mockCloud({
    now,
    volumes: [
      {
        vid: "mock-research",
        name: "Cloud (mock): Research",
        files: {
          "/README.txt": "A mock Cloud volume: nothing here leaves this page.\n",
          "/papers/draft.tex": "\\documentclass{article}\n\\begin{document}\nDraft.\n\\end{document}\n",
          "/papers/refs.bib": "@book{a, title={A}}\n",
          "/data/results.csv": "n,value\n1,0.5\n2,0.25\n",
          "/data/old-run.bin": new Uint8Array(4096).map((_, i) => i % 256),
          "/notes.txt": "to Trash\n",
        },
      },
      { vid: "mock-locked", name: "Cloud (mock): Locked", files: { "/x.txt": "never shown here" } },
    ],
  });
  m.commit("mock-research", { "/notes.txt": null }, { trash: true, device: "laptop" });
  void m.source.keepOnDevice("mock-research", "/papers", true);
  m.setCached("mock-research", "/papers/refs.bib", "all");
  m.setTransfer("mock-research", "/papers/draft.tex", { dir: "up", done: 1, total: 3 });
  m.damage("mock-research", "/data/old-run.bin", "corrupt");
  m.setState("mock-locked", "locked");
  return m;
}

/** The demo's volumes registered as Files locations; the returned call unregisters them. */
export async function bootMockCloud(): Promise<{ ids: string[]; unregister: () => void }> {
  const m = demoCloud();
  const failed = new Set<string>();
  const unregister = await registerCloudVolumes(m.source, (vid, e) => { failed.add(vid); console.warn(`cloud (mock): ${vid}:`, e); });
  const ids = (await m.source.volumes()).filter((v) => !failed.has(v.vid)).map((v) => `cloud:${v.vid}`);
  return { ids, unregister };
}
