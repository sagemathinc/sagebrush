# This host's files

The host runs as the person's own OS user, with the rights of their ssh session. Its files are that user's whole
filesystem, reached two ways:

- **the person's clients** (a browser, the terminal client, the app), with the `fs.*` verbs (`src/verbs/fs.ts`);
- **the host's agents**, with the file tools over MCP (`src/tools/file-tools.ts`).

## The one rule: the host's own folder is never reachable

The host's folder (`~/.sagebrush-host` by default) holds its keys, the devices paired with it, its admin token and
its conversations. Anything that read it could act as the host. So for every operation (read, list, stat, write,
mkdir, move, copy, trash, watch, search) a path is refused if its real path is inside that folder. That includes a
path through `..` and a link elsewhere that leads into it. Listings and searches never show it.

What this protects against is a client's or an agent's request. The person's own processes run as the same user and
can read the folder directly; isolation profiles (separate users, containers) are what separate agents from it more
strongly.

## Nothing is lost by a file operation

- A write goes to a temporary file beside the target and is renamed over it, so a reader never sees half a file.
- With an etag (`fs.write`) or a revision (`write`, `edit`), the write is made only over the version that was read;
  otherwise the answer says it changed, with its etag or revision now.
- Moves, copies, restores and creates never replace anything that exists.
- The root, the home folder, and any folder holding the host's are never moved or trashed.
- The Trash keeps each item whole, with where it came from; a restore beside a newer file of the same name gets
  "NAME (restored)".

## Errors

A refusal is JSON-RPC error `-32004` (`ERR.FILE`) with `data.reason` one of `not_found`, `exists`, `conflict`,
`not_a_folder`, `is_a_folder`, `not_empty`, `denied`, `too_large`, `refused`, and a message a person reads.
Parameters that aren't what a verb takes are `-32602`.

## Folder watches

`fs.watch {path}` tells only the connection that asked of changes in that folder (`fs.changed {path}`, debounced, not
recursive). One OS watch serves every connection watching a folder. A connection watches at most 50 folders, the host
at most 500. A connection's watches end when it closes; a folder that is removed ends its watch.

## Addresses (the agents' tools)

An agent names a file by address: `<place>:~/path` under the home folder, or `<place>:/path` anywhere on this host
(`<place>` is this host's place name, from its name). A bare path, another computer's place, or `cloud:` (not on
hosts yet) is refused, with the address to write instead. `read` gives a file's revision; `write` over an existing
file and `edit` take it as `expected_revision`.
