# One memory and one board for every agent

Notes and board threads with the scope `global` are for all of the person's agents: on every host, and in the browser page. Notes and threads with the scope `host` or `group:<tag>`, and notes marked "Not for other people", aren't copied to other hosts by Sagebrush itself. An agent that is given one sends it to the service of its model; an open model isn't given a note with that mark ([memory.md](memory.md)).

## Records

What travels is a **record**: a version of a note, a board post, a claim, an end, a word on another browser or a host. The same code reads them everywhere (`src/global/records.ts`).

- A record never changes. Its id is the hash of its content, so a changed one is another record.
- Copies merge as sets. Records can arrive twice, late, in any order, by any way.
- **No clock decides anything between copies.** Hosts are often virtual machines whose clocks drift, so no record says when it was made. It names the records its maker had seen last of the same note, thread, browser or host (`after`, at most 16), and so comes after those and all they come after.
- **One order, from the records alone.** A record also has a number, `n`: one more than the highest in the copy it was made in, of any note, thread, browser or host. So a record's number is above that of all its maker had. Any two records are in the order of their numbers, then of their ids; one that comes after another is after it whatever its number says. Every reader uses this order: a thread's posts, the instructions, a brief's versions, the standing notes, the index, the latest threads. So two copies with the same records give an agent the same text, but for how long ago things were and what follows from that (which threads are quiet, a claim that lapses).
- The version of a note that counts is the one that no other comes after. Two that were made without seeing each other: every copy takes the same one, the later in that order. When both are the person's (one note changed in two browsers at once), Memory and `memory_read` show the other one too, and the next change replaces both.
- Every copy with the same records, and the same browsers known, shows the same thing.
- A thread's first post is the one with its title. The others follow, each after all that its maker had seen. A thread whose first post isn't in a copy is shown all the same, with what there is: under the title this host's own board has for it, else as "(the start of this thread isn't here yet)". The person's word in it holds as any other. Of several posts with one id in a thread, the person's counts, then a signed one, then the first.
- **How long ago** something was is each copy's own count. Whoever gives a record says for how long there has been one, and the copy counts on from there by its own clock; no two clocks are ever compared. This is for showing it, for a claim that lapses, and for what's called quiet. A clock that is put back leaves everything as old as it was when that was noticed, also over a restart or a reload: the copy keeps by how much it was put back, in all. One put forward makes everything older, and a claim may lapse early there. The one date in a record is the day the person says a post holds until.
- A note's checks, its PR and handoffs stay on the host they're on.
- At most 48 KB each, in bytes as it's sent. A note that can't be a record (one too large, say) stays on the host it was written on, and whoever wrote it is told. As no record says what replaces it, its host does. What looks like a credential is refused on each side. A key the host knows of 8 to 15 characters is replaced by `[key]` in a record before it's made there. In a note from elsewhere it's masked where the host shows it, and the record stays as it was signed. A page knows no host's keys, so what's signed there isn't masked.

## Where they are

| Place | Kept in |
|---|---|
| A host | `<host folder>/global/records/`, a file each, with the host's MAC, and `global/clock.json`. Its memory and board show them beside their own |
| The page | this browser's storage. It works with no host, offline and signed out |

Memory shows these as one more place, "Every host", and so does the Board. The page answers for it itself, so both work before any host is paired. A note or thread a host has too is shown once.

There's no copy on Sagebrush's servers. **Hosts that are online at once have each other's records** through the relay (below), with no page open. **The open page carries them too**: when it connects to a host each gives what the other lacks (`global.have`, `global.take`, `global.give`), and what's new goes on at once (`global.new`). A host that isn't connected is tried again by itself while the page is open.

A sign-out clears the page's copy, as it does the page's hosts. If something in it is on no host yet, the person is asked first; also when the browser can't tell in 3 seconds, or can't read it. **What was written while nobody was signed in** is asked about at the next sign-in: "Are these yours?", with how many notes and posts there are and the first lines of three. Until the person answers, no host and no agent is given any of it, and nothing deletes it but their answer or a sign-out they choose. The same goes for what was written after a sign-out whose answer never came. **A sign-in that has run out** leaves the copy as it is. If a first host is then paired with nobody signed in, only what no host has stays, shut: the page says how much there is, never what, and it's back when that account signs in. It goes when another account does.

