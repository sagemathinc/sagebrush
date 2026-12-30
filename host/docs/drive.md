# A host's folder in the person's cloud

One folder of a host is saved to the person's account on a Sagebrush site, encrypted on the host, so the browser can
list it and open its files while the host is off, and so it can be put back on the same host or another. Off until the
person turns it on. The host is the only writer: the copy follows the folder, never the other way round.

The parts: `host/src/drive/` (the host), `web/cloud/hostdrive/` (the site's account side, the same code on the hosted
site and on a self-hosted one), `web/cloud/store/` (the store, sb-store), and the page's
part: `web/agents/page/host-drive.ts` and `web/workspace/hostlink/{copy-access,copy-keys,host-copy}.ts`.

## Who makes the volume, who holds its key

1. In the browser, on the site the person is signed in to, they choose a folder. The host is asked first whether it
   reaches that site (`drive.reach`): an address such as `http://localhost:8080` is the browser's own machine, and may
   be nothing, or something else, to the host. If it doesn't, the page says so and nothing more happens. Then the host
   measures the folder (`drive.look`) and the page says how many files and how much; nothing is sent before they press
   "Save in Cloud"; what's sent then is the folder that was measured, as it was measured (with `.git` or without).
2. The browser asks the site for a place for this host (`POST /api/drive/v1/hosts`, by the session). The site makes one
   volume per account and host, with a storage limit, and answers its name and a **grant**: a random secret that lets
   its holder ask for short-lived write access to that one volume. The site keeps the grant's SHA-256 only.
3. The browser hands the site's address, the volume and the grant to the host over their paired, end to end encrypted
   channel (`drive.on`). The host asks for its first credentials before it keeps anything: refused, or the site not
   reached, nothing is on, and the page has the site take the grant back.
4. The host makes the volume's password (32 random bytes), and keeps it and the grant in `drive/drive.json` in its state
   folder (0600). The password never goes to the site.

## Credentials

- **The host writes** with credentials the site mints for its grant (`POST /api/drive/v1/token`): this volume only,
  short-lived, no deleting. They're in memory only: given to the saving process on its standard input, never in a file,
  an argument, an environment variable or a log line. An agent's process and tools are never given any of it.
- **The browser reads** through the site, by the person's session (`GET /api/drive/v1/object?host=…&key=…`): the
  site has the read access, and the browser never holds a store credential. The bytes are ciphertext.
- **The browser's key**: a paired browser asks the host for the password (`drive.access`) while the host is on, and keeps
  it on this device, sealed with a key that can't be exported. It's forgotten with the host, and at sign-out.
- **The account's key chain**, where the account has one (Settings, "Browsers and recovery"): a paired browser that has
  the account's keys seals the password under them too (`hostlink/copy-keys.ts`), as My files' own key is kept: a row at
  the site for each time the keys changed (`web/workspace/e2e/volume-key.mjs`), signed by the browser. Every approved
  browser opens the copy with it, whether it ever met the host or not, and so does one that came in with the recovery
  code. When a browser is removed, or the code replaced, it's sealed again for those that stay. What is sealed names the
  host it's for (`e2e/host-secret.ts`): it opens as that host's copy only, and never as a key of anything browsers write
  to. The site takes such a row for the account's own copies only, with a sign-in confirmed in the last 15 minutes; until
  then the page says that only paired browsers open the copy, and asks. The rows go when the copy is deleted. An account
  without a key chain: nothing of this, only paired browsers open its copies.

## What the server can see

That this account has a host with this id, when it saves, from which address, how many objects of which size, which
objects a browser reads, and how many times the copy's password is sealed under the account's keys, never what's in
there. Not the host's name, the folder's name, any file's name, size or bytes: everything stored is encrypted and
authenticated (the restic v2 format) with keys made on the host. A server that lies can withhold the newest version or
show an older one; it can't change a file. Each version has its time inside it, later than that of the one before, so an
older one under a newer number is known for what it is. The browser refuses a version older than one it has seen, in any of
its tabs, also where the site says that nothing changed since. A host doesn't put one back that's older than the browser
knows of; the host that saved it goes by its own last save, too.

