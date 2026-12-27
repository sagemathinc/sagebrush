# This host's files

The host runs as the person's own OS user, with the rights of their ssh session. Its files are that user's whole
filesystem, reached two ways:

- **the person's clients** (a browser, the terminal client, the app), with the `fs.*` verbs (`src/verbs/fs.ts`);
- **the host's agents**, with the file tools over MCP (`src/tools/file-tools.ts`).

## The one rule: the host's own folder is never reachable through Files or the host's file tools

The host's folder (`~/.sagebrush-host` by default) holds its keys, the devices paired with it, its admin token and
its conversations. Anything that read it could act as the host. So for every operation (read, list, stat, write,
mkdir, move, copy, trash, watch, search) a path is refused if it, or its real path, is inside that folder: as
configured, as it was when the host started, or as it is now. That includes a path through `..`, a link elsewhere
that leads into it, and a link whose target is gone but whose text names it. A path that exists but can't be
resolved is refused. Listings and searches never show it, and a listing tells only the link itself (no size, no
target) for a link that leads into it. The folder, or any folder holding it, is never moved or trashed.

**What this rule binds, plainly:**

- It binds **the `fs.*` verbs** (the person's clients) and **the host's own MCP file tools** (`ls`, `read`, `write`,
  `edit`, `search`, `copy`, `move`, `trash`). Nothing else.
- It does **not** bind Claude Code or Codex themselves. They run as the person's own user with their own shells and
  file tools, and with permissions skipped (the host's stated model: the host is the person's trust boundary). An
  agent can run `cat ~/.sagebrush-host/host-keys.json` in its shell, and read the admin token and its tool token the
  same way.
- It does not bind any other process of the person's user, which can read the folder directly.
- What keeps agents out of the host's folder is an **isolation profile** (agents as separate users, in containers, or
  in microVMs), not this rule.

## Nothing is lost by a file operation

