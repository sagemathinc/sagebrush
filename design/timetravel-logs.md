# TimeTravel in every browser

TimeTravel is like git or Mercurial, but automatic, at a high resolution, and per file.

**Status:** the format, the index and the merge are built and tested as pure code (`web/workspace/tt-logs.ts`, `tt-names.ts`, `tt-history.ts`). The hook into the sync is designed here and not built. Until it is, a history is only in the browser it was made in.

## In short

- **One central place**, like `.git`: `.sagebrush/history/` in the person's encrypted drive, or in a host's private folder. Nothing is written into the files, and nothing lies beside them. `.ipynb` and `.board.json` stay the ordinary files they are.
- **Each browser adds only to its own logs**, so no two browsers ever write one file. A reader takes all logs together, and patchflow merges them.
- **An index says which history a file has.** A rename in Sagebrush changes the index, as `git mv` does. A move outside is found by content. Nothing is guessed.
- **The server learns nothing new.** Logs go up in the same commits as the files, as encrypted pieces, never by themselves.

**Why not git itself?** It keeps whole files. 1,000 edits of a 1 MB notebook (measured, one commit each):

| Notebook | git | git after `gc` | these logs |
|---|---|---|---|
| mostly pictures | 696 MB | 10.9 MB | 0.06 MB |
| all text | 239 MB | 3.0 MB | 0.2 MB |

The logs don't keep outputs, only what was typed; git keeps the file. In an encrypted drive git's packing would also have to be done by a browser.

## What has a history

A notebook or whiteboard, from its **first edit in Sagebrush**. Text files follow when their editor records one. Not every file of a volume: files that programs, agents or uploads write have none, whether there are ten or ten million. Opening a file starts none.

## The files

```
.sagebrush/history/doc/ab/cd/<history>/     one file's versions
.sagebrush/history/names/h/ab/c/            the index, by history
.sagebrush/history/names/p/ab/c/            the same lines, by the path's SHA-256
.sagebrush/history/names/s/ab/c/            histories whose file is gone, by its last contents' SHA-256
.sagebrush/history/names/moves/             folders renamed
    <log>.<k>.jsonl.gz                      in each: a part of one browser's log
    <sha256>.big.gz                         a long text (a picture), once
```

- **Names say nothing:** random ones, or hashes, and inside the encrypted tree anyway.
- **A line has an id.** Lines are read as a set: their order, duplicates and later repacking don't matter.
- **Parts:** the last one is rewritten until it is 16 KB, then a new one starts. 16 of about one size become one, up to 4 MB, and those are never rewritten. So a year of work is a few dozen files.
- **Large drives:** made for a million histories. The index has 4,096 pieces of each kind, about 250 lines each at that size. Opening a file reads two or three. Renaming a folder of 100,000 files is **one line**; paths said before it are read with it. (Tested with 100,000.)

## Which history a file has

What is said last holds. "Last" is the number of the commit it was said in: a browser can only commit on top of what is there, so these numbers order everything without a clock.

| What happens | History |
|---|---|
| Renamed or moved in Sagebrush, a file or a folder | one line; same history |
| Two browsers rename one file at once | the later commit holds, in every browser. The drive then has both files; the other one starts a history of its own at its next edit |
| Moved by another program | found: a history whose file is gone, and one new file with exactly its last contents |
| …and edited at once, or two files or two histories fit | not guessed. The person links them |
| Replaced or changed by another program | one step, "Changed outside Sagebrush" |
| An older version put back (git, a backup) | one more step |
| Copied | none until its first edit; then its own, marked as copied from the other |
| Deleted | the history stays, listed as one whose file is gone, until the person forgets it. Trash has no say in it |
| Put back at its path, or from Trash | has its history again |
| A new file made at a deleted one's path | its own history. (Made by another program: a step in the old one, as in git) |
| Two browsers begin a history of one file at once | the second to commit adds its versions to the first one's |

**A gap to know:** a file is noticed as gone by a browser that saw it before. If it goes while no browser that knew it is around, it is still listed under "file gone", but not found by content.

## Versions, without clocks