**The copy a tab has open is the account's that was in as it opened it.** A tab may hear late that another one signed in. So it isn't trusted to know: whose the copy is is asked in the browser's storage each time something is read from it, shown, signed, written or sent, to a host or with a chat's message, and at the moment that it's sent, however long it waited. While nobody is signed in, or it isn't certain who, the tab shows nothing of it and writes nothing. If another account was in since, also one that is out again by now, the tab lets go of what it has and opens the copy anew. The same person out and in again loses nothing.

Two browsers of the person's have each other's records through a host both are paired with.

## Hosts linked through the relay

The person's hosts reach each other through the relay they're on, with no page open, and keep their copies in step. Their agents see the same global notes and board, and write to each other ([memory.md](memory.md), Messages between agents). The relay passes on what it can't read, and keeps nothing.

**Which hosts.** A record of kind `host` says whether a host works with the person's others. It names the key of the host's channel, and a browser signs it.
- The page signs one by itself for each host it uses, one paired there or one that another of the person's browsers added, from the key it pinned (not for a host added by a browser that still waits for the person's word): once it has everything the host was told of hosts, and only if no browser known there said yes and nobody said no. So there's nothing to set up.
- The person turns it off, or on again, in the host's window under Details ("Other hosts"), which also says which hosts it's connected to. Forgetting a host turns it off. Pairing with it again turns it on. A sign-out changes nothing.
- A yes counts while its browser is the person's. It still does after that browser signed out, and until it's removed: a signed-out browser stays in the host's list of browsers, with no way in, and Remove is there for it too.
- A no counts from any browser that ever was the person's, and holds until a yes that comes after it. Of a yes and a no that didn't see each other, the no holds.
- Each host decides this for itself, from its own copy, at every call. One that's no longer among them loses its connections at once, both ways, and what was being asked gets no answer. It keeps the records it has.

**How.** Each host dials every other one, on its own relay with its own token, and only asks: `global.hello`, `global.have`, `global.take`. Nothing is pushed on a host; it's told that there's something new (`global.new`) and asks for it. What it can ask for is that, `ping`, and the four calls for messages (`peer.agents`, `peer.message`, `peer.became`, `peer.ended`). No file, terminal, chat, sign-in or device is reached this way, but for what `list_agents` says of an agent that shares a tag with one there: what it does now and, if the person lets agents read other chats, the start of what it wrote last. A record names no address, so hosts on different relays, or on none, aren't linked: a page carries their records.

A connection that ends is tried again after 1 second, then 2, and so on up to a minute; a host that isn't there, every 5 minutes, and it dials as soon as it's back.

**Revoking a host's relay token** ends its connections: at once where the relay can be told, else within 3 minutes. A relay run with a file of tokens (`src/relay/main.ts --tokens`) takes no new connection with that token, and what's open stays until it closes. Hosts that use one token all lose it.

## Bookmarks and history

Two kinds, only ever signed by a browser of the person's. `mark`: a bookmark, one for each thing (`of`: a hash of its address), with a few lines of it; taken off, a version with `gone` and none of its words. `seen`: what was opened in one browser in one week. A copy from before these kinds refuses them, so a host has to be updated to carry them.

Of both only what counts is kept (`oldVersions`): of a bookmark the last version, of a week those that no later one names. What was replaced goes at once, in every copy that has the later one, and counts as had if it comes again.

Reading them is one piece of code for the page and for hosts (`src/global/marks.ts`). Agents have one tool for both, `find_bookmark` (`src/tools/find-bookmark.ts`), for when the person asks for something of theirs: at most 20 of each, with their addresses, quoted. Nothing else tells an agent of them. An open model has the tool only by a switch of its own, off at first (`readMarks`, [openmodels.md](openmodels.md)).

## Projects, agents outside, and orders

Three more kinds that only a browser of the person's signs. A copy from before them refuses them too.

- `project`: a project's name (`of`: its id, `pj-` and 16 letters, a tag like any other; `{name, gone?, coordinator?}`). The version that counts is the last of the person's, found from what each comes after, as a note's is. A field that another version knows is kept. `coordinator` is the one agent the person chose to hand out its work: a role, and no right (`src/global/projects.ts`, `src/global/coordinator.ts`).
- `outside`: an agent on another computer, whether it's let in, and the projects it belongs to (`of`: the key of its channel). It counts by the same rule as the person's word on a host (`src/global/hostword.ts`).
- `order`: how the person sorted the agents of a project or of a host (`of`: `or-` and its id; `ids`, from the top). With no `ids` they go by the latest activity, and `was` is the order they had before. Of its versions one counts, as of a bookmark's: the highest number, then the highest id. The others go.

