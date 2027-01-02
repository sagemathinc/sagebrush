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
   reached, nothing new is on, and the page has the site take the grant back: what was on before goes on.
4. The host makes the volume's password (32 random bytes), and keeps it and the grant in `drive/drive.json` in its state
   folder (0600). The password never goes to the site.

## Credentials

- **The host writes** with credentials the site mints for its grant (`POST /api/drive/v1/token`): this volume only,
  short-lived, no deleting. They're in memory only: given to the saving process on its standard input, never in a file,
  an argument, an environment variable or a log line. An agent's process and tools are never given any of it.
- **No plan now**: the site refuses the host's grant with a 503 whose JSON has `room: {max, reading_only: true}`. The host
  stops with `why: "reading"`, keeps the grant, and asks again by itself, at most half an hour apart, so what has changed is
  saved once there's a plan again. The saved copy stays, to be opened, restored or deleted. `GET /api/drive/v1/hosts` may
  have the same `room`, with `used` and its `parts`; a number that's missing isn't known, and none is shown for it.
- **Room in parts**: the host says `{"parts": true}` in its request. A site that gives an account's room in parts answers with
  `may_add`, the bytes that may be added with this access. When the store says it's full, the host asks for the next part at
  once and goes on with the same save; when there's none, or less than what didn't fit needs, it stops with `why: "full"`
  and `whose` (`"account"`, or `"computer"`: the person's own limit for this computer), and asks again at most half an hour
  apart, sending nothing meanwhile. What only goes, or has another
  name now, is saved all the same, beside what waits; a file that waits under another name, or as a copy of the same size,
  keeps what was saved of it. A site that answers without `may_add` is as before.
- **Not finished**: a save goes in steps, and each leaves a version that opens whole. One that stops in between leaves some
  files new and others from before: the status has `mixed`, also after a restart, until a save ends, and nobody calls it saved.
- **The browser reads** through the site, by the person's session and, where the account has a key chain, as one of its
  devices (`GET /api/drive/v1/object?host=…&key=…`): the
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
older one under a newer number is known for what it is, and a newer one under a lower number too: a site that was put back to an
earlier state gives numbers a second time. The browser asks before it opens a version older, by that time, than one it has seen
in any of its tabs, also where the site says that nothing changed since; or another one of the same time; or one with a lower
number, where no time is known. The person's yes ("Open the older copy…") is for that version alone, while the page is open; what was seen
stays remembered. A host doesn't put one back that's older than the browser
knows of; the host that saved it goes by its own last save, too. It says which one it is, and with the person's yes for that one puts it into a new
or an empty folder. A version's time is the latest of the host's clock, one more than the time of the version before it, and one more than that
of the last one this host saved, which it remembers when it's started again.

What a copy is of (the host's name, the folder, the home folder) and its number and time are sealed in HEAD with the
copy's password, bound to that version (`host/src/drive/about.ts`): a browser that never met the host goes by it, and
notes the newest time it has seen for each host. One that's older isn't opened unless the person says so, and Files says that there is one. A browser that never saw
this host's copy before has nothing to compare with: it shows the time that's inside the copy, for the person to judge.
For a folder that's put away with a git worktree in it, that also names a second, small version in the same store: what the
worktree's repository keeps of it (HEAD, the index, a merge under way; `host/src/drive/away-tree.ts`).

## When something is lost

- **A stolen host**: "Turn off" in the page (it needs only the site) ends the host's access.
- **A removed host** (forgotten in the browser): the page asks whether to delete the saved copy too. Kept, it still takes
  its place at the site, and opens in the other browsers paired with that host, and with the account's keys in this one.
- **The host and every browser**: with a key chain, a new browser and the recovery code open the copy, and it can be put
  back on another host. Without one (or without the code) the password was only there, so nobody can open the copy, the
  site's owner included.
- **A browser removed from the account**: nothing is sealed for it any more. The password of a copy it had stays the
  same: to change that too, delete the saved copy and save again.
- **A sign-out everywhere** ends what was given for putting a copy back, too. A host that saves its folder goes on: "Turn
  off" ends that.
- **A signed-out browser** has no session, so it reads nothing from the site, and the kept password is gone from it. What
  it was given for putting a copy back ends with the sign-out: a restore it started that still runs stops, and is started
  again from the page. What another browser was given goes on.
  What a removed browser was given ends with its removal. If that can't be written down just then, it's made up for at the
  next request for the copy, or by the daily job: what is given to a browser names its device, and the key chain is asked.
- **A browser removed from the account's devices** (where the account has a key chain) reads, changes and deletes nothing
  of the copies, also while it is signed in, and after it signs in again: the site asks for one of the account's devices
  each time, and when it can't be checked, that's a refusal. What was given for putting a copy back ends then too. Only
  "Turn off" is done for the sign-in alone, so that a stolen host can be stopped from any browser.
  The copy's password stays the same: if you removed a browser that could open a folder saved in Cloud, sign out
  everywhere, then turn saving off for that folder, delete the copy and save again: that gives it a new password.
- **The host's own signature.** The site gives a host access for its grant and a
  signature by the key that its id is made of: `POST /api/drive/v1/token` with `Bearer hk_…` (the grant with those two
  letters) is answered 401 with `{code: "sign", challenge}`, and asked again with `{pub, challenge, sig}`. Signed is
  `sb-drive/1 access <site's origin> <host> <volume> <sha256 of "hk_…", hex> <challenge>`, Ed25519; `pub` and `sig` are
  unpadded base64url. The site's origin is the one in its settings; a site without one takes no signatures. A challenge is for one use within 2 minutes; the answer to a late or used one is a new one. From the
  first good signature on, the grant alone gives nothing, so what a browser handed over is of no use to anyone but that
  host. That holds for as long as the copy is there, through "Turn off" and "Turn on": the answer is then 403 with the code
  `program`. Put back to an older program after it signed, it saves again once it's updated. A host whose program never
  signed goes on with the grant alone on a site that takes that (`DRIVE_OLD_HOSTS`) and doesn't remove old versions, and gets the same 403 on any other.
- **A device removed from the account's key chain** ends saving by each host that doesn't sign, as whoever was handed such a
  grant can use it: the list says `ended: "removed"` of those, and saving is turned on again there. Hosts that sign go on.
- **Turned on again**, a host's folder gets a new grant. The one before, and what was given out under it, ends as
  the host first uses the new one. If the host refuses, or doesn't use it within 15 minutes, the new one lapses and
  saving goes on as it was; the page says so. "Turn off" ends both.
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
  know them: it saves that folder again.) A virtual environment made in the midst of a person's own files
  (`python3 -m venv .`) isn't left out whole: its installed packages are, and everything else there is saved,
  its few small files too. So with `.cargo`: a project's `config.toml` is saved, its downloads and sign-in aren't.
  **None of these rules takes out what's in the copy.** A folder with files in the newest version that looks like something a
  program makes from now on (a `CACHEDIR.TAG` put into it, a newer Sagebrush with a longer list) goes on being saved, new changes
  too, and the page asks: saved like any other, or left out. The answer is kept for that folder (`drive.made`, `made` in the
  status) until the person changes it; what they leave out goes with the next save, and stays out for as long as the folder looks
  like that: an ordinary folder of that name is saved again, and the word is over. It's known by the list of what's saved, also
  under another name. A folder with a `CACHEDIR.TAG` that never was in the copy is left out, and named before all others.
- a home folder's own settings, where sign-ins and keys are: the names right in it that start with a dot, and `Library`
  (macOS) or `AppData` (Windows), also when the folder that's saved is one above the home folder. None of them can be
  chosen as the folder itself. Putting a copy back goes by the same rule (`host/src/drive/settings.ts`).
- `.git`: the person's choice, off at first: a repository's packs are rewritten often, are often big, and are usually
  somewhere else already. What isn't pushed anywhere else is only on the host then; the page says so where it asks.
- links, sockets and devices. Each is counted, and the first of them named.
- files over 64 MB, where the core has no `Repo.parts`; where it has, see "Large files" below.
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
that is a step of its own; very many small files are about ten steps), so memory stays bounded. While one step is on its way the next is read and sealed, never more than one ahead, so a stop loses at most those two. On a line that's fast enough for all of them to end within a minute, up to four of a step's objects go at once; on a slow one, or once the store has said that it's asked too much, one after the other. A save starts a minute after the
last change, at least five minutes after the save before it, and once every six hours in any case, since a watch can miss
changes. Only changed files are read; when the host's list of what it saved is lost, each file is read once more, and what
is stored already isn't sent again. What's gone from the folder is taken out of the copy last, after what's new is in it,
and a file isn't written over in the copy before what was in it is saved under the name it has now, so a file that was
moved is in every version there is on the way, also when a new file took its old name. Files whose names were exchanged
go in one step, with nothing else when they're more than a step. Where the new files don't fit beside those that are gone
(in a folder's list, or in what can be put back), they're stored first, in versions that `HEAD` doesn't name, and one step
puts them all in their place. (A move is known by which file it is, as above, or else
by the file's size and time. Not covered: names exchanged among files of more than 128 MB together, a copy made without its time over a
file that was saved, and files of one size and time that were exchanged by copying.) How fast it sends is said below ("How fast"). On a line that
fails, it waits longer each time, up to half an hour.

**Deleted by hand.** What's gone from the folder stays in the newest version for a day (`AWAY_MS`, counted only while the
host looks: not the days it was off, nor what a changed clock says). It may be a disk that isn't connected, or a program
that makes the folder again. Then a few files go from the copy. Much stays until the person has said what's to be done:
1,000 files, 100 MB, half of the copy's files (3 at least) or half of its bytes (1 MB at least), all that's gone since the
last question taken together. The status has it as `away`: `asks` with the question's number `n`, `waits` (less than a
day), `kept` (only in the copy, by the person's word). `drive.gone` says the word. No answer: it stays, and counts as
room. At once go: a file that has only another name now (which file it is, its size and its time are the same), one that the
walk left out by a rule, or that's in a folder it left out, and one whose place a folder or file has taken. One that's there again by
the time the save looks, and that its walk didn't see, stays, and the host looks again. "Save it empty" is said of what's gone at
the next look (within ten minutes): that goes, also when that save has no room for the rest; what's gone later waits its day, and
what the person chose to keep only in Cloud stays. Where the host's list was lost, and it had asked or been told to keep
something, what's gone is asked about, and nothing goes by itself. Tried in `test-drive-gone.mjs` and
`test-drive-host.mjs`. A host before this one, started on the same folder again, takes out what's gone, as it always did.

**Became empty.** A file that had something in it and has nothing now (a writing that was cut off, a disk that was full) is taken as a
deleted one is: what was in it stays in the newest version for a day, then the file is saved empty; much of it, counted together
with what's deleted, stays until the person has said what's to be done (`empty` in `asks`, `waits` and `kept`: how many of the files).
At once is saved: a file that has something in it again, and an empty one whose former contents have another name now, as when a
log begins anew. What this doesn't see: a file that was cut short but isn't empty, and one that was overwritten with something
else. Both are saved as they are, and the versions before have what was there. Tried in `test-drive-empty.mjs`.

Where a copy is put back and the file there is empty, but not in the copy, the copy's one is put beside it, as `NAME (from Cloud).EXT`;
the empty one stays (`beside` in the answer: how many, `besideAs`: the first).

**Large files.** A file over 64 MB is stored in pieces of 1 MB (`host/src/drive/large.ts`), after everything smaller, the smallest
of them first. All its pieces are read and named by their SHA-256 before anything is sent. Those that the copy has already
aren't sent. For the rest there has to be room (`left` in the site's answer, else `may_add`): where there isn't, nothing of
the file is sent, and it's named; what's known of its pieces stays, so the next save reads nothing of it to say so again. They go in steps of 256 MB or five minutes: each stores its packs and an index, and `HEAD`
names the index beside the same version as before. (A step is refused when `HEAD` names other index files than those loaded;
when the index is loaded anew, every piece is looked up again.) So a file that's cut off goes on from its last step, and counts as room from
its first. It's in a version only when every piece is there, looked up in what `HEAD` names at that moment, and when the file
is still the one that was opened: which one it is, its size and both its times are looked at after every reading. One that
was written to in the last minute waits (in a folder that's put away it doesn't: nobody works there, and what changes is found as it's compared). One that
never rests, as a log, is saved all the same once it has waited for half an hour: as long as it was when the save looked, and only if two readings of the
whole of it, one after the other, are the same: then it was so at the moment between them, unless something was written over and put back exactly meanwhile. Where something is written over in it
(a disk in use, a database), or it can't be read twice in five minutes, or there's no room for it, it's named, and tried again after an hour, then after two, and at last once in 16 hours. One that has come to rest is saved like any other, however long it was written to. After five minutes the turn ends: what's small and new by then is saved, and the
large file goes on at once. Where a folder was, or in one that was a file, it takes that place in the step that names it. Until it's whole, the copy keeps what it had of the file before, and the status names it (`left.moments`: a busy one is tried again like this; `left.bigs` with `why`:
`later`, `changes`, `room`, or `list`, too many pieces for its folder's list; `saved.half`: how much of it is there). The
names of its pieces are in the host's own folder, in `saved.sqlite`, and are deleted when it's whole or given up. Half of a
file isn't damage, and isn't a version: `halfStored` tells whatever removes old versions to wait for it, for seven days
after its last step. A browser opens none of these: it's brought back with the computer.

Each file is saved as it was at one moment, but not all files at the same moment. A program that keeps its data in several files at once, as a database
does with its journal, can come back with two that don't fit together, if it was writing during the save. To be sure of such data, have the
program write a copy of its own into the folder (`sqlite3 data.db ".backup copy.db"`, `pg_dump`): once that has come to rest, it's saved whole.

Such a file is brought back piece by piece into a private file beside its place, `.sb-….restoring`. Each piece is compared with
its name, then the whole file is read once more from the disk, and only then does it get its name. Cut off, it goes on with
the pieces that aren't there. When the disk is full, the private file is removed, and it's said. A whole run takes away the private
files that runs before it left in the folders of this version, but for those of its own large files. Tried in `test-drive-large.mjs`.

**Nothing is left out in silence.** `left.bigs` has the largest 50 files over 64 MB that the copy doesn't have as they are now, `left.out` everything
else by reason (.git, made by a program, the person's own list, a home folder's settings, the host's own folder, a desktop's own files,
links, unreadable, too many for one list) with how many and the first 50 names of each.

A folder with nothing at all in it is saved as one, and leaves the copy when it's gone or gets something in it. One with only
what's never saved in it isn't such a folder. They count for how long a folder's list is and how many entries a copy has; where
there's no room for all of them, none is saved, the files are, and the status says how many (`left.empty`). HEAD says `empty: 1`
when they're in the copy, 0 when there was no room. Until the save's last step HEAD says `unfinished: 1`, with `empty: 0`. A file that was seen and is gone when it's to be read may be elsewhere by now, as when git packs a repository: then the folder is looked at once more in the same save. So it is when a repository changed since the look began: a commit, a new pack, refs that were packed. Where that happens again in the second look, `unfinished` stays until the next save. A program from before this drops that mark when it saves, and leaves those
folders in the copy as they are; the next save by a newer one reads from the copy which there are. (Such an older program can't
save a file whose path is one of theirs: it says that the save failed.) This needs a core that takes `folder` in a change.
A folder that has nothing in it any more, but files that stay in the copy for now ("Deleted by hand" above), is saved as an empty one when they go.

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
neither. The saving process does the work, with no brake ("How fast").

- Nothing there is ever replaced. A file of the same size, time and bytes is taken as put back already, so one that was
  stopped goes on where it was (it's read there and compared; none of it is fetched for that); any other file of the name
  stays, and is counted and named.
- What can't be put back is counted as missing, and named: a file in a folder that can't be written, or whose folder is a
  file or a link by now, or in whose place there's a folder or a link. Nothing is written through a link, wherever it
  leads: a save doesn't look behind it either.
- When it's the disk that fails (no room, no inodes, a quota, an error of its own, read only), it ends there and says so;
  another time goes on from there, a flush that failed included. So also when it's a file that's there that can't be read
  for that. Bytes and inodes are looked at before it begins, for what can be put there.
- The packs of the files that come next are asked for while those before are written: up to four at once, where the line is fast enough for all of
  them to end within a minute. They count into the 64 MB of packs that are kept, so memory stays bounded. One that fails is told of when its
  first file's turn comes, and all before it is put back.
- A file gets its name once its bytes are on the disk. Small ones are written out up to 8 at once, those already written
  before the line is asked for more. So one that's stopped, or killed, leaves only whole files under their names (after a
  kill, also up to 8 files named `.sb-….restoring`, one of them perhaps with a second name, `.sb-….probe` or its own, and the next run takes ours away, and one or two
  empty ones named `.sb-….probe`; no save takes them).
- The work for a file is the same however many are in its folder: the folder's list is read once, and kept while its files
  are read.
- It's done once every file, every folder it's in and those above them are written out to the disk, and, for this host's own copy, once that
  is written down in the host's own folder.
- Folders with nothing in them come back too. A copy whose HEAD doesn't say `empty: 1` may not have them all, and the page says so once it's
  back. Where HEAD says `unfinished: 1`, the last save isn't over, and the page says that files may be missing.
- A repository isn't one without its folders `refs` and `objects`. Where the copy doesn't have them, they're made, and that is said, if nothing else of it is
  missing as far as the copy shows: every file it has is back, the save was over, and it has its packed refs, or a commit in HEAD, with objects; or it has
  nothing yet, neither objects nor an index nor logs. And what its own files name has to be there: each pack with its list, the packs that
  `objects/info/packs` names, the commits of its refs where there's no pack, and for each log the ref as its last line says. In any other case nothing is made, and it's said to be incomplete.
- Bytes, times and permission bits come back; what wasn't saved (links, big files, `node_modules`) doesn't.
- Nothing is written among a home folder's settings, whether the folder chosen is the home folder, one above it, or a
  link to either. They're counted and named; a folder among them can't be chosen. In any other folder they come back.
- A name in the copy that isn't one: refused. So is a version older, by the time inside it, than the last one that the browser or this
  host knows of, or another one of that very time (by its number only where no time is known): the status says `why: "older"` and
  which one it is (`asks`: its name, its time and its copy's `volume`). With that name as `older`, for the person's own yes, that one version is put
  back all the same, into a new or an empty folder only.
- This host's own copy, put back into the folder it saves: from the moment that's asked for, nothing is saved from there
  until the copy is whole again, since what isn't back yet would be taken for deleted. So also when it was stopped, never
  began, couldn't write a file, or the host was stopped or started again, at any moment. The status says `restore` as the
  reason. It ends in two ways: all of it is there, or the person says that what isn't there isn't wanted
  (`drive.save {emptied: true}`).
- It goes with no brake. A fixed rate for it (`rate`) makes it slower, so it's less than 5 MB/s: 5,000,000 stands for none, and a
  higher one, or 0, is refused. `drive.restoreGently {}` while it runs: from then on it gives way as what goes by itself does (below).
- Room on the disk is looked at before the first file, and again before each one, since others write there too. Some stays free for
  the person: 1 GB, or a tenth of what was free at the start where that's less. With less than that left it ends, says `room`, and
  another time goes on from there.
- The host it's put back on doesn't go on saving there: only the host that made a copy writes to it. A host that takes
  another's place is turned on by itself, with a copy of its own.
- It takes a browser that has the password: one that was paired with the host that saved it, and hasn't signed out or
  forgotten it, or one that has the account's keys.

## Little room left

When the disk of the home folder has less than a tenth of its room free, and less than 20 GB, `drive.status` has `room`: `{free, total, asked,
rate?, folders: [{path, bytes, unchanged_since}]}`, times in ms (`host/src/drive/short-room.ts`). It goes once there's half as much again.
The page asks with it, once, whether a large folder is to be put away; the host only looks. It saves, moves and removes nothing for this.

- The room is asked of the system every ten minutes. Only while there's little are folders looked for: at most once a day, by a process of
  low priority that rests as long as it works, also while it looks at one closely. It goes by names and stats, and reads no file's contents.
- Named are the five largest folders in the home folder, of 1 GB at least, in which nothing has changed for four weeks: no entry in them has a
  time of change or of its own that's later. What a program may make again, hidden folders, a home folder's settings, the host's own
  folder and the one that's saved already aren't named. Nor is a folder that another program keeps the same on other devices, one that has such a folder in it
  or lies in one: what's put away would be deleted there too. They're known by what those programs' own
  settings say (Dropbox, Syncthing, Nextcloud, ownCloud, OneDrive on Linux, Unison, git-annex, our own `sb-cloud`; also as Flatpak or Snap), by the marks they leave and by their names (`synced.ts`); where such a
  settings file is there and doesn't say, none is named, and none can be put away (`unsaid`, not `synced`). But
  no list of them is whole, so the page's question has to ask it too. Nor is one that the look before putting away finds anything against: then the
  large ones in it that have none of that in them are tried. A file with other names counts for its part. Since that look can't be done on a Mac or on Windows yet, no folder is named there.
- Nothing changed doesn't say that nobody uses it: a folder that's only read counts as unchanged.
- `unchanged_since` is as of that look, up to a day ago. Putting a folder away looks again.
- `rate` is what was measured of folders that were put away ("How fast it was"), or half of what saves did, since a folder that's put away is
  sent and then read back whole. Where neither was measured in four weeks, it isn't there.
- "Not now" is `drive.roomAsked`: `asked` is its time then, also after a restart, until there has been room again.

Tried in `web/cloud/hostdrive/test-drive-room.mjs`.

## Put away

A folder of the person's choice, put into the cloud whole and held there for good, so that it needn't lie on the disk
(`host/src/drive/away-run.ts`). Nothing here moves or removes the folder: it's saved, compared and held, and stays where it is.

- **The order is fixed**, each step can be done twice, and what a run is at is written down before it's done: looked at again (it has to be what
  the yes was for), a place in the cloud, the proof, the save, all of it compared with the disk, a small part fetched back, the hold, the second
  copy's signed word, all compared once more, and final. Any difference before "final": the hold is taken back, and the folder stays.
- **The proof comes before the save.** One small file with a random value is saved in the folder's own place, a browser of the person's opens
  it with what the account keeps, and signs what it found (`signed-proof.ts`). The host checks that against the account's own list of browsers,
  asked anew. After that no page has to stay open, unless the account's keys change: then it's asked for once more, by a small file of the copy.
  The signed text also says where the account's key chain ended then (`seq`, from 0, and `chain`, that entry's hash).
