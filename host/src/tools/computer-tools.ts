// What an agent is told of the person's computers: computers {}: each by its name, whether it's connected, and its measured
// speed to and from the person's Sagebrush cloud (drive/speed-words.ts); and of the one the agent is on, which folder is saved
// there. Nothing else of a computer is said here.
import { quote } from "../checks/checks.ts";
import type { Status } from "../drive/drive.ts";
import { agoWords } from "../../../web/workspace/copied.ts";
import { checkSpeeds, speedLines, type Speeds } from "../drive/speed-words.ts";
import { ERR } from "../protocol.ts";
import type { ToolTable } from "./table.ts";

/** How long another computer has to say its own. */
const ASK_MS = 8000;
export type ComputersOptions = {
  name: string; speeds(): Speeds;
  /** what the drive says of the folder that's saved here; null: this computer has no drive */
  saves(): Pick<Status, "on" | "state" | "folder" | "saved"> | null;
  others(): { id: string; name: string; connected: boolean }[];
  ask(id: string, method: string, params: unknown, within: number): Promise<{ result?: unknown; error?: { code?: number } }>;
};

const STATES: Record<Status["state"], string> = {
  off: "saving is off", paused: "the person has paused saving", saving: "it's being saved now", saved: "saved up to now", changed: "changes are saved in a few minutes",
  offline: "the cloud can't be reached now, and it's tried again", stopped: "saving has stopped, and the person sees why in the Agents page",
};
/** Which folder of this computer is saved, how that stands, and since when. (Never that all of it is: some is left out, and an agent
 *  that heard "all" would pass it on, or delete by it) */
export function savesLine(s: ReturnType<ComputersOptions["saves"]>, now = Date.now()): string {
  if (!s?.folder || (!s.on && !s.saved)) return "folder saved to the cloud: none";
  const l = s.saved?.left, n = l ? (l.out ?? []).reduce((a, x) => a + x.n, 0) + (l.big ?? 0) : 0;
  return `folder saved to the cloud: ${quote(s.folder, 300)}; ${STATES[s.state]}; ${s.saved ? `last saved ${agoWords(Math.min(s.saved.time, now), now)}` : "not saved yet"}; some kinds of files are left out${n ? ` (${n} files and folders at the last save)` : ""}: the person's page lists them`;
}

export function registerComputerTools(t: Pick<ToolTable, "register">, o: ComputersOptions) {
  // (no `uses`: never offered to an open model)
  t.register({
    name: "computers",
    description: "The person's computers that work together, by name: which are connected now, and how fast each saves to their Sagebrush cloud and brings back from it, as measured there, with when; and which folder of this one is saved there. Look here before you tell the person how long a folder will take to be put away, brought back or moved. Where it says \"not measured yet\", say so too, and give no number.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    handler: async () => {
      const block = (name: string, what: string, lines: string[]) => [`- ${JSON.stringify(name)}${what}`, ...lines.map((l) => `    ${l}`)].join("\n");
      const others = await Promise.all(o.others().map(async (h) => {
        if (!h.connected) return block(h.name, ", not connected now: its speeds can't be asked", []);
        const r = await o.ask(h.id, "peer.speeds", {}, ASK_MS).catch(() => ({} as { result?: unknown; error?: { code?: number } }));
        if (r.result === undefined) return block(h.name, r.error?.code === ERR.UNKNOWN_METHOD ? ", connected: its speeds aren't known, as Sagebrush there is older than this" : ", connected: it didn't say its speeds just now", []);
        return block(h.name, ", connected", speedLines(checkSpeeds((r.result as { speeds?: unknown } | null)?.speeds)));
      }));
      return [`The person's computers (their names are the person's, quoted):`, block(o.name, ", this one", [savesLine(o.saves()), ...speedLines(checkSpeeds(o.speeds()))]), ...others].join("\n");
    },
  });
}