- A version names those it was made on, and its id is later than every one its browser had seen. That is patchflow's own order.
- The time shown is `wall`, the clock of the browser that made it. No clock is compared with another. (Today's panel shows the id's time. With several browsers that can be another browser's wrong clock, so the panel must change to `wall`.)
- **Which file is which version:** with each push a line says "the file with this SHA-256 is the document at these versions". A file with other contents was changed outside.
- **One outside edit is one step, once.** Its id is made from the versions before it and what the file says, so every browser that sees it makes the same step.

## Two edits at once

1. Each side is made one version, then the two are merged by patchflow from the versions both files were made from.
2. **The merged file is taken by itself.** Different cells: silently. The same cell, or a cell one deleted and the other wrote in: both texts are kept, the person is told which cells, and TimeTravel has both versions.
3. **Results** (outputs) aren't in the history. They come from the file whose cell has the merged text, else the cell has none: an old result beside new code would be wrong.
4. **A conflict copy, as today, only when the history can't tell:** something of it is missing, the two have nothing in common, the file has two different histories, or the kind of document has no merge rule.

Whiteboards need the notebook's merge rule given to their codec. It works on their records (tested); without it they get a conflict copy.

## When something goes wrong

| | |
|---|---|
| A log cut short or changed | what can be read is; the rest is said to be missing. The file is never affected |
| A log lost | every browser that has those lines writes them into its own log at its next push |
| …and no browser has them | versions made on them can't be shown, until the next place where the whole document is written down (the first of each log, then every 256 KB of steps). Nothing is merged by such a history |
| Two tabs of one browser | one log, written by the tab that syncs; each tab's versions have their own ids |
| Storage wiped | a new log name; the old log is still read. Versions never sent are gone, as the edits themselves are |
| Storage copied to another machine | two browsers with one log name: the second to write finds a log it didn't leave so, and takes a new name |
| An older app's tab | must not see the folder as files (see Order, 1) |

## Commands

In a terminal, and as buttons in TimeTravel. On a host they work on that host's histories.

| `sagebrush history …` | Does | In git |
|---|---|---|
| `list [FOLDER]`, `list --gone` | files with a history, their sizes, by page | `ls-files` |
| `log FILE` | its versions | `log` |
| `show FILE --at V` | one version | `show` |
| `diff FILE --at V [--to W]` | what changed | `diff` |
| `restore FILE --at V` | puts it back, as a new step | `restore --source` |
| `link FILE HISTORY` | this history is that file's | (none) |
| `export FILE` | the file and its history, one file (`.sbreplay`) | `bundle` |
| `forget FILE` | deletes the history for good; asks; not for agents | (none) |

`log` is added and `show` shows one version, because that is what a git user will type.

**Forget:** the history goes from the drive at once and from each browser when it next syncs. That it was forgotten stays written down, so a browser that was away can't bring it back. **What it can't do today:** the drive keeps older states, and nothing prunes them yet; until something does, the encrypted old logs are still in them. The dialog has to say so.

## The hook into the sync (next)

- **When:** a push of files takes along every line that isn't in the drive yet. Lines alone never start a push, so no more is seen than for the files. After a push made of an old state fails, it is planned again.
- **What is kept here:** versions stay in IndexedDB as today. The pieces read of the index and of open files' histories are kept as a cache, and let go like files. A history that is in the drive no longer has to stay on the device for good.
- **Reading:** at opening TimeTravel, and at a merge. Opening a file never waits for its history. 10,000 versions take 0.4 s to read and open.
- **Files here before this:** their local history is sent as it is, with the first push after their next edit.
- **Errors:** a piece that can't be read is an error, never "no history": then nothing is begun and nothing merged.

**Order:**
1. Every browser leaves `.sagebrush/history` out: not listed, not pulled as files, never taken as removed. This has to be out before anything writes there. The core's `diff` should skip the folder instead of listing it.
2. Writing and reading the logs; the panel shows all browsers' versions, with `wall`.
3. Merging, instead of conflict copies.
4. The commands, `--gone` and link in the panel.

**Hosts:** the same layout in the host's private folder, written by the host program, which gets versions from the browser over the paired connection. Agents on that host can read and change it, as they can the files. The host has no index of its files' contents today, so finding a moved file there needs the file's SHA-256 kept with each push, as here.

**Also:**
- *Pictures:* attachments of cells are in the history, each once. A whiteboard's history has its pictures' names and sizes only; for another browser to show a removed picture, its bytes have to go in as long texts too.
- *What ran* (the execution journal) is in the same history and goes along: hashes of files, times, no outputs. "Resume from here" in another browser works if the files it read are there, and says so if not.
- *Limits:* one version of at most 16 million characters. Anything longer stays in its browser and is said. No limit on how many versions there are; they count towards the person's storage.
- *Publishing* makes a new, anonymous history, as today. Nothing of the logs is in it.
- *Backups* copy the folder like any other. A ZIP has the files alone, unless histories are asked for.
- *The passphrase lock:* what is kept in the browser is locked with the files' contents. While locked nothing of a history is read, written or begun.

## How it's proven

`test-tt-logs-model.mjs`: random runs of three browsers, their clocks 9 days apart, each with two tabs and long times offline. Files are edited, renamed (folders too), copied, deleted, put back, linked and forgotten; other programs change, move, copy, delete and replace them in the drive; storage is wiped or copied; log files are lost, cut short or changed. At the end:

- all browsers show the same files, histories and versions, each version with the document its maker saw;
- every word typed is in some version, except in a forgotten history, or where no browser and no file had it any more;
- a merged file has every word either side typed, except what another program had already taken out of the drive's file;
- each file is what its history says, no browser wrote another's log, and one more sync writes nothing.

`test-tt-logs.mjs`: each piece by itself, a part cut at every byte, and a drive of 100,000 histories.
