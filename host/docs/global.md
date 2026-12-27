# One memory and one board for every agent

Notes and board threads with the scope `global` are for all of the person's agents: on every host, and in the browser page. Scopes `host` and `group:<tag>`, and notes marked private, never leave their host.

## Records

What travels is a **record**: a version of a note, a board post, a claim, an end, a word on another browser or a host. The same code reads them everywhere (`src/global/records.ts`).

- A record never changes. Its id is the hash of its content, so a changed one is another record.
- Copies merge as sets. Records can arrive twice, late, in any order, by any way.
- **No clock decides anything between copies.** Hosts are often virtual machines whose clocks drift, so no record says when it was made. It names the records its maker had seen last of the same note, thread, browser or host (`after`, at most 16), and so comes after those and all they come after.
- The version of a note that counts is the one that no other comes after. Two that were made without seeing each other: every copy takes the same one, by how many come before each and then by its id. When both are the person's (one note changed in two browsers at once), Memory and `memory_read` show the other one too, and the next change replaces both.
- Every copy with the same records, and the same browsers known, shows the same thing.
- A thread's first post is the one with its title. The others follow, each after all that its maker had seen. Of several posts with one id in a thread, the person's counts, then a signed one, then the first.
- **How long ago** something was is each copy's own count. Whoever gives a record says for how long there has been one, and the copy counts on from there by its own clock; no two clocks are ever compared. This is for showing it, for a claim that lapses, and for what's called quiet. A clock that is put back takes nothing into the future. The one date in a record is the day the person says a post holds until.
- A note's checks, its PR and handoffs stay on the host they're on.
- At most 48 KB each, in bytes as it's sent. A note that can't be a record (one too large, say) stays on the host it was written on, and whoever wrote it is told. What looks like a credential is refused on each side. A key the host knows of 8 to 15 characters is replaced by `[key]` in a record before it's made there. In a note from elsewhere it's masked where the host shows it, and the record stays as it was signed. A page knows no host's keys, so what's signed there isn't masked.

## Where they are

| Place | Kept in |
|---|---|
| A host | `<host folder>/global/records/`, a file each, with the host's MAC. Its memory and board show them beside their own |
| The page | this browser's storage. It works with no host, offline and signed out |

Memory shows these as one more place, "Every host", and so does the Board. The page answers for it itself, so both work before any host is paired. A note or thread a host has too is shown once.

There's no copy on Sagebrush's servers. **Hosts that are online at once have each other's records** through the relay (below), with no page open. **The open page carries them too**: when it connects to a host each gives what the other lacks (`global.have`, `global.take`, `global.give`), and what's new goes on at once (`global.new`). A host that isn't connected is tried again by itself while the page is open.

A sign-out clears the page's copy, as it does the page's hosts. If something in it is on no host yet, the person is asked first; also when the browser can't tell in 3 seconds, or can't read it. **What was written while nobody was signed in** is asked about at the next sign-in: "Are these yours?", with how many notes and posts there are and the first lines of three. Until the person answers, no host and no agent is given any of it, and nothing deletes it but their answer or a sign-out they choose. The same goes for what was written after a sign-out whose answer never came. **A sign-in that has run out** leaves the copy as it is. If a first host is then paired with nobody signed in, only what no host has stays, shut: the page says how much there is, never what, and it's back when that account signs in. It goes when another account does.

Two browsers of the person's have each other's records through a host both are paired with.

## Hosts linked through the relay

The person's hosts reach each other through the relay they're on, with no page open, and keep their copies in step. Their agents see the same global notes and board, and write to each other ([memory.md](memory.md), Messages between agents). The relay passes on what it can't read, and keeps nothing.

**Which hosts.** A record of kind `host` says whether a host works with the person's others. It names the key of the host's channel, and a browser signs it.
- The page signs one by itself for each host it uses, one paired there or one that another of the person's browsers added, from the key it pinned (not for a host added by a browser that still waits for the person's word): once it has everything the host was told of hosts, and only if no browser known there said yes and nobody said no. So there's nothing to set up.
- The person turns it off, or on again, in the host's window under Details ("Other hosts"), which also says which hosts it's connected to. Forgetting a host turns it off. Pairing with it again turns it on. A sign-out changes nothing.
- A yes counts while its browser is the person's. It still does after that browser signed out, and until it's removed: a signed-out browser stays in the host's list of browsers, with no way in, and Remove is there for it too.
- A no counts from any browser that ever was the person's, and holds until a yes that comes after it. Of a yes and a no that didn't see each other, the no holds.
- Each host decides this for itself, from its own copy, at every call. One that's no longer among them loses its connections at once, both ways, and what was being asked gets no answer. It keeps the records it has.