- **How long it can be opened after the plan's end** is what the person was told as they said yes. "hold" names that yes and its days (`away-site.ts`), as their
  browser signed them, and the site's answer has to have the same number. Another one, none, a yes that the site doesn't know or that's over a day old, or
  one that named no days: the hold is taken back, and the folder stays.
- **The signed yes is for the folders it names** (`yes-names.ts`). The site knows a yes by its number alone, so only this computer can tell. The whole signed
  text is kept with each folder's run, and its signature, this folder in its list, what's left out and what's agreed to are checked from that text before the
  folder begins, before each hold, before final, and with each question whether it may go. Which disk the folder is on, and its number there, are in the
  run's record and weren't signed: they're compared with what lies there, not with the yes, and only this computer's own files could differ there.
- **The person's own press** (`away.own`) makes the same question as an agent's `folder_close`, for one folder: the same look and the same signed yes, with
  nobody in `by`. Agents don't hear of it, it counts for none of their limits, and a no to it keeps no agent from asking.
- **The same keys in the second place.** The second copy's word (`away-word.ts`, v2) names the sealed row and the chain's end that lie there. The row has to
  be the one that the browser opened. Both ends, the word's and the browser's, are looked up in the chain that this computer has read and checked itself
  (`chainSays`): a folder that is there, with keys that no longer open it, would be lost. Since either of them only browsers may have been let in (`addsFrom`: a
  list of one; a removal, a new code, another kind of device or anything unknown counts as a change), and what a browser showed stands for that a day at
  most. A change since the browser looked: one shows it once more. The second place is behind by a change: it waits for a newer word. Another entry there at
  that number: the folder stays. A word or a proof of the earlier form counts as none. Asked before all is read again, right before final, and with each
  question whether the folder may go.
