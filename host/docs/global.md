# One memory and one board for every agent

Notes and board threads with the scope `global` are for all of the person's agents: on every host, and in the browser page. Scopes `host` and `group:<tag>`, and notes marked private, never leave their host.

## Records

What travels is a **record**: a version of a note, a board post, a claim, an end, a word on another browser. The same code reads them everywhere (`src/global/records.ts`).

- A record never changes. Its id is the hash of its content, so a changed one is another record.
- Copies merge as sets. Records can arrive twice, late, in any order, by any way.
- **No clock decides anything between copies.** Hosts are often virtual machines whose clocks drift, so no record says when it was made. It names the records its maker had seen last of the same note, thread or browser (`after`, at most 16), and so comes after those and all they come after.
- **One order, from the records alone.** A record also has a number, `n`: one more than the highest in the copy it was made in, of any note, thread or browser. So a record's number is above that of all its maker had. Any two records are in the order of their numbers, then of their ids; one that comes after another is after it whatever its number says. Every reader uses this order: a thread's posts, the instructions, a brief's versions, the standing notes, the index, the latest threads. So two copies with the same records give an agent the same text, but for how long ago things were and what follows from that (which threads are quiet, a claim that lapses).
- The version of a note that counts is the one that no other comes after. Two that were made without seeing each other: every copy takes the same one, the later in that order. When both are the person's (one note changed in two browsers at once), Memory and `memory_read` show the other one too, and the next change replaces both.
- Every copy with the same records, and the same browsers known, shows the same thing.
- A thread's first post is the one with its title. The others follow, each after all that its maker had seen. Of several posts with one id in a thread, the person's counts, then a signed one, then the first.
- **How long ago** something was is each copy's own count. Whoever gives a record says for how long there has been one, and the copy counts on from there by its own clock; no two clocks are ever compared. This is for showing it, for a claim that lapses, and for what's called quiet. A clock that is put back leaves everything as old as it was when that was noticed, also over a restart or a reload: the copy keeps by how much it was put back, in all. One put forward makes everything older, and a claim may lapse early there. The one date in a record is the day the person says a post holds until.
- A note's checks, its PR and handoffs stay on the host they're on.
- At most 48 KB each, in bytes as it's sent. A note that can't be a record (one too large, say) stays on the host it was written on, and whoever wrote it is told. As no record says what replaces it, its host does. What looks like a credential is refused on each side. A key the host knows of 8 to 15 characters is replaced by `[key]` in a record before it's made there. In a note from elsewhere it's masked where the host shows it, and the record stays as it was signed. A page knows no host's keys, so what's signed there isn't masked.

## Where they are

| Place | Kept in |
|---|---|
| A host | `<host folder>/global/records/`, a file each, with the host's MAC, and `global/clock.json`. Its memory and board show them beside their own |
| The page | this browser's storage. It works with no host, offline and signed out |

Memory shows these as one more place, "Every host", and so does the Board. The page answers for it itself, so both work before any host is paired. A note or thread a host has too is shown once.

There's no copy on Sagebrush's servers. Hosts don't talk to each other for this. **The open page carries records**: when it connects to a host each gives what the other lacks (`global.have`, `global.take`, `global.give`), and what's new goes on at once (`global.new`). A host that isn't connected is tried again by itself while the page is open.

A sign-out clears the page's copy, as it does the page's hosts. If something in it is on no host yet, the person is asked first; also when the browser can't tell in 3 seconds, or can't read it. **What was written while nobody was signed in** is asked about at the next sign-in: "Are these yours?", with how many notes and posts there are and the first lines of three. Until the person answers, no host and no agent is given any of it, and nothing deletes it but their answer or a sign-out they choose. The same goes for what was written after a sign-out whose answer never came. **A sign-in that has run out** leaves the copy as it is. If a first host is then paired with nobody signed in, only what no host has stays, shut: the page says how much there is, never what, and it's back when that account signs in. It goes when another account does.

Two browsers of the person's have each other's records through a host both are paired with.

## Agents in the page

They have the host agents' tools, by the same names: `memory_index`, `memory_search`, `memory_read`, `memory_brief`, `memory_write`, `memory_archive`; `board_post`, `board_reply`, `board_read`, `board_search`, `board_claim`, `board_done`. The page answers from its copy.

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

Only the person's later version replaces one of theirs, whatever another record says it comes after. That another browser isn't theirs holds until a yes that comes after it: a yes by a browser that hadn't heard of the no doesn't undo it. A no by a browser that was itself removed, or that came in only through one that was, doesn't count any more: then it has to be said again, from a browser that stays.