What a copy is of (the host's name, the folder, the home folder) and its number and time are sealed in HEAD with the
copy's password, bound to that version (`host/src/drive/about.ts`): a browser that never met the host goes by it, and
notes the newest time it has seen for each host. One that's older isn't opened, and Files says so. A browser that never saw
this host's copy before has nothing to compare with: it shows the time that's inside the copy, for the person to judge.

## When something is lost

- **A stolen host**: "Turn off" in the page (it needs only the site) ends the host's access.
- **A removed host** (forgotten in the browser): the page asks whether to delete the saved copy too. Kept, it still takes
  its place at the site, and opens in the other browsers paired with that host, and with the account's keys in this one.
- **The host and every browser**: with a key chain, a new browser and the recovery code open the copy, and it can be put
  back on another host. Without one (or without the code) the password was only there, so nobody can open the copy, the
  site's owner included.
- **A browser removed from the account** has no session, so it reads nothing from the site, and nothing is sealed for it
  any more. The password of a copy it had stays the same: to change that too, delete the saved copy and save again.
- **A sign-out everywhere** ends what was given for putting a copy back, too. A host that saves its folder goes on: "Turn
  off" ends that.
- **A signed-out browser** has no session, so it reads nothing from the site, and the kept password is gone from it.
- **A removed device** (unpaired at the host): to be sure it can't open the copy, turn off, delete the saved copy, and
  turn on again (a new volume, a new password).
- **Agents on the host** run as the person's own user (files/place.ts says what that means): isolation from the host's
  state folder is the isolation profiles' work, not this one's.

## In Files

The host's line says "saved in Cloud" and when, in place of "connected"; the folder is chosen, measured, paused, turned
off, put back and deleted from its menu. While the host can't be reached, the page asks the site whether there's a copy
(one small request), and if so the line says "offline · read only copy" and when it was saved: the saved folder opens in
its place below the home folder, its files open read only and can be downloaded. Nothing is written anywhere.

- A file in the saved folder has "Earlier versions…" in its menu, whether the host is on or off: how it was at each save
  that changed it, the newest first, to look at or download. Each version of the copy names the one before, and the
  browser goes back from one to the next, a part at a time (`hostlink/host-copy.ts` `earlier`). Two are told apart by
  their bytes, not only by size and time, which a program can leave as they were. Nothing on the host is changed. A file that isn't in the folder any more isn't listed, so what it was can't be looked for this way yet.
- A file read from the host itself is never replaced by the copy's, which may be older, whatever shows it (a text, a
  picture, a board): it stays, and says that the host isn't connected. What the person typed and
  isn't saved is never compared with the copy: it waits for the host.
- The host back, everything shown is the host's again, an open file included.
- A file is fetched in the store's own objects, up to 16 MB each, even when the file is small; what was fetched is kept
  in memory (48 MB at most) while the page is open.
- When the copy was saved, as the host's line says it before the copy is opened, is the site's word.
- The copies of hosts that aren't paired with this browser have a place there too, when the account's keys open them.
- Where the site has no place for hosts' folders, or not for this account, nothing of all this is shown, also when a host
  has a folder saved.

## What is saved

The files of one folder: names, bytes, modification times and permission bits. Left out, and said:

- folders that programs make again: `node_modules`, `__pycache__`, virtual environments, `.cache`, tool caches and any
  folder marked with a `CACHEDIR.TAG`; what the person adds to the list: a name, a pattern of names (`*.iso`), or a path,
  where a star stands for a part of one name (`runs/*/*.tmp`). `/data` is the one at the folder's top alone, and
  `/ data/`, between slashes, a path with a space at an end. (A host put back to a version from before these two doesn't
  know them: it saves that folder again.)
- a home folder's own settings, where sign-ins and keys are: the names right in it that start with a dot, and `Library`
  (macOS) or `AppData` (Windows), also when the folder that's saved is one above the home folder. None of them can be
  chosen as the folder itself. Putting a copy back goes by the same rule (`host/src/drive/settings.ts`).
- `.git`: the person's choice, off at first: a repository's packs are rewritten often, are often big, and are usually
  somewhere else already. What isn't pushed anywhere else is only on the host then; the page says so where it asks.
