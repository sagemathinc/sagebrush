# New agents from the command line

On the computer the host runs on:

    sagebrush-host agent new NAME                       one agent, idle until it's written to
    sagebrush-host agent new NAME --first brief.md      …at work on that message at once (--first-text 'the text itself')
    sagebrush-host agent new 'tests{n}' --n 7-10 --first-text 'You are tests{n}. Run part {n} of the tests.'
    sagebrush-host agent new --from agents.json         a list of them
    sagebrush-host agent list                           the agents here (--json for a program)

Choices for each: `--on claude` (the default) or `codex`, `--title`, `--folder`, `--model`, `--effort`, `--account` (one of the
host's sign-ins, by its name) and `--tags a,b` (its projects). `--dry-run` says what would be done and changes nothing.

`{n}` becomes the number in every text: the name, title, folder, account, tags, the first message and its file's name.
`--n` takes `7-10` and `7,8,12`.

A list has the same fields, and `first_text` for a message written there. A file is looked for from the list's own folder:

    [{ "name": "lead", "on": "codex", "first": "briefs/lead.md" },
     { "name": "tests{n}", "n": "7-10", "account": "claude-{n}", "tags": ["tests"], "first_text": "You are tests{n}." }]

- The whole list is checked first. With anything wrong in it, no agent is made. Don't put a key in it: that's refused.
- You can run it again. An agent whose name is there already is left alone, whatever the list says of it, and isn't sent
  the first message either. One that was only half made when the host stopped is finished.
- `--folder` is the folder an agent works in once it's held to a mode (on the Agents page). A new one may do everything, and
  works in the host's own folder: name the folder in its first message.
- First messages go out 3 seconds apart, so that many programs don't start in one moment. The command waits for them. If
  you stop it, the host still makes the rest.
- A first message counts as one from the command line, not as your own word: an agent can't pass it on as something you said.
- An agent begins on its `--account` and stays there as any does: it moves to another sign-in when that one is limited, and
  the host may choose anew after a restart.
- A name follows the rules of every agent's name, and one that another agent in the same project had can't be used again there.

# A message from a script

    sagebrush-host agent send lead --file report.txt --from queue-watchdog
    sagebrush-host agent send lead,tests7 --text 'master is red' --from queue
    some-program | sagebrush-host agent send lead -

NAME is an agent's name, or its chat's id. An idle agent is woken by the message; one at work gets it
into its running turn, at its next step. While it can't take one there (it waits for your permission, say), the message
waits, at the latest until that turn ends.

- The command ends with 0 only once the host has written the message down for every agent named. After that a restart
  doesn't lose it, and it's sent once. With a name that isn't there, nothing is sent to anyone.
- It says for each agent where the message stands: written down and waiting (what for), held, given, or read. "Written down"
  doesn't mean that the agent knows of it.
- `--until-read 60` waits up to 60 seconds until every agent named has read it. The command then ends with 0 if all have, and with 3
  if it's written down but not known to be read by all: don't send it again, it still goes, once.
- While the host restarts, the command waits up to 20 seconds for it (`--wait 60` for longer), and still sends once. If no
  host answers, it ends with 4: the message may have been written down or not. Any other failure ends with 1.
- The agent is told that a program on this computer sent it, with the word after `--from`. It never counts as your word, or as
  another agent's: any program you run here could send one.
- It counts as a wake-up: while you have paused those, or the day's budget is used up, it's held and goes later. The command
  says so.
- At most about 31,000 characters, 50 agents at once, 120 messages a minute, and 100 waiting for one agent. Past any of these,
  nothing is sent. A message with what looks like a key in it isn't sent either.
- Only for agents of the host on this computer. For another computer, run the command there, over `ssh` say.