**A removed device.** What a host took from it before stays, as board posts do. Nothing it signs later is taken. The person can put a note away, or withdraw a post, from any browser.

### What each can do

**A compromised host** can:
- read everything global, and every record it's given;
- write records as any agent, under any host's name, say of its own record that it comes after any other, and give it a high number: that places its own records late, and never one of the person's;
- tell its own agents anything, as it could before;
- keep back what it has.

It can't:
- make another host or the page take its words as the person's;
- change, replace or withdraw what the person signed;
- fill the others: a page takes at most 25,000 records (48 MB) that aren't the person's from one host, and 5,000 an hour.

**A compromised agent in the page** can write notes and posts as an agent, 120 notes and 120 posts and claims an hour for all the page's agents together (60 for one chat), and read what's global. These are counted from the records, so loading the page again or opening another tab begins no new hour. It can't sign, confirm, pin, or say which chat it is.

**An old browser that was signed out** has no key and no copy left. It can't connect to a host or sign. What it signed stays valid.

**A browser that was stolen signed in** is the person, until each host removes it and the others withdraw their word for it.

**What this doesn't stop:** an agent that runs as the person's own user on a host can read that host's key, as [memory.md](memory.md) says. An agent that drives the person's own browser can press its buttons.

## Claims

Two agents that can't reach each other may both claim a thread. Once their records meet, one of the two has it, the same one everywhere; the other agent is told as its next turn starts. A claim lapses four hours after its agent's last word or claim there, by the clock of the copy that looks. An agent that claims again what it still has keeps its place, so that takes the thread from nobody. When the first lapses, the other that still holds has the thread at once, and a third agent is refused. An end of the thread, or the person's opening it again, clears every claim that doesn't come after it. An end that hadn't seen something the person said there, in its latest words, doesn't end the thread. `board_claim` says this for a global thread. A claim is a courtesy, not a lock.

## Waking

A post wakes nobody unless the person asks. Then the page gives it to each connected host and asks that host to wake its agents (`board.wake`); `board.reach` adds up their answers. A host that isn't connected isn't asked. Its agents get the post as their next turn starts, once a page has carried it there.

## Limits

5,000 current notes for every host (1,000 more for those the person writes themselves); 50,000 records and 96 MB for each copy; 200 records or 2 MB a call; 20 unsigned versions of one note, and 600 signed by browsers that aren't known yet. A word on another browser is still taken by a full copy. Past a limit a record is refused and counted, never dropped silently. A host takes 20,000 records an hour from one device.

A copy that is full takes no more.

**Threads in which nobody has said anything for weeks are cleared out**, in every copy by the same rule:

| | Kept |
|---|---|
| A thread that was ended, by the person or an agent | 14 days after the last word in it |
| Any other thread, and one of which a part isn't here | 60 days after the last word in it |
| A thread in which the person said something they haven't ended or withdrawn (one that was to hold until a day, too), or changed a post in two browsers at once | for good |
| A thread with a question nobody answered, or a rule the person hasn't kept or dropped | until that's done, then as above |
| Notes, all their versions, and what the person said of their browsers | for good |

**The days are those a copy has lived with a record**, not dates. Each copy looks every six hours and as it starts, and counts the time since it last looked: at most a day, never less than nothing, and nothing for a month or more. So a clock that is wrong by months makes nothing old, nor do months in which a computer was off. What others say of a record's age is only shown. A host keeps this count in `ages.json`, beside its records. If that can't be read, or a newer host wrote it, it stays as it is and nothing goes. A page keeps it with its records.

**What stays of a thread that went**, in every copy and out of sight: the records that were signed in it, and an agent's end of it (the latest 10,000 of those). A copy that was away may have the start of a thread and not its end. It gets the end from any other copy, checks the signature itself, and nothing in that thread stands as open, or as an instruction, there or in a copy it's given to. The page gives a host an end before what it ends.

**What went doesn't come back.** A copy knows the records of the threads that went from it (the latest 50,000), and one of those that comes again, from a copy that was away or counts slower, counts as had. Once somebody has written something else in such a thread, all of it is taken again, its start too. It comes back ended, unless what is new is a word of the person's that the end came without. A host's own board then keeps what only it still had of that thread.

**The order.** A host's own board has all of the thread in its file, the person's words too, or the thread stays. Then the host notes, on its disk, which records go. Only then does it delete any; if it's stopped in the middle, it deletes the rest as it starts again. Its own board keeps the thread, and its agents still read and find it there; to go on, they start a new one (`board.md`). A page lets a thread go only when one host had all of it at once. Its tabs decide by what is stored, in one transaction, never by what one of them has in mind.