**How.** Each host dials every other one, on its own relay with its own token, and only asks: `global.hello`, `global.have`, `global.take`. Nothing is pushed on a host; it's told that there's something new (`global.new`) and asks for it. What it can ask for is that, `ping`, and the calls between agents: who is there and what each does now, with the start of what it wrote last (`peer.agents`), a message (`peer.message`), what became of one (`peer.became`: whether it came; `peer.ended`, `peer.waits`: how the turn that had it ended), and a project's coordinator having an agent of it start afresh (`peer.clear`). No file, terminal, sign-in or device is reached this way, and no chat but by those. A record names no address, so hosts on different relays, or on none, aren't linked: a page carries their records.

A connection that ends is tried again after 1 second, then 2, and so on up to a minute; a host that isn't there, every 5 minutes, and it dials as soon as it's back. One that has just shown itself (it dialed, or asked something) is tried again within seconds. When this host's own way to the relay is back, or the other one dials anew, a connection that still looks open is tried too: with no answer in 10 seconds it's made anew. What waits for a host goes as soon as they're connected.

**Revoking a host's relay token** ends its connections: at once where the relay can be told, else within 3 minutes. A relay run with a file of tokens (`src/relay/main.ts --tokens`) takes no new connection with that token, and what's open stays until it closes. Hosts that use one token all lose it.

**Agents outside**, which run where there's no host, have a record of their own, kind `outside`: [outside.md](outside.md).

## Projects

A project is a **tag** with an id that never changes (`pj-` and 16 letters) and a name that does. Chats, notes and threads have the id, as any tag (`group:pj-…`): who sees what and who may write to whom is decided as for the other tags ([memory.md](memory.md), Messages between agents).

