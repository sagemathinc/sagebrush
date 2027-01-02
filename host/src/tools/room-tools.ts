// disk_room: how full this computer's disk is and which folders take the room (drive/room.ts). It changes nothing.
import type { Room } from "../drive/room.ts";
import type { ToolTable } from "./table.ts";

/** closing: folders can be closed here, and it says what speaks for and against that; asks: the system may ask the person about some folders (a Mac) */
export function registerRoomTools(t: Pick<ToolTable, "register">, room: Pick<Room, "ask">, { closing = false, asks = false } = {}) {
  t.register({
    name: "disk_room",
    description: "How much room this disk has, how fast it fills, and which folders take it, by size: when each last changed, which agents work there, what of it can usually be made again, whether other folders need it, and what couldn't be read and so isn't counted. It only looks and changes nothing. Answers from the last look and says how old it is; when that's over an hour, a new one begins, and you get a message when it's done (on a large disk it takes minutes). folder: a full path, for what's in that one. most: how many folders (30 if you don't say, 100 at most). Look here before you run something that writes more than a few GB." + (closing ? " Where folders can be closed it also says how much room Cloud has for them, who keeps a folder, and why one can't be closed, as far as that's quick to see." : "") + (asks ? " On this Mac it leaves out Documents, Downloads and the like, and says so: the system may ask the person before anybody reads them. Name one as folder only when you need it." : ""),
    inputSchema: { type: "object", properties: { folder: { type: "string" }, most: { type: "integer" } }, additionalProperties: false },
    handler: (chat, a) => room.ask(chat, { ...(a.folder === undefined ? {} : { folder: String(a.folder) }), ...(a.most === undefined ? {} : { most: Number(a.most) }) }),
    // (no `uses`: it tells of the whole home folder and of other agents, so an open model isn't offered it)
  });
}