- A computer that can't ask for the account's list puts nothing away, and says so before it looks. No browser for a day: the run ends, and nothing was saved.
- **A git repository in a folder above** that has files of this one in its index, or has it as a submodule, or can't be asked: the folder stays. With it
  closed, "git add -A" there would delete those files for everybody. A repository whose work tree is set by hand to a folder above isn't seen.
- **A git worktree** in it: what its repository keeps of it is in the copy too, and goes back there only if the repository still has all that those
  files name. It's brought back only to its own place, and is locked in the repository while the copy may be the only one.
- **Where the folder was**, once it's gone, a small text file can lie by its name (`away-place.ts`): it says that nothing was deleted, and how to
  open it. It's put only where nothing lies. It's ours only while each byte of it is as written, and only then gives way when the folder comes
  back. What says that a folder is put away is the host's record, never that file.
- **Coming back**, it's fetched beside its place, into `.sagebrush-opening-<run>`, which is this user's alone; no save takes that for a
  folder of the person's, and no count of sizes as long as it's on its way. It's compared there, and then moved to its place in one step that replaces nothing. The text lies there till then. After a stop of
  the host it's found again and gone on with; after a Stop, with too little room, or where something differs, it's taken away, also where the
  folder above was renamed meanwhile, and the folder stays put away. If the folder above was moved elsewhere, the run's end says that what was fetched
  lies in it, and it goes with the first start at which that folder is at its place again. So much of the disk stays free as the computer warns at (a tenth, at most 20 GB): looked at before it begins, with what others have still to
  write, and while it's fetched.
