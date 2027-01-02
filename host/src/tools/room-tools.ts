// disk_room: how full this computer's disk is and which folders take the room (drive/room.ts). It changes nothing.
import type { Room } from "../drive/room.ts";
import type { ToolTable } from "./table.ts";

export function registerRoomTools(t: Pick<ToolTable, "register">, room: Pick<Room, "ask">) {
  t.register({
    name: "disk_room",
    description: "How much room this disk has, how fast it fills, and which folders take it, by size: when each last changed, which agents work there, what of it can usually be made again, whether other folders need it, and what couldn't be read and so isn't counted. It only looks and changes nothing. Answers from the last look and says how old it is; when that's over an hour, a new one begins, and you get a message when it's done (on a large disk it takes minutes). folder: a full path, for what's in that one. most: how many folders (30 if you don't say, 100 at most). Look here before you run something that writes more than a few GB.",
    inputSchema: { type: "object", properties: { folder: { type: "string" }, most: { type: "integer" } }, additionalProperties: false },
    handler: (chat, a) => room.ask(chat, { ...(a.folder === undefined ? {} : { folder: String(a.folder) }), ...(a.most === undefined ? {} : { most: Number(a.most) }) }),
    // (no `uses`: it tells of the whole home folder and of other agents, so an open model isn't offered it)
  });
}
