# The terminal

The person's own terminal on this host, in their paired browser. The code is `src/term/terms.ts`, the calls are in
`src/verbs/term.ts`; the page's part is `web/agents/page/host-term.ts`.

**A shell can do all this OS user can**, the host's own folder and keys included. That is the reach of the person's own ssh
session. A paired browser can already have an agent run commands here, so the terminal gives a paired device nothing
new, only directly. Pair only browsers you would give a shell to.

## Who may use it

Only a paired browser. A peer host and the other kinds of client are refused, and no agent's tool opens a terminal. Whose a
terminal is comes from the connection's device key, never from what a call says.

What it doesn't stop: agents run as the same OS user, so an agent's command can reach the person's programs, a terminal
among them, as it can their files. Separate users or a container are what keep agents apart.

## Three kinds

- **The shell** (id `main`): one per host, a login shell in the home folder. It goes on when the page is closed, and any of the
  person's paired browsers joins the same screen. It ends with `exit`, with End shell, or when the host stops or upgrades.
- **A shell in a folder**: the browser's that opened it. The host's own folder is refused as a start; that avoids a surprise,
  it isn't a wall. If the folder is gone the shell starts in the home folder and says so.
- **A sign-in**: the page names which of the host's sign-ins, and the host works out what to run. A page can't name a program, an
  argument or a variable.

The last two are kept 10 minutes for their browser when its connection goes, then ended. Closing them, signing that browser
out while it's connected, or removing it from the host, ends them at once. The shell isn't ended when a device is removed.
Ending one is a hang-up, as when an ssh connection ends; the shell and the program in front in it, if they ignore that, are
killed 3 seconds later (at once when the host itself stops, also one that was ended just before). What was left to go on in the background (`nohup`, `tmux`)
goes on.
`host.status` says how many run (`terminals`, when there are any), so a page can say before an upgrade that it ends them.
Signing out or removing one of the host's sign-ins first ends the terminals still signing in to it, and waits until their
program is gone, so that none is completed afterwards.

## Output and input

- Each terminal keeps its last 1 MiB of output, in memory only. Every piece says the byte it starts at, so a page
  that was cut off asks for the rest from the byte it has: nothing is lost or repeated while it's still kept, and a gap shows.
- A page is sent at most 384 KiB more than it said it has taken (`term.ack`). One that stops reading holds up no other.
- A program that writes faster than the connection carries isn't slowed: the page misses the middle of such a flood, sees
  that it did, and has the last of it whole.
- Calls on a connection are taken in the order they come, so a page may send the next keys before the last answer.
- A page may say where in its own typing a call starts (`src`, `from`). One sent again after a lost answer is then typed once,
  and nothing is typed ahead of a part that was refused or never came: a page's typing is taken from its first byte on.
- When a program doesn't read, at most 1 MiB of typing waits; more is refused, and nothing of that call is typed.
- Once a part of what was typed is refused, the page sends nothing typed after it until the person has seen that and goes on:
  the rest of a line without its beginning would be another command.
- Output goes out at once, and in pieces at least 5 ms apart while more keeps coming.
- The host says when a program hides what's typed, as when it asks for a password (`hidden` in the answers, `term.hidden`
  as it changes). It's read from the terminal's own settings: line editing by the terminal, without its echo. A shell edits
  its line and echoes by itself, so it isn't taken for one. A program that reads a password in raw mode, as `ssh` does for
  one asked on the far side, isn't seen this way.
- On a far host the page shows typing at a prompt before its echo is back. That is drawn over the terminal and never sent
  or kept, only where the echo was seen, and it's gone once the output says otherwise. The page's rules are in
  `web/term/predict.ts`.

- With the shell open in more than one page, one is in use: the last the person went to or typed in (`term.resize` with
  `use`). The shell has that page's size, and only that page answers what a program asks of its terminal, such as where the
  cursor is; the host tells each page which it is (`term.pages`). When it goes, the page that joined last is.
- What a program asks while no page is connected is answered by the page that comes back, for up to 5 seconds. A later answer
  would be typed into whatever reads next. The host says from which byte of the output on it may be answered (`asked`, `lost`), and
  which page that was in use when its connection broke may answer more (`by`, the name it was given as `me`).
- Ending names the run that was meant (`term.end` with `run`): a shell started since isn't ended by a late request. End pressed
  before the page has the shell waits for it, and leaves one alone that may have started after it was pressed (by its `age`). What
  was typed before End and hadn't gone, and what is typed until End is answered, isn't typed. The page says that a shell
  ended only once the host has said so: if the connection breaks first, that it may still be running. Stop on a
  sign-in ends it whichever pages show it, and one still being opened never starts.

## What is logged

That a terminal opened and ended, its kind, the device's fingerprint, how long, and the exit code. Never what was
typed or shown, the folder, or which sign-in.

## Limits

Four of its own per browser (one that ended counts until its page has its last output, at most 10 minutes after its end: that output isn't thrown away for a new terminal, which is refused), sixteen on the host (one place is always the shell's), 10 to 500 columns, 3 to 200 rows. No
terminal on Windows yet.