- links, sockets and devices; files over 64 MB (the browser's own reading limit). Each is counted, and the first of
  them named.
- always, whatever the list says: the host's own state folder, and the one it hands its agents' files in.
- the files right in a folder when these, and the folders in it that have something to save, are more than its list can
  have (64 MB of names, times and pieces: some 300,000 files, fewer with long names): counted, and the folder named, before
  anything else. The folders in it are saved, and so is everything else.
- what can't be read now: counted, and the version that was saved before stays. A folder or file that has another name by
  now stays under the old one until it can be read, unless something new has that name. (It's known by its inode and when
  that was made. When the host's list of what it saved is lost these aren't known: then what's gone from the folder stays
  when it may be a folder or file that can't be read, or one that grew past 64 MB since the last save, as long as that's
  there.) A file that was moved into such a folder since the last save
  isn't seen there: it leaves the current version, and stays in the ones before.

Nothing that's saved leaves the copy because of a limit. When something of the last version is still in a folder that has
too many files by now (under its name there, or moved into it; known as above), the save stops before anything is sent, and
says which folder it is: with fewer files in it, or left out by the person, saving goes on. So does a save whose version, with
what's kept of what can't be read, would have more files than can be saved, or more files and folders than can be put back.

At most 300,000 files are saved of a folder. The page says so when they're counted, before anything is sent, with the
folders to leave out so that the rest fits (at most five, and as few files as that takes), and a button that does. A folder that has grown past it since stops being saved,
and says so; its menu has the same choice.

The folder is read by a process of its own, at low priority, one save at a time, in steps of 32 MB (a file bigger than
that is a step of its own; very many small files are about ten steps), so memory stays bounded and a stop loses at most one step. A save starts a minute after the
last change, at least five minutes after the save before it, and once every six hours in any case, since a watch can miss
changes. Only changed files are read; when the host's list of what it saved is lost, each file is read once more, and what
is stored already isn't sent again. What's gone from the folder is taken out of the copy last, after what's new is in it,
and a file isn't written over in the copy before what was in it is saved under the name it has now, so a file that was
moved is in every version there is on the way, also when a new file took its old name. Files whose names were exchanged
go in one step, with nothing else when they're more than a step. Where the new files don't fit beside those that are gone
(in a folder's list, or in what can be put back), they're stored first, in versions that `HEAD` doesn't name, and one step
puts them all in their place. (A move is known by which file it is, as above, or else
by the file's size and time. Not covered: names exchanged among files of more than 128 MB together, a copy made without its time over a
file that was saved, and files of one size and time that were exchanged by copying.) Sending is held to 1 MB/s unless the person chooses otherwise. On a line that
fails, it waits longer each time, up to half an hour.

A folder that is gone or empty, when it had files, isn't taken as "everything was deleted": the save stops and says so
(a disk that isn't mounted looks like this). So does one that finds versions at the site and no HEAD that names the last,
whatever this host knows of them, before anything is written there. Only a first save that was cut off leaves that by
itself: the host keeps note of one (`start.json`) from before it stores anything until HEAD is there, and goes on with it.

A host whose own disk is full goes on saving once it has saved before: the list of what it saved is made from the copy for
that one save, in memory, and each file is read again; the one on the disk, older then, is removed. The very first save
stops there and says `room`, since it can't keep its note. What it can't write down then (when it saved last) it tries
again, and the status says `room`.

## Putting it back

A copy can be put into a folder of a host: the one that saved it, or another. The browser asks the site for a grant that
only reads this one volume, for a limited time (`POST /api/drive/v1/hosts/restore`; turning off, deleting, a sign-out
everywhere and the next one end it), and gives it, with the password, to the host the person chose, over their paired
channel (`drive.restore`). What the site gives out for that grant never lasts longer than the grant. That host keeps
neither. The saving process does the work, at 5 MB/s at most.

- Nothing there is ever replaced. A file of the same size, time and bytes is taken as put back already, so one that was
  stopped goes on where it was (it's read there and compared; none of it is fetched for that); any other file of the name
  stays, and is counted and named.
- What can't be put back is counted as missing, and named: a file in a folder that can't be written, or whose folder is a
  file or a link by now, or in whose place there's a folder or a link. Nothing is written through a link, wherever it
  leads: a save doesn't look behind it either.
- When it's the disk that fails (no room, no inodes, a quota, an error of its own, read only), it ends there and says so;
  another time goes on from there, a flush that failed included. So also when it's a file that's there that can't be read
  for that. Bytes and inodes are looked at before it begins, for what can be put there.
- A file gets its name once its bytes are on the disk. Small ones are written out up to 8 at once, those already written
  before the line is asked for more. So one that's stopped, or killed, leaves only whole files under their names (after a
  kill, also up to 8 files named `.sb-….restoring`, and one or two empty ones named `.sb-….probe`; no save takes them).
- The work for a file is the same however many are in its folder: the folder's list is read once, and kept while its files
  are read.
- It's done once every file, every folder it's in and those above them are written out to the disk, and, for this host's own copy, once that
  is written down in the host's own folder.
- Bytes, times and permission bits come back; what wasn't saved (links, big files, `node_modules`) doesn't.
- Nothing is written among a home folder's settings, whether the folder chosen is the home folder, one above it, or a
  link to either. They're counted and named; a folder among them can't be chosen. In any other folder they come back.
- A name in the copy that isn't one, an older version than the last one known of: refused.
- This host's own copy, put back into the folder it saves: from the moment that's asked for, nothing is saved from there
  until the copy is whole again, since what isn't back yet would be taken for deleted. So also when it was stopped, never
  began, couldn't write a file, or the host was stopped or started again, at any moment. The status says `restore` as the
  reason. It ends in two ways: all of it is there, or the person says that what isn't there isn't wanted
  (`drive.save {emptied: true}`).
- 5 MB/s is the most, not only what's usual: a higher rate, or none (0), is refused.
- The host it's put back on doesn't go on saving there: only the host that made a copy writes to it. A host that takes
  another's place is turned on by itself, with a copy of its own.
- It takes a browser that has the password: one that was paired with the host that saved it, and hasn't signed out or
  forgotten it, or one that has the account's keys.

## At the storage limit

The site gives each host's volume a limit (20 GB unless the site's owner sets another), and the store refuses a write
past it. When the site's owner changes it, it holds for each host from the next time that asks for access. An account has
copies of at most 20 hosts, and 40 with the ones still being deleted, and makes at most 5 new ones a minute. Saving stops at the limit,
the page says so, and what is saved stays readable. Nothing is ever deleted to make room. Older versions of files count:
nothing prunes them yet. Until then, room is made by deleting the saved copy and saving again.

## Turning it off, deleting

Pause stops saving and keeps everything. Turn off ends the host's access as well; the saved copy stays, readable from
the browsers that have its key. Delete removes the copy from the store, and what opens it from the account's keys; a write that was on its way then is waited for, by
the site's daily job, before the copy counts as gone. When the store can't be told, the site says so and keeps note of it:
the same asked again, the host's next access or the daily job tells it. Deleting the account deletes every host's copy,
also while this is turned off for the site. Deleting everything one has shared doesn't: the account goes on, and so do they.

## The saving program

The files are written in the format the sb-cloud program reads (a restic v2 repository under `vols/<volume>/repo/`, and
`HEAD`, moved by compare-and-swap), by the same WebAssembly core the page reads and writes the cloud drive with
(`cloud-core/`), which is part of the host's executable. sb-cloud isn't needed: it can't leave a folder out, and no
build of it is published. It does open these volumes (`web/cloud/hostdrive/test-drive.mjs` checks it where it's given
one), so nobody needs this host to get their files back.

A HEAD lists the repository's index files, one more at each step. Past 200 the host writes them again as few.

## What a site needs

- **Self-hosted**: `sagebrush-server drive --data DIR on`. The store runs in the site's own process, its objects in the
  data folder; its two keys are made then, and kept in `config.json` (0600) with the site's others.
- **Hosted** (nothing is bound yet, and the routes answer 404 until it is):
  - the store Worker (`web/cloud/store`) deployed with an `ADMIN_KEYS` entry for the site, and a `CREATE_PER_MIN` that's
    enough for all its people together (10 unless it's set);
  - `DRIVE_STORE`: a service binding from the site to that Worker;
  - `DRIVE_STORE_URL`: that Worker's public address, which hosts send to (its own `PUBLIC_URL`);
  - `DRIVE_STORE_ADMIN`: a secret of the site, `<id>:<base64url key>`, the same entry (32 random bytes, a new one);
  - `DRIVE_LIMIT`: a rate limit binding with a namespace of its own, 5 in 60 seconds (new copies per account);
  - `DRIVE_ACCOUNTS`: `*`, or the accounts that may use it (taken away, this is off, and what was being deleted still
    goes; without the others above that waits till they're back); and, if 20 GB a host isn't right, `DRIVE_BYTES`;
  - migrations `0025_host_drives.sql` and `0026_host_drive_restore.sql` on the share database.

## The host's verbs

For the person's own paired clients only (a browser, the `sagebrush-host` program, an app), never another host, never an
agent.

| | |
|---|---|
| `drive.status {}` | on or off, the folder, the state, the last save, what was left out; stopped by folders with too many files: which (`full`) |
| `drive.reach {site}` | whether the host reaches that site, and it's one that takes hosts' folders; 5 s at most |
| `drive.look {folder, git?, skip?}` | how many files and bytes would be saved, which folders have too many files when the last save stopped for them (`full`), and which to leave out so that the rest fits (`leave`); reads no file, sends nothing |
| `drive.on {folder, site, volume, grant, …}` | start saving this folder there |
| `drive.set {paused?, git?, skip?, rate?}` | pause or go on; what is left out; how fast |
| `drive.save {emptied?}` | save now; `emptied`: the folder is empty on purpose, or the rest of its copy isn't wanted back |
| `drive.access {}` | the site, the volume and its password, the folder and the home folder, and the number and time of the last save, for a browser to read it |
| `drive.restore {folder, site, volume, grant, password, …}`, `drive.restoreStop {}` | put a copy into a folder here, or stop |
| `drive.off {}` | stop, and forget the grant (the password stays, so the same copy can go on later) |

The host sends its clients `drive.changed` with the status, at most twice a second.
