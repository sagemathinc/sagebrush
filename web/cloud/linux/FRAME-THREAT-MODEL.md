# /linux/frame: what an in-browser agent can reach

Claude Code and Codex run in a Linux guest inside `/linux/frame`, on the Linux origin. The Agents page on the app origin
frames it (launch gate O1: no unkernel guest on the app origin). The guest runs its agent without permission prompts,
so the limits below are the whole of what it can do outside its own Linux.

## What the guest can reach

- **The person's files:** only through Sagebrush's tools. The page answers them under a grant
  (`web/workspace/agent-frame-host.ts`), and checks every call in the frame and in the page:
  - the tool must be in the grant;
  - the call must be for a chat whose turn this page sent on the current port;
  - the actor must be that chat's agent.
  - Reads cover this browser's files by default, and every Files place only for a chat where the person turned that on.
  - Writes and edits are allowed in this browser's storage only, where history is kept, credited to the agent, and on a
    revision it has read.
  - Run verbs (run_notebook, run_file, latex_build) are allowed on this browser's files, during the turn.
  - A picture (PNG, JPEG, GIF, WebP) is read as an image: the page checks its size in pixels before it decodes it, draws
    it again at most 1568 pixels across, and sends that drawing (a PNG or JPEG), never the file's own bytes.
- **My files as a folder:** where the person has My files on, the guest has it mounted at `/cloud`, and any program in it
  can use it, not only the agents' tools. The guest is one machine for every chat in the tab, so an operation can't say
  whose it is. The page answers each one (`agent-frame-host.ts`, `web/agents/page/linux-cloud.ts`,
  `web/agents/om/linux-cloud.ts`):
  - only while a turn the page sent on the current port runs, and not from the moment the person presses Stop;
  - within what every chat at work may do: what is off for one of them isn't there for any, and while Claude and Codex
    both work it is only read;
  - only paths below `/cloud`, each argument checked, at most 4 MiB an operation and 512 at once;
  - a file that was there before is changed only over the version the program had, never renamed or removed; what the
    agent made in this turn may be, and goes to the Trash. A notebook or a board, and the folders of mounted volumes,
    are only read. The Trash isn't there;
  - where one turn is stopped and another goes on, a file open to write just then may be cut in the middle: it replaces
    nothing, what was written is saved beside it, and the person is told;
  - each change is credited to the agent that made it.
- **The pictures of the person's message:** sent with it. Only this browser's attachments (`/Attachments/<folder>/<name>`)
  that the message itself names (as the chat's own Markdown reads it; a file attached under another name if its bytes
  are a picture's), never a web address or a picture named in a conversation carried over, at most 8 and
  8 MiB of base64 together, drawn again as above. The page picks and checks them, and the frame checks them again
  (`web/workspace/message-pictures.ts`).
- **Its terminal's window:** the frame's terminal is a tab in the page's terminal panel. The frame can ask for its tab to be
  shown or hidden, and says how it's going in a line of plain text. It never takes a host's shell away from the person using
  it. A browser lets a frame take the keyboard at any time; the page takes it back when it sees that a tab out of sight has
  it. The page tells it the colours to draw in, and nothing else; what's typed in it is typed in the frame, and the page
  never sees it.
- **Claude Code's sign-in on a touch screen:** a card in the frame, over the terminal, with the link and one field for the code.
  Behind it `claude auth login` runs in Linux; what it prints is written nowhere, for the code is in it. The link comes out of
  Linux, so the card opens it only if it is https on claude.ai, claude.com or anthropic.com, or a host under them, and
  otherwise shows the terminal. A code goes to the login whose link it is for, and to nothing after it. The clipboard is
  read only in a tap on the field, where the browser gives it to the frame at all (the page gives it no permission), and what
  isn't such a code is dropped. Neither the page nor any storage gets the code: kept is only that a sign-in was open in
  this tab, and how often it was opened again (`sessionStorage`, on both origins; the page keeps no number), so that a page
  the phone dropped meanwhile opens it again.
- **No other access:** no shell on the person's computer, no keys, no page storage. The app origin and the Linux origin
  share no storage. Each account has a disk of its own there, with its agents' sign-ins on it. The frame
  asks the site who is signed in right before each message goes to an agent, at each opening of its terminal, and every
  5 minutes; from a click on Sign out on, the page has it give nothing new to an agent. With somebody else signed in,
  its Linux ends, and nothing begins in that frame again.
- **One Linux in a browser:** one tab at a time has the account's disk, by a lock on the Linux origin that is held until that
  Linux has ended. No tab runs one on a copy. Another tab gets it only when the person says "Use it here" there: the first tab
  writes its disk, ends its Linux and lets go of the disk, in that order (`web/agents/page/linux-tab.ts`). A tab that doesn't
  answer, or can't write its disk, keeps it. A page script on the app origin could ask for the same; it could end that
  Linux by closing the page's frame anyway, and gets nothing of what is on the disk.
- **Signing out of an agent in this browser** (`forget`): the page names an agent, or all of Linux, and hears only that it's gone, or
  why not. The frame ends that agent's processes, removes its sign-in's files and looks that they are gone; for all of
  Linux it deletes every account's disk once no tab holds one. Where a phone's earlier disk (IndexedDB) was passed over for one in
  the file storage, the sign-in on the earlier one isn't reached: the answer is then "earlier", never that it's done.
- **The network:** only through the relay. The relay connects only to an allow list of hosts, on port 443, with no IP
  literals or private addresses. The page's policy (`connect-src`) names one relay, the deployment's own
  (`deployments.ts`), and the frame refuses any other address the site gives it.
  - Each connection takes a token of its own, asked of the site when it is made. It is sent as a WebSocket subprotocol,
    never in an address (DEV's relay still takes it there: `RELAY_BY_QUERY`), and the guest never has it.
  - An account the site or the relay turns off: nothing new connects, and its running turns end.
  - In production the list is the agents' own services only. The agents are told so, and Claude Code's WebFetch, which
    fetches from the guest itself, is off.

## Deployments

DEV and production each have their own Worker, origin, private bucket, asset key and relay; nothing is shared, and a pass
or a cookie of one opens nothing on the other. Production serves the frame and the frame's files only.

## What does not bound it

- **The relay's host list is not an exfiltration boundary.**
  - Account hosts (the model providers' APIs, GitHub, npm, PyPI) accept uploads under whatever credential the request
    carries, including one an attacker supplies.
  - Hosts served from a shared CDN can be reached by fronting.
  - Inspecting TLS to tell these apart is out of scope by design.
- **The bound is the grant's read reach.** An in-browser agent can send anything it can read to anyone, if text it reads
  tells it to (prompt injection, for example in a file or a web page it reads).

## Read scope (decided)

The owner decided on Dec 21 2026: "My files by default". An in-browser agent's file tools read only this browser's
files by default. The person's paired computers and other Cloud places are readable only when they turn on "Also read
my computers and Cloud" for that chat. That choice is kept per chat.

Planned, not in this change: a per-agent read grant. In the agent's settings, the person can say "This agent may also
read: my computers / Cloud / specific folders". The grant is shown in the composer, and each widening is recorded here.
The owner asked on Dec 21 2026 for "an explicit mechanism to expand read permissions for a specific agent".