- **Where it differs**, the names are kept with it (`odd` in `away.folders`), and no agent can have it fetched again. The person can open it all the same
  (`anyway`), and that's for what they saw: with other names by then it stays. Of more than 20, where the first 20 are shown, just the same ones have to
  be otherwise.
- **The folder above** is written down when one is put away: its real path, which one it is, and where its disk begins. If it's another now, or gone, the
  person's yes has to name that (`away.above`, then `above`; looked at again when its turn comes), and only after such a yes is a missing one made: for this account only (0700). The run's end says so only if it's sure by then (`onlyOurs`): on a Mac the folder above may hand down an access list, and a plugged-in disk may ignore who owns what. Else it says that others may be able to enter it, or that it couldn't be told. An empty folder at the place does then too. If the
  disk isn't there (`disk`), what's opened lies under it, unseen, once it's back.
- **Without bringing it back**, this computer can read the names in a copy that it made (`away-names.ts`), and fetch one file of it to where nothing lies.

## How fast

A save goes as fast as the line allows, and gives way to the person's own traffic on it (`host/src/drive/line.ts`): within two or three
seconds, so what begins suddenly may wait for that long.
A line that is full makes everything on it late, a video call above all, on every device that shares it. So while the drive sends or
fetches, it sends one tiny request a second to the store, on a connection of its own (a `HEAD` of the bucket, which needs no
access, reads nothing and is written down nowhere there). When the answers come later than on the line at rest, the drive goes
slower; when they don't, faster.