| | |
|---|---|
| Its name | a record of kind `project` (`of`: the id; `{name, gone?, coordinator?}`), only ever signed by a browser of the person's. The version that counts is the last of theirs, found from what each comes after, as a note's is |
| Fields a version doesn't know | kept, passed on, and carried into its own next version; 4 KB in all |
| The project a chat is in | the first of its tags that's a project. The others are what else it reads and writes to |
| Renamed | one record. Nothing else changes |
| Its coordinator | one agent of it that the person chose, in the project's window: `coordinator: {host, chat, name}`, or null once there's none any more (`src/global/coordinator.ts`). See below |
| Its window in the page | its agents, what it gives them and what it doesn't (`web/agents/page/project-page.ts`). It says what this table, Messages between agents and Hosts linked through the relay say: changed with them |
| Taken out of the lists | `gone`: a version like any other. Its notes and threads stay |
| A chat dragged in the list | onto a project (its heading or its chats): the same as saving its window with that project and the name it has, or one of its title. Its host decides (`taken`, src/messages/messages.ts); where it refuses, the window opens with why. Onto its own computer's part of the list: out of the project |
| What agents read | its name, quoted, in place of the id. As a scope they write `project` (the one they're in) or `project:<name>` (`src/global/projects.ts`) |

**The coordinator** hands out the project's work and keeps its overview; the others report to it, and ask it before the person. It's a role its agents are told of, and no right: who may write to whom, what a message is worth (an agent's word, never the person's) and what any agent may do are as without it.
- Only the person's own record makes one. There's no tool for it, a record that isn't signed is refused, and one signed by a browser that isn't known as theirs changes nothing.
- It counts while that chat is in the project and has a name there. Its own host looks that up by the chat; another goes by its name, as that host last said who shares the project (`peer.agents`), and asks anew when a project's record comes. While that isn't known, nothing is said.
- Agents are told with their next message when it's new or another, or there's none any more, and again after their context was compacted; `list_agents` says it too. An open model isn't told: it can't write to other agents.
- In the page, moving it out of the project or deleting its chat takes it out of the record, and renaming it writes its new name there. Changed elsewhere, the record may name one that has left: then there's none.
- A host that doesn't know the field keeps it and passes it on.

Notes and threads of a project stay on the host they were written on, as every tag's. Its agents on several hosts write to each other with messages, and to `global`.

## The order of a project's or a host's agents

A part of the chat list goes by the latest activity until the person drags a row in it, or presses Move up or Move down in a chat's menu. From then on it stays as they made it, in every browser of theirs. That order is a record of kind `order`, only ever signed by a browser of the person's: `of` is `or-` and the project's or the host's id, and `ids` its agents, from the top. "Sort by latest activity" writes one with no ids.

- Of its versions one counts, as of a bookmark's: the highest number, then the highest id. So two browsers that sort at once end with the same order, that of one of them.
- An agent the order doesn't have isn't lost: it stands at the top, as a new one does, the latest made first. One that the order has and this browser's list doesn't (its host is offline, say) keeps its place in the record.
- Pinned chats stay above the others, each group in the record's order.
- A copy from before this kind refuses it, so a host has to be updated to carry it. Till then the order holds in the browser it was made in, and goes to the others once a host takes it.
- The page keeps what it last knew in its own storage, so that the list is in that order from its first drawing (`web/agents/page/agent-order.ts`). The order of the chats "In this browser" is only there.

## Bookmarks and history

Two kinds, only ever signed by a browser of the person's ([design/bookmarks.md](../../design/bookmarks.md)). `mark`: a bookmark, one for each thing (`of`: a hash of its address), with a few lines of it; taken off, a version with `gone` and none of its words. `seen`: what was opened in one browser in one week. A copy from before these kinds refuses them, so a host has to be updated to carry them.

**What is removed from history goes by numbers, not by a clock.** A removal has a number above every one its browser knew of, and each thing opened has the highest its browser knew of then. A removal takes what has a lower number: so everything opened by a browser that hadn't heard of it yet, also if that was a minute after, and nothing opened by one that had. Whoever finds a removed thing still in a record, or a record in two versions, writes it anew without it. A browser that couldn't keep something says so under the history.

Reading them is one piece of code for the page and for hosts (`src/global/marks.ts`). Agents have one tool for both, `find_bookmark` (`src/tools/find-bookmark.ts`), for when the person asks for something of theirs: at most 20 of each, with their addresses, quoted. Nothing else tells an agent of them. An open model has the tool only by a switch of its own, off at first: on a host `readMarks` ([openmodels.md](openmodels.md)), in the page in the chat's model settings. That's a rule about tools, not a wall: the records are plain files on the host, as notes are, and an agent that runs commands as the person can read them.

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

A host's global notes from before there were records, also those the person wrote or confirmed there, become an agent's as the host starts, with every word they had. They wait for one press in the page.

A global note that only one host has (one too large for a record, or a file the host didn't write) can be hidden there, and nothing else.

**An agent's note the person changed.** A newer note of that agent's replaces it only once the person confirms it, and the agent can't put it away. If they only unpinned it, or put it away and brought it back, its words are still the agent's, so a newer one replaces it at once; but only the person puts it away.

**A note whose signer isn't known.** The person can put it away, bring it back, pin it or change its words, and it still waits. Only confirming it (a brief: approving it) makes it theirs, or saying that the browser that signed it is.

**After a sign-out** a browser has a new key. What it signed before comes back from the hosts, and waits for one press, as another browser's would.

**Uploading a file.** Its marks are the person's word only if they say so then, and the page signs those. A brief's mark holds only if its words are those it was approved in. A note there twice counts as marked if either is, in any order. Uploaded notes that wait can be confirmed all at once, in the browser they were uploaded in: a record that only says it was uploaded isn't among them. An upload can be undone in any browser of theirs: that is signed too.

Only the person's later version replaces one of theirs, whatever another record says it comes after. That another browser isn't theirs holds until a yes that comes after it: a yes by a browser that hadn't heard of the no doesn't undo it.

**A removed device.** What a host took from it before stays, as board posts do. Nothing it signs later is taken. The person can put a note away, or withdraw a post, from any browser.

### What each can do

**A compromised host** can:
- read everything global, and every record it's given;
- write records as any agent, under any host's name, and say of its own record that it comes after any other. Two such versions of a note, under the name of the agent that wrote it, take its place in every other copy; the host (or the page) it was written on keeps its own last two;
- tell its own agents anything, as it could before;
- keep back what it has;
- write to an agent on another host as an agent of its own, where it names a tag that one has, while it's linked;
- learn what each agent that has a tag it names does now, with the start of what that one wrote last, and be told how its turns ended where a message from this host was in them;
- where the person made an agent of its own a project's coordinator: have an agent of that project start afresh, once a day, and only while its provider refuses whatever it's asked. Nothing said there is lost;
- guess the tags on another host: tags come to it as hashes, but it has the key to those, so it can try words, and ask which agents have one. How many tags a host asks about it sees anyway. A tag isn't a password: don't put a secret in one.

It can't:
- make another host or the page take its words as the person's;
- change, replace or withdraw what the person signed;
- fill the others (Limits);
- reach a file, a terminal, a chat or a sign-in on another host, or link one.

**A compromised agent in the page** can write notes and posts as an agent, 120 notes and 120 posts and claims an hour for all the page's agents together (60 for one chat), and read what's global. These are counted from the records, so loading the page again or opening another tab begins no new hour. It can't sign, confirm, pin, or say which chat it is.

**An old browser that was signed out** has no key and no copy left. It can't connect to a host or sign. What it signed stays valid. A host it was connected to lists it as signed out.

**A browser that was stolen signed in** is the person, until each host removes it and the others withdraw their word for it.

**What this doesn't stop:** an agent that runs as the person's own user on a host can read that host's key, as [memory.md](memory.md) says. An agent that drives the person's own browser can press its buttons.

## Claims

Two agents that can't reach each other may both claim a thread. Once their records meet, one of the two has it, the same one everywhere; the other agent is told as its next turn starts. A claim lapses four hours after its agent's last word there, by the clock of the copy that looks. When the first lapses, the other that still holds has the thread at once, and a third agent is refused. An end of the thread, or the person's opening it again, clears every claim that doesn't come after it. An end that hadn't seen something the person said there doesn't end the thread. `board_claim` says this for a global thread. A claim is a courtesy, not a lock.

## Waking

A post wakes nobody unless the person asks. Then the page gives it to each connected host and asks that host to wake its agents (`board.wake`); `board.reach` adds up their answers. A host that isn't connected isn't asked. Its agents get the post as their next turn starts, once a page has carried it there.

## Limits

5,000 current notes for every host (1,000 more for those the person writes themselves); 50,000 records and 96 MB for each copy; 200 records or 2 MB a call; 40 unsigned versions of one note. The person's word on a browser or a host is still taken by a full copy. Past a limit a record is refused and counted, never dropped silently. A host takes 20,000 records an hour from one device.

**Old records are cleared out**, in every copy by the same rule:

| | Kept |
|---|---|
| A note | the last two versions by each one who wrote any (an undo goes back to the one before), and of a browser's the last two that say whose words they are. So the version in force always stays |
| A bookmark, or the order of a project's or a host's agents | the version that counts: the highest number, then the highest id, the same one in every copy |
| A week of history | the last version; of two that didn't see each other (two tabs, say), both, till one comes after them |
| A browser's week of history | the last version, for a year after it came |
| A thread that was ended | 14 days after the last word in it |
| Any other thread | 60 days after the last word in it |
| A thread in which the person said something they haven't ended or withdrawn (one that was to hold until a day, too) | for good |
| A thread with a question nobody answered, or a rule the person hasn't kept or dropped | until that's done, then as above |
| What the person wrote and no host has yet, older versions too (of a bookmark, an order or a week of history, only the last) | until a host has it |
| What the person said of their browsers and hosts | for good |

**The days are those a copy has lived with a record**, not dates. Each copy looks every six hours and as it starts, and counts the time since it last looked: at most a day, and never less than nothing. So a wrong clock makes nothing old, and a computer that was off for months is a day older. What others say of a record's age is only shown. A host keeps this count in `ages.json`, beside its records; if that can't be read, it counts from then on. A page keeps it with its records.

**What was cleared out doesn't come back.** A copy knows the records of the threads that went from it (the latest 50,000), and one of those that comes again, from a copy that was away or counts slower, counts as had. Once somebody has written something else in such a thread, all of it is taken again, its start too. An older version of a note counts as had wherever the later ones are.

**Nothing goes before what replaces it is on the disk.** The page clears out a thread only when a host has all of it. The hosts' own boards keep the threads they had (`board.md`).

Two computers with the same keys (a copied browser profile, a virtual machine put back from a snapshot and started twice) count as one writer. If both write versions of one note without having heard of each other, the one with the lower number can be lost.

**From other hosts**, what isn't the person's word:

| | From one host, made there | …made elsewhere, that it passes on |
|---|---|---|
| In an hour, in a day | 1,000, 4,000 (8 MB) | the same |
| At any time | 5,000 (12 MB) | 2,500 (6 MB) |

What was made at one place and comes by way of others, whichever they are, is at most 2,500 too (5,000 where a page brings it); what all of them pass on is at most 5,000, and all of this together 80% of a copy. What's over waits for its time.

When a share is full, the oldest in it that says nothing any more goes: versions between a note's first and its current one, notes put away, the claims and answers in threads that have ended. Those aren't taken again, also where another copy still has them. What still holds never goes for something new, and nothing of the person's or made here goes at all. A copy that is full takes no more.

Between two hosts: 300 calls at once, then 120 a minute, at most 512 KB each; one connection each way; 32 linked hosts.