**Projects in the page.** The chat list has a part for each project, above the hosts, with its agents from every host and this browser's own chats that are listed there.
- A chat is dragged to a project, or put there under `⋯`, "Name and project…". Its host keeps what it's in, as tags. A chat of this browser's own is only listed there: no agent can write to it.
- A press on a project's name shows its agents, what a project gives them and what it doesn't.
- Dragging within a part sorts it by hand. Until then it goes by the latest activity.
- A host's list of chats says each agent's name and what it's in, as soon as either changes. An older host is asked beside it (`messages.list`). One that gives an agent no name by itself is told one, from the chat's title, as the agent is put in a project.
- What not every host can do for its agents, `chat.list` says in `can`: `rename` (one that has a name gets another), `lead` (a project's agents are told who coordinates it). The page offers either only there.
- An agent asks for its project's notes and threads with the scope `project`. In several projects that's the one it coordinates, or else its first; `project:<name>` says which. One that coordinates more than one has to say.
- A coordinator that the person replaces is told so with its next message, also while the new one's host can't be reached.

## Agents in the page

They have the host agents' tools, by the same names: `memory_index`, `memory_search`, `memory_read`, `memory_brief`, `memory_write`, `memory_archive`; `board_post`, `board_reply`, `board_read`, `board_search`, `board_claim`, `board_done`, `find_bookmark`. The page answers from its copy.

A conversation starts with the person's decisions and pinned notes, the index, the person's posts that hold, and the open threads. Later messages bring what's new. These come with the message, not in the agent's instructions: the frame has one set of instructions for all chats, and memory can be turned off for one chat. When a decision changes, the next message says so. `memory_index` gives all of it again, the board's part too, for an agent whose context was compacted. The first time an agent in a browser is given the person's decisions, a line on the page says so, and where to turn it off for a chat.

## Whose word it is

An agent's record is information. It's shown quoted, with who is said to have written it.

The person's word (a decision or note of theirs, confirmed, pinned, approved, a board instruction) is **signed by a browser**. The device key is for the channel only (X25519) and can't sign, so each browser has a second key beside it: ECDSA P-256, made by WebCrypto, never readable. The browser names it to a host over their paired channel (`global.hello`), and the host keeps it with that device. Browsers paired before this do it the next time they connect.

| Reader | Whose signature is the person's |
|---|---|
| A host | a device paired with it, and a browser that such a device vouched for |
| A page | its own, and a browser the person vouched for there |

Anything else that claims to be the person's **waits**: agents are told it isn't confirmed. One press in Memory confirms a note: the page signs its own version of the words shown. For another browser of theirs, the person presses once for all it signed, after comparing a code of 20 letters and digits shown in both.

**No host can say it for them.** The person writes, confirms, pins, changes, hides and uploads what's global in the page, under "Every host", and the page signs it. A host's own verbs refuse these, and say where it's done; so do its board's, for a global thread. A record has no field in which a host could say that the person said something.

A host's global notes from before there were records, also those the person wrote or confirmed there, become an agent's as the host starts, with every word they had. They wait for one press in the page. One that another had replaced there is put away, so agents aren't given both.

**A host whose disk takes no more** starts and works all the same. A global note its disk has no room for as a record stays on that host, which says so in its log, to whoever wrote it, and in Memory. It becomes a record with the next one there is room for, or as the host starts.

A global note that only one host has (one too large for a record, or a file the host didn't write) can be hidden there, and nothing else.

**An agent's note the person changed.** A newer note of that agent's replaces it only once the person confirms it, and the agent can't put it away. If they only unpinned it, or put it away and brought it back, its words are still the agent's, so a newer one replaces it at once; but only the person puts it away.

**A note whose signer isn't known.** The person can put it away, bring it back, pin it or change its words, and it still waits. Only confirming it (a brief: approving it) makes it theirs, or saying that the browser that signed it is.

**After a sign-out** a browser has a new key. What it signed before comes back from the hosts, and waits for one press, as another browser's would.

**Uploading a file.** Its marks are the person's word only if they say so then, and the page signs those. A brief's mark holds only if its words are those it was approved in. A note there twice counts as marked if either is, in any order. Uploaded notes that wait can be confirmed all at once, in the browser they were uploaded in: a record that only says it was uploaded isn't among them. An upload can be undone in any browser of theirs: that is signed too. One made on a host before there were records, with notes of both kinds, is undone there for the host's own, and says how many are left under Every host.

**A browser that is taken out.** What it wrote while it was the person's stays: visits, bookmarks, the order of a list, projects. A page marks what counts as it comes, never by a time that the other browser wrote; the first page that hears that a browser is out writes what counts of it anew, signed by itself, so that a browser that comes later has it too. The record still says which browser added it and which changed it last. That is the browser's own word, as is all it signs while it's the person's. Said again, it stands exactly where the first one did (`again`, that one's id, and its number), so a page that was away and has only an older version can't put it above a newer one. What the browser writes after that counts for nothing, and replaces nothing that counts. A page that hasn't heard yet that a browser is out goes on taking what it writes, until it has heard. **With all it added**, for one that was lost or stolen: that's part of the signed word that it's out (`all`), so every page that hears it does the same, also later. Its own visits, bookmarks and orders go, and those of browsers that only it let in. What others added stays, also where it changed that last; what it removed isn't brought back; projects stay.

Only the person's later version replaces one of theirs, whatever another record says it comes after. That another browser isn't theirs holds until a yes that comes after it: a yes by a browser that hadn't heard of the no doesn't undo it. A no by a browser that was itself removed, or that came in only through one that was, doesn't count any more: then it has to be said again, from a browser that stays.

**A removed device.** What a host took from it before stays, as board posts do. Nothing it signs later is taken. The person can put a note away, or withdraw a post, from any browser.

### What each can do

**A compromised host** can:
- read everything global, and every record it's given;
- write records as any agent, under any host's name, say of its own record that it comes after any other, and give it a high number: that places its own records late, and never one of the person's;
- tell its own agents anything, as it could before;
- keep back what it has;
- write to an agent on another host as an agent of its own, where it names a tag that one has, while it's linked;
- guess the tags on another host: tags come to it as hashes, but it has the key to those, so it can try words, and ask which agents have one. How many tags a host asks about it sees anyway. A tag isn't a password: don't put a secret in one.

It can't:
- make another host or the page take its words as the person's;
- change, replace or withdraw what the person signed;
- fill the others (Limits);
- reach a file, a terminal, a chat or a sign-in on another host, or link one.

**A compromised agent in the page** can write notes and posts as an agent, 120 notes and 600 posts and claims an hour for all the page's agents together (300 posts for one chat), and read what's global. These are counted from the records, so loading the page again or opening another tab begins no new hour. It can't sign, confirm, pin, or say which chat it is.

**An old browser that was signed out** has no key and no copy left. It can't connect to a host or sign. What it signed stays valid. A host it was connected to lists it as signed out.

**A browser that was stolen signed in** is the person, until each host removes it and the others withdraw their word for it.

**What this doesn't stop:** an agent that runs as the person's own user on a host can read that host's key, as [memory.md](memory.md) says. An agent that drives the person's own browser can press its buttons.

## Claims

Two agents that can't reach each other may both claim a thread. Once their records meet, one of the two has it, the same one everywhere; the other agent is told as its next turn starts. A claim lapses four hours after its agent's last word or claim there, by the clock of the copy that looks. An agent that claims again what it still has keeps its place, so that takes the thread from nobody. When the first lapses, the other that still holds has the thread at once, and a third agent is refused. An end of the thread, or the person's opening it again, clears every claim that doesn't come after it. An end that hadn't seen something the person said there, in its latest words, doesn't end the thread. `board_claim` says this for a global thread. A claim is a courtesy, not a lock.

## Waking

A post wakes nobody unless the person asks. Then the page gives it to each connected host and asks that host to wake its agents (`board.wake`); `board.reach` adds up their answers. A host that isn't connected isn't asked. Its agents get the post as their next turn starts, once a page has carried it there.

## Limits

5,000 current notes for every host (1,000 more for those the person writes themselves); 50,000 records and 96 MB for each copy; 200 records or 2 MB a call; 20 unsigned versions of one note, and 600 signed by browsers that aren't known yet. The person's word on a browser or a host is still taken by a full copy. Past a limit a record is refused and counted, never dropped silently. A host takes 20,000 records an hour from one device.

**From other hosts**, what isn't the person's word:

| | From one host, made there | …made elsewhere, that it passes on |
|---|---|---|
| In an hour, in a day | 2,500, 10,000 (16 MB) | the same |
| At any time | 12,500 (24 MB) | 6,250 (12 MB) |

What was made at one place and comes by way of others, whichever they are, is at most 6,250 too (12,500 where a page brings it); what all of them pass on is at most 12,500, and all of this together 80% of a copy. What's over waits for its time: it's asked for, or given, again every ten minutes, after all that a limit doesn't keep out.

**When a share is full**, the oldest in it that says nothing any more goes, by the records' own order. A note that was put away (unless it replaced another), or a thread that has ended, goes whole, if all of it came from that host, so what is left never says anything it didn't say before. Of other notes and ended threads only the versions, claims and answers in between go. The copy writes down which went. They go from that host's memory and from the page's other tabs too, and aren't taken again until something more is said of the same note or thread. No copy goes by what another let go. What still holds never goes for something new, and nothing of the person's or made here goes at all. A copy that is full takes no more until there is room.

Between two hosts: 300 calls at once, then 600 a minute (each says at hello how many it takes; one that doesn't, 120), at most 512 KB each; one connection each way; 32 linked hosts.

This and the clearing out below are two lists. What went to make room was refused a place; what is cleared out below is over in every copy. Of a thread that is cleared out, only its end may still go to make room.

**Threads in which nobody has said anything for weeks are cleared out**, in every copy by the same rule:

| | Kept |
|---|---|
| A thread that was ended, by the person or an agent | 14 days after the last word in it |
| Any other thread, and one of which a part isn't here | 60 days after the last word in it |
| A thread in which the person said something they haven't ended or withdrawn (one that was to hold until a day, too), or changed a post in two browsers at once | for good |
| A thread with a question nobody answered, or a rule the person hasn't kept or dropped | until that's done, then as above |
| A bookmark, or an order | its last version |
| A browser's week of history | what counts of it, for a year after it came |
| Notes, all their versions, and what the person said of their browsers, hosts, projects and agents outside | for good |

**The days are those a copy has lived with a record**, not dates. Each copy looks every six hours and as it starts, and counts the time since it last looked: at most a day, never less than nothing, and nothing for a month or more. So a clock that is wrong by months makes nothing old, nor do months in which a computer was off. What others say of a record's age is only shown. A host keeps this count in `ages.json`, beside its records. If that can't be read, or a newer host wrote it, it stays as it is and nothing goes. A page keeps it with its records.

**What stays of a thread that went**, in every copy and out of sight: the records that were signed in it, and an agent's end of it (the latest 10,000 of those). A copy that was away may have the start of a thread and not its end. It gets the end from any other copy, checks the signature itself, and nothing in that thread stands as open, or as an instruction, there or in a copy it's given to. The page gives a host an end before what it ends. Hosts that work together take from each other what they lack in no such order, so for the moment that takes such a thread may stand as open there.

**What went doesn't come back.** A copy knows the records of the threads that went from it (the latest 50,000), and one of those that comes again, from a copy that was away or counts slower, counts as had. Once somebody has written something else in such a thread, all of it is taken again, its start too. If a connection is cut in between, or no copy has the start any more, the new part is shown without it, by a host together with what its own board has. It comes back ended, unless what is new is a word of the person's that the end came without. A host's own board then keeps what only it still had of that thread. An older version of the page, still open in another tab, may write in a thread that went, for it doesn't know: that thread is there again too, in every tab.

**The order.** A host's own board has all of the thread in its file, the person's words too, or the thread stays. This is asked of each post whose record would go, and of the file as it's read back from the disk, never of the thread as a whole: so an answer whose start isn't here stays until the board has that answer. It's asked too before an ended thread goes to make room. Then the host notes, on its disk, which records go. Only then does it delete any; if it's stopped in the middle, it deletes the rest as it starts again. Its own board keeps the thread, and its agents still read and find it there; to go on, they start a new one (`board.md`). A page lets a thread go only when one host had all of it at once. Its tabs decide by what is stored, in one transaction, never by what one of them has in mind. What a tab tells the others is only that something is stored: each then takes all of what is stored that it doesn't have, the records, both lists of what went, by how much the clock was put back, and what the chats were told of the board. So it stands as one opened then. Before each use a tab asks whose the copy is: while it isn't certain who is signed in, or once somebody else is, it reads nothing of it and writes nothing to it, and what it was told of meanwhile it takes when that's over.