- A write goes to a temporary file beside the target and is renamed over it, so a reader never sees half a file.
- With an etag (`fs.write`) or a revision (`write`, `edit`), the write is made only over the version that was read;
  otherwise the answer says it changed, with its etag or revision now. An etag is the file's inode, size, and both
  of its times, so a change in place that puts the modification time back is still a change. The file is checked
  (its etag, and its bytes' digest between two checks of the etag), then taken aside in one step and compared again
  (inode, size, modification time and digest) before the new bytes go in, without replacing anything that appeared
  meanwhile: a write made by someone else during ours wins, and ours says conflict. Nothing is removed on a guess,
  and nothing is copied then removed: the version taken aside is removed only once it's proven to be the version
  read, under a read lease (Linux): the lease is granted only while no one has the file open for writing, and while
  it's held no one can open it for writing, so nothing can be written to it between the proof and the removal.
  Someone holding it open for writing means it can't be proven: both are kept. Not removed, it's renamed back
  (never copied, so a full disk or a size limit loses nothing), and ours is taken back the same way (removed only if
  proven byte for byte ours; a save through the name, a new file there or ours changed in place, keeps the name);
  whatever can't go back at the name is kept beside it as "NAME (kept)", and ours says conflict. The etag answered
  is our own file's (the fstat of the descriptor we wrote it through, kept open; never a stat of the path, which
  another writer's save may name by then), checked byte for byte ours; a save through the name into ours meanwhile
  makes it the etag ours had before it was placed, which matches nothing. So a save through the name at any moment is
  another version: a write with our etag over it is a conflict, and both are kept. Where a lease can't be had (macOS, a file the host's user doesn't own, a disk without leases), best
  effort: the version is proven, removed, then looked at once more through its descriptor, and a save landing in
  between is written back if the disk allows, else the answer is an explicit error. A file whose version can't be
  checked by its bytes (over 256 MB, or
  not readable) isn't replaced with an etag. The etag answered is the file's after the write. (For that moment the
  name is absent; a plain write with no etag is a single atomic rename.) A failure after
  a file is taken aside (a write's, a move's or a trash's) puts it back.
- **Where hard links are unavailable** a guarded write (or a new file, or a move) may refuse; it never removes or
  overwrites a file it did not create. Ours is never written at the name: it's put there whole, by a hard link or a
  rename in one step that never replaces; a disk with neither refuses before anything is touched. Once ours is in,
  and at every cleanup step, anything else at the name (another's save, a new file there or written into ours) is
  kept, there or beside it as "NAME (kept)", and the answer is a conflict (a new file: exists) or an explicit error,
  never success. A failure removes only our own temporary names, and only while they are still ours.
- **The contract for saves made while a guarded write runs.** Writes through a file descriptor opened before or
  during a guarded write are detected best-effort. A save made through the file's path is never silently lost. On any doubt
  both versions are kept and the answer is a conflict.
- `edit` needs the revision read (`expected_revision`); a string found twice, overlapping or not, is ambiguous.
- Moves, copies, restores and creates never replace anything that exists, however late the name is taken: where the
  system has it (Linux's `renameat2` with `RENAME_NOREPLACE`, macOS's `RENAME_EXCL`), in one step that fails if the
  name is taken; else a file is taken aside, then linked at its new name (which fails if the name is taken), and a
  folder's new name is reserved by making it first, then used only if it's still that empty folder. A save to a file
  while it's moved stays at the old name. A trash moves only the entry it counted: one replaced meanwhile is a
  conflict.
- A move or a trash across disks is refused (copy, then trash the original), so nothing is ever half moved; a link is
  moved as the same link (its text kept, byte for byte), so a relative link means what it meant, and a link moved to
  another disk is refused too. A copy of a link is a link with the same text (dangling or not).
- A copy is bounded (50,000 entries, 4 GB), counted before anything is copied, and runs without holding up the
  host; if what it copies is swapped for something else meanwhile, the copy is removed and refused.
- The root, the home folder, and any folder holding the host's are never moved or trashed.
- The Trash keeps each item whole, with where it came from; a restore beside a newer file of the same name gets
  "NAME (restored)".

## TimeTravel's versions

(Not in this version: `web/workspace/tt-on.ts`. Each browser keeps its own versions, and a host has none of these calls.)

The past versions of the files, notebooks and boards that paired browsers edit are kept in the host's own folder
(`history/`), and every paired browser shows all of them. Nothing of them is written beside the files, and they go to no
server and no other host. They are the host's, as its files are: whoever is paired with it sees them.
- A browser sends its versions (`history.add`) and keeps its own copies. A version counts as kept only once the host has
  read it again from its disk.
- A file renamed or moved with Files, or by an agent's tool, keeps its versions; so does one put into the Trash and back.
  One moved by another program is known again by its contents. A copy starts with none.
- Uninstalling leaves them there (see [install.md](install.md)); a file deleted for good leaves its versions behind.

A history has a random name, given with the file before its first version, and belongs to that file: a browser that was
away says by it which file its versions are of, whatever the file is called by then. A history can be read by its name
too, for a file that was moved to another host or to My files, whose versions go there after it.

So that a long history opens at once, browsers also keep snapshots beside it: what the file was at some of its versions,
whole. The host only keeps and gives them, and a history without them reads the same.

`history.read {path}` or `{h}` lists what a history has by name and size (`snaps: true`: its snapshots too; `as`: the name
a file without versions will have), `history.get` gives the files asked for, and `history.which` says which files have
versions. `history.put` and `history.add {path, h?}` send some, `history.snap` a snapshot, and `history.watch` tells of new
versions. Limits: 256 MB unpacked for one file's versions, 64 MB for one packed part, 16 MB for a snapshot (64 MB unpacked).
Where a file has 2,000 of them, or 2 GB, every second older one goes as a new one comes; no version is lost with it.

## Sizes

One verb call carries at most 8 MiB (8,388,608 bytes) of a file's bytes (`fs.read` gives a slice and `more`;
`fs.write` refuses a byte more), so a request or reply always fits the channel. The agents' `read` gives at most about 56,000 characters of
lines (less for a long address, so the answer, its continuation and its revision always fit) and says where to go
on; a line is cut at 2,000 characters, never in the middle of one; any line of any file up to 256 MB can be read, with its revision.

## Errors

A refusal is JSON-RPC error `-32004` (`ERR.FILE`) with `data.reason` one of `not_found`, `exists`, `conflict`,
`not_a_folder`, `is_a_folder`, `not_empty`, `denied`, `too_large`, `refused`, and a message a person reads.
Parameters that aren't what a verb takes are `-32602`.

## Folder watches

`fs.watch {path}` tells only the connection that asked of changes in that folder (`fs.changed {path}`, debounced, not
recursive). One OS watch serves every connection watching a folder. A connection watches at most 50 folders, the host
at most 500. A connection's watches end when it closes; a folder that is removed ends its watch. A folder removed
and made again, or replaced by another, is told as a change and watched on (the new folder checked as a new watch
would be); one replaced by a file, or by a link into the host's folder, ends its watch. A folder is known by its
device, number and birth time, so one given a removed folder's number is still another. A folder moved with its
parent isn't told by the system: every watch is checked every 2 seconds, and when a client watches it again.

## Addresses (the agents' tools)

An agent names a file by address: `<place>:~/path` under the home folder, or `<place>:/path` anywhere on this host
(`<place>` is this host's place name, from its name). A whole path (`/home/me/x.py`, as the note of what is open beside
the chat gives it) is this host's file of just that name. A relative path, another computer's place, or `cloud:` (not on
hosts yet) is refused, with the address to write instead. `read` gives a file's revision; `write` over an existing
file and `edit` take it as `expected_revision`. A notebook (`.ipynb`) is read, edited and written as Markdown text, its
code cells `{code-cell}` fences, as in the page: a cell left as it was keeps its outputs. One whose cells that text
wouldn't give back exactly stays its JSON.