- **A copy that's put back**, and a folder put away, go with no brake at all, and nothing is asked: the person waits for just that.
  A rate of their own (`rate`) makes it slower, and `drive.restoreGently` lets it go as what goes by itself.
- **When the store says that it's asked too much** (429, or 503 with `SlowDown`), the drive waits as long as it says, or 2 seconds and twice
  as long each time, up to half a minute, and asks again; after five minutes of that the save or the restoring ends, to be tried again.
- **What agents hear of it:** the tool `computers` lists the person's computers that work together, by name, whether each is connected, and the speeds measured there; of the one the agent is on also which folder is saved, how that stands and when it was last saved (`drive/speed-words.ts`; another host is asked with `peer.speeds`). What was never measured is called that. An agent that asks for a folder to be put away or brought back is told how long that takes, by the same numbers.
- **What the person asked for** (turning it on, "Save now") may use nearly the whole line (0.97 of what
  it did when it was last full). It gives way when answers come more than 60 ms late: by a third, or by half when they're far later,
  within two or three seconds. Its first 500 KB go at
  1 MB/s, unmeasured, so a small save is over at once. One that fails is tried again as one that goes by itself.
- **What goes by itself** gives way at 20 ms already, and takes at most nine tenths of what the line did when it was
  last full. When the person presses
  "Save now" during such a save, it goes on as one they asked for.
