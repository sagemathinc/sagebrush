# Bookmarks and History

Finding again what you were looking at: a message, a chat, a file, a notebook cell, a whiteboard. A first look to click: [bookmarks/look.html](bookmarks/look.html).

**The icon.** One, the same everywhere. A click sets it, another removes it. It asks nothing. It goes in rows that exist: under a message with Copy, in a chat's header, a file's or whiteboard's head, a cell's toolbar. On messages and cells it shows as their other buttons do (pointer, keyboard focus, always by touch), and stays shown, filled, on what is bookmarked.

**The page.** A row "Bookmarks" in the left panel below Memory, with no count. Newest first; search; narrowed by kind or project. An entry shows a few lines of the thing itself (a cell's code, a small picture of its plot) and where it is. A click goes there and marks it for a moment. One you take off stays in view until you leave, so a slip is undone by a second click.

**History.** The second tab: what you opened, by itself, one line each, by day, on all your devices, and back a year. Next to search, "All devices" can be set to this device only, or another one; the choice is kept in that browser. A line from another device names it. Something opened again that day moves up. Opened for less than about 5 seconds, or by an agent, doesn't count. The icon is on each line. A search in one tab says how many it finds in the other, for what you forgot to bookmark. A line can be removed: the thing goes from every day and device. All of it can be cleared. It can be turned off, in each browser by itself.

| Thing | Its address | If it moves or goes |
|---|---|---|
| Message | `message:<chat>/<entry>/<part>`, as Copy link has it | the ids stay as the chat is renamed |
| Chat | its id | same |
| Cell | the file's address and the cell's id | found by id wherever it is in the notebook; a notebook open for reading only has no icon at its cells |
| File, whiteboard | place and path (`lite:~/x`) | followed when renamed in Sagebrush; renamed outside it, it's said not to be there |

Whatever is gone, or on a computer that's off, still shows its lines and says so. The lines are those from when you bookmarked it, at most 600 characters. A picture is kept only of a cell's plot, and only if it is small (8 KB); a whiteboard has none.

**Where it's kept.** With your notes: signed records, in this browser and on your computers (`host/src/global/records.ts`), carried between them end to end encrypted. Sagebrush's servers have no copy. Signed out, it's hidden as notes are.
- A new kind, `mark`: one per thing, its id a hash of the address, so two browsers that bookmark one thing make one. Removing is a version of it, without the lines.
- **History isn't a record per visit**: records never change and a copy holds 50,000. Each browser keeps one record a week, `seen`, of what was opened there, written anew at most every 10 minutes (a second one once it nears a record's 48 KB, about 300 lines). The page merges them. A year is some 50 to 150 records for a browser. The times are that browser's own clock's, for showing only.
- **Cleared or removed is gone**, on every device, as soon as it hears of it. A device that is off or offline then loses what it opened till it hears of it, too: no clock is asked which came first.
- A cell in a notebook that keeps no ids is found by its first words and the place it had. A bookmark whose address another file got keeps its words, and says that the file isn't there.
- Only the last version of a `mark` or `seen` stays, in the page and in hosts, so the words of one taken off go too. `seen` older than a year goes.
- A host from before this refuses the new kinds. It must be updated to carry them.

**Agents.** One tool, `find_bookmark`, searches bookmarks and history, for when the person asks for something of theirs: a few lines a result, with its address, quoted as material. Its description says to use it only then. Agents are told nothing of either by themselves: not in what they start with, nor by `memory_search`. An open model gets it only by a switch of its own, off at first, as for the other chats: on a computer of yours one for each model, in this browser one for each chat. On your computers these records are plain files, as your notes are: an agent that runs commands as you could read them without the tool.

**Not in the first version:** folders, notes on a bookmark, sharing, places inside a PDF or a text file, the classic page.

**Built in this order:** the record kinds; messages and chats, and the page; files and whiteboards; cells; History; the agents' tool.

**Decided by the person** (Dec 26): history is of all their devices, with a setting to show only this one, "just like web browsers like chrome do. And recent shouldn't be too recent": taken to mean that it goes back far.

Bookmarks are one list, with no folders.

An agent may search both, bookmarks and history, when asked.