- Others may have had most of the line when it was last full. So after a minute without a late answer (20 seconds, when the person
  waits) it tries more, and more again: quickly up to half of the most it ever did, slowly from there.
- One late answer makes it slower for some seconds. It says something of the line only when the next ones are late too, when it comes
  again at such a speed within 20 seconds, or when more had just been tried. Else it's the answer itself that was late, as happens on
  Wi-Fi: what the line can do stays as it was known, and more is tried after 20 seconds.
- Beside another large transfer it goes down to little where the line's queue holds much, and shares about evenly, as one more download
  would, where the queue is so short that no answer comes late.
- The line at rest is measured before the start, and again every five minutes: for three seconds the drive goes at a quarter of its
  speed, or for up to fifteen while the answers still come sooner and sooner (a queue is running empty). A line whose answers
  vary by themselves, as on Wi-Fi, gets a wider bound.
- It never goes slower than 50 KB/s, since what's sent in one piece (16 MB) has to be at the store within nine minutes. So a
  line of less than about 1 Mbit/s has little left beside it while the drive sends; "Pause" stops it.
- Where the store never answers the small request, it sends 1 MB/s, as hosts before this did.
- A rate asked for with `drive.set {rate}` holds instead of all this. 1,000,000 stands for none; 0 is no limit at all, and gives no way.

In a model of a 10 Mbit/s line with a video call that needs 6.4 of them, the call's data waited 0.03 s in the mean, and 0.8 s with
the fixed 1 MB/s there was before. These are the numbers of a made-up line (`web/cloud/hostdrive/test-drive-line.mjs`), not of a real one.


## How fast it was

The host keeps how fast the last runs really went, for a forecast ("100 GB takes about …"): `drive.speeds()`, `host/src/drive/speed.ts`.

- Four kinds: `up`, a save; `down`, a saved copy put back; `put` and `back`, a folder put away and brought back, which their own process
  tells (`drive.measured`). Each has `{at, bytes, ms, limit, usual}`: when it was over, what went over the line and how long
  that took, what kept it from going faster (`line`, `processor`, `disk`, `storage`, or `unknown`), and the middle of the last five in bytes a second. A
  kind that was never measured is absent.
- It's counted from the first piece of the files' bytes to the last, without what it waited for the site, the person or a line, and
  without the time the computer slept.
- Kept only when it says something: 20 MB, or 5 MB that took ten seconds. Not what goes by itself, or at a rate of the person's own. What the
  person waits for has a brake too ("How fast"): it counts from when the line was full, and only if that goes on for a minute.
- Nor when less than a quarter of the files' bytes had to go: most of it was there already then, and as much that's new would take far
  longer. (Files that compress to less than that aren't counted for the same reason.)
- `speeds.json` in the drive's folder has these numbers and nothing else: no name, no path, no address.

## At the storage limit

The site gives each host's volume a limit (20 GB unless the site's owner sets another), and the store refuses a write
past it. When the site's owner changes it, it holds for each host from the next time that asks for access. An account has
copies of at most 20 hosts, and 40 with the ones still being deleted, and makes at most 5 new ones a minute. Saving stops at the limit,
the page says so, and what is saved stays readable. Nothing is ever deleted to make room. Older versions of files count:
nothing prunes them yet. Until then, room is made by deleting the saved copy and saving again.

## Turning it off, deleting

Pause stops saving and keeps everything. Turn off ends the host's access as well; the saved copy stays, readable from
the browsers that have its key. Delete ends the saving at once, and the copy goes seven days
later: until then it's read and put back as before, and "Keep it" takes that back (saving stays off until it's turned on again). In an account with a
key chain the browser signs the request, and one that came in with a recovery code can't ask for it in its first week. Then the copy is removed from the
store, and what opens it from the account's keys; a write that was on its way then is waited for, by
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
  - `DRIVE_HOST_LIMIT`: another, 30 in 60 seconds (a host's requests for access, per grant);
  - `DRIVE_OLD_HOSTS`: left unset. With `1`, as a self-hosted site has it, hosts whose program doesn't sign yet are served;
  - `DRIVE_ACCOUNTS`: `*`, or the accounts that may use it (taken away, this is off, and what was being deleted still
    goes; without the bindings and the key above that waits till they're back); and, if 20 GB a host isn't right, `DRIVE_BYTES`;
  - an account that may save no more (taken out of that list; or, with `MY_FILES_PLANS` `1` and `*` in it, without a plan) still
    lists, opens, restores and deletes its copies, and its computers read a copy that is held or take that back. Nothing new is saved or
    held: 403 or 503 with `room: {max, reading_only: true}`, and the grants stay. So don't leave the list empty while a
    copy is held here: put an account in it, or anything that is none;
  - `DRIVE_READS_STAY`: `1` once the site keeps to that, and deletes nothing of such an account before the days it was told
    are over. Without it no folder leaves its computer for its copy here (`final` answers 409 `later`);
  - migrations `0025_host_drives.sql` and `0026_host_drive_restore.sql` on the share database.

## The reserve

A full disk stops every agent's shell and every program that writes. So the host keeps a file it can give up at that moment,
`drive/reserve` in its own folder (`host/src/drive/reserve.ts`). Off unless the host is started with it (`reserve`, and `roomTells`, as somebody has to hear it).

- **2 GB, or 2 % of the disk** if that's less. Random bytes, really written, as some disks keep nothing for zeros or for an allocation.
- **Given up when the disk is really full**: less than a tenth of that size is free. The host looks every 5 seconds, and each second while
  little is free. The file is cut to nothing in its place, which needs no room. Then one agent is told, with what really came free.
- **Back by itself** once three times its size has been free for ten minutes without a break. Before that nobody's room is taken for it.
- It's the host's own: never saved, never closed, and uninstalling removes it. A backup program that takes the host's folder takes it too.
- **A limit for each person** (a quota): writing fails though the disk has room. The host sees it in its own writes, and while others write on
  the disk it tries once a minute with a megabyte that it cuts away again. The reserve counts in that limit, so it's given up, and none is made for a week. Any other failed write leaves it alone, also one for want of files, of watched folders, or on another disk.
- **What it can't help with:** an ext4 disk that the administrator filled to the very end: what comes free goes to the part kept for
  the administrator. And a disk whose snapshots hold what was removed (btrfs, ZFS, a Mac with Time Machine): there nothing comes free. That's
  measured and said, and no reserve is made there for a week. Another disk than that of the host's folder has none.

## The host's own room on a full disk

A small file, `drive/own-room` (16 MB) in the host's own folder, is kept back for a person's message, a turn's log, the
host's own small files, the Trash's record. Such a write that fails for want of room cuts a part off and is done again in the same step: 64 KB, then twice as much each
time. So on a full disk a message still arrives, a turn can begin and end, and something can go to the Trash. It's made as the host starts and
filled up again once twice its size is free. The last 4 MB are for the person alone: their message, its receipts, what the chat owed before it, the beginning of the turn that it starts (1 MB at most), and what they put in the Trash, however much the agents write. A write on another
disk gets none of it. It can run out. An agent's own program (Claude Code, Codex) has none of this room, so on a full disk its work can still fail; and a long turn can still stop half way. It's only ever a plain file of the host's own: if a link, a folder or a file with a second name is there, or `drive/` itself is a link, nothing of it is touched, no room is kept, and the log says so once. It's off unless the host is started with `ownRoom`. Emptying the Trash is another matter: moving there frees nothing.

## The host's verbs

For the person's own paired clients only (a browser, the `sagebrush-host` program, an app), never another host, never an
agent.

| | |
|---|---|
| `drive.status {}` | on or off, the folder, the state, the last save, what was left out; stopped by folders with too many files: which (`full`) |
| `drive.reach {site}` | whether the host reaches that site, and it's one that takes hosts' folders; 5 s at most |
| `drive.look {folder, git?, skip?}` | how many files and bytes would be saved, which folders have too many files when the last save stopped for them (`full`), and which to leave out so that the rest fits (`leave`); reads no file, sends nothing |
| `drive.on {folder, site, volume, grant, …, seal?}` | start saving this folder there; with `seal`, the password is made, nothing is saved yet and no access to write is asked for, and `drive.json` keeps the grant apart, under `waits`: the state is `stopped`, `why: "seal"`, also after a restart, and `drive.save` is refused |
| `drive.sealed {volume, grant?}` | a browser has sealed that copy's password for the account: the first save begins, with `grant` if there's a newer one (the site forgets one that isn't used for 15 minutes; also when the first save ended for that). `seals` in the status says that the host has this |
| `drive.set {paused?, git?, skip?, rate?}` | pause or go on; what is left out; how fast |
| `drive.save {emptied?}` | save now; `emptied`: the folder is empty on purpose, or the rest of its copy isn't wanted back |
| `drive.gone {keep, n}`, `drive.gone {keep: false, kept: true}` | the person's word on what's gone from the folder and still in the copy: question `n`, or what they had kept before |
| `drive.roomAsked {}` | the person was asked about `room`, and said "Not now" |
| `drive.access {}` | the site, the volume and its password, the folder and the home folder, and the number and time of the last save, for a browser to read it |
| `drive.restore {folder, site, volume, grant, password, …}`, `drive.restoreStop {}` | put a copy into a folder here, or stop |
| `drive.restoreGently {}` | the copy that's being put back gives way to others on the line from now on; `restore` in the status has `gentle: true` then, and `gentle: false` as long as that can be asked for |
| `drive.off {}` | stop, and forget the grant (the password stays, so the same copy can go on later) |

The host sends its clients `drive.changed` with the status, at most twice a second.

## Closing folders that an agent asks for

An agent asks with `folder_close` for up to 20 folders at once (`host/src/drive/away-asks.ts`, `close-question.ts`). The host looks at each,
leaves out what can't go, and puts one question to the person, one at a time on each computer. It stands for a day, since the person may be
asleep: each folder is looked at again right before it goes. After a No nobody asks again for six hours.

By the speed measured here, each folder in it has to begin within a day of the yes, and to be through within ten days: the site takes no yes that's 14 days
old. What needs longer isn't asked for, and the reason says so. Where no speed was measured yet, `put.time` is a sentence that says it, for the page to show; it's
part of what is signed. A folder that isn't saved in time stays as it is.

- **The yes** is `away.approve {id, sha, yes, yesId, days, by, at, sig}`. The page sums what it shows (`ask-text.ts`, which the host uses too) and the
  browser signs that sum, its list of folders, this computer, the time, the press itself (`yesId`) and the days that the folders can be opened
  again if the plan ends (`days`), with its own key in the account (`link/vouch.ts`, `foldersYesText`).
- **It's taken only** from the browser that is connected with that key, if the account's list of browsers, asked at that moment, still has
  it. No answer from the site means no. The clocks may differ by five minutes. It's written down before anything begins, and counts once.
- **The order**: a folder with links into another goes before it, and a yes to the second needs a yes to the first. A folder that one
  outside of the question links into, or that somebody has worked in within a day, stays.
- **Opening** (`folder_open`) needs no yes at the folder's own place, where nothing lies but our own text, the folder above is the very one that it was closed in,
  and the disk has room afterwards; an agent is told to ask the person where that isn't so, or where it came back otherwise before. Anywhere else the person is asked.
  Two are opened at a time, and the others wait for their turn, at which the room is measured again. Openings don't count in the 20 requests an hour. What's
  said of it is whether it can be closed again (only with a plan) and until when the copy stays at least, if the site says so (`plan` in the site's answer to "look", `awayPlan`; its `goes`, a copy that the person asked to delete, is said in its place; once that day is over, that the copy may be deleted from now on), and never
  a date of this host's own. An agent that's held to a folder isn't told that others are closed elsewhere. `closed_folders` lists what's closed (`closed.ts`), or one's file names; `closed_file` fetches one file.
- **"Leave it closed"** (`away.leave {folder, closed}`, from a browser of the account only): no agent opens it or asks for it, one that's being opened for an agent
  ends, and the mark is looked at again right before the folder is moved to its place. It's kept over a restart, and ends when the person opens the folder or takes it back.
- **"Stop everything"** ends every opening, also those that wait for their turn: none begins later.
- **What a folder is for** an agent says with `folder_keep`; with a time, at most seven days, nobody closes it before.
- **On Linux alone so far.** On a Mac or on Windows nothing takes a closed folder from its place yet, so no room would come free: no agent
  there has these tools.
- **A copy that no browser could open** stops all closing on that computer, till one proves that it does, or the person takes it off the list
  (`away.forget`, moved aside, not wiped).
- **The agent hears one thing**, when all of it is over: what was closed, and what wasn't, with why.

- **In the file tree.** `fs.list` says beside a folder's entries which ones in it were closed and aren't there (`closed`: name, id, when, by
  whom, why, how large). The host's own record says so (`drive/closed.ts`), never the text at the place.
- **The folder above, if it's saved.** The closed folder's files stay in that copy for a day, as all that's gone does, and then go without a
  question, but only those that the closed folder's own copy has, with that size and time (the list of it is kept in `drive/away-lists`), and
  what the person said isn't stored. All else is asked about as ever: what was lost before the closing, what changed after it, all of it when
  that list isn't there or no browser could open the copy. The text at the place isn't taken for a file until then. What was asked about
  before still waits for its answer.
- **Open again.** Once a folder lies at its place again, whoever brought it there, that's noted for good: deleted later, it isn't one that was
  closed. Its copy stays on the list.
- **Left out of the copy** is only what `away-made.ts` finds to be all as its program made it (`node_modules`, a Python environment, cargo's
  `target`), looked at for the question and once more before the folder begins. Everything else is stored.
- **An agent that's held to one folder** hears why one can't be closed without a name: "it's in use, or something elsewhere needs it". The
  person's question says it all, and those who work or keep a note in the agent's own folder are named to it.
- **Told in time, and only one** (`drive/room-tell.ts`). When the disk would be full within two days at the speed of the last day, or within
  twelve hours at that of the last hours, one agent is told: a project's coordinator, else the one with the largest folder of its own, else the
  one that worked last. If it does nothing for half an hour, the next; three in all.
