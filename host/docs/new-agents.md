# New agents from the command line

On the computer the host runs on:

    sagebrush-host agent new NAME                       one agent, idle until it's written to
    sagebrush-host agent new NAME --first brief.md      …at work on that message at once (--first-text 'the text itself')
    sagebrush-host agent new 'tests{n}' --n 7-10 --first-text 'You are tests{n}. Run part {n} of the tests.'
    sagebrush-host agent new --from agents.json         a list of them
    sagebrush-host agent list                           the agents here (--json for a program)

Choices for each: `--on claude` (the default), `codex` or `open`, `--title`, `--folder`, `--model`, `--effort`, `--account` (one of the
host's sign-ins, by its name) and `--tags a,b` (its projects). `--dry-run` says what would be done and changes nothing.

`{n}` becomes the number in every text: the name, title, folder, account, tags, the first message and its file's name.
`--n` takes `7-10` and `7,8,12`.

A list has the same fields, and `first_text` for a message written there. A file is looked for from the list's own folder:

    [{ "name": "lead", "on": "codex", "first": "briefs/lead.md" },
     { "name": "tests{n}", "n": "7-10", "account": "claude-{n}", "tags": ["tests"], "first_text": "You are tests{n}." }]

- The whole list is checked first. With anything wrong in it, no agent is made. Don't put a key in it: that's refused.
- You can run it again. An agent whose name is there already is left alone, whatever the list says of it, and isn't sent
  the first message either. One that was only half made when the host stopped is finished.
- `--on open` needs `--model`: one of the open models this computer has already, by its name at the provider, as
  `deepseek/deepseek-v4.1-flash` (or its id here, if two have the same name). It has no `--account` and no `--folder`, and may do
  only what is ticked for that model in Sagebrush.
- `--folder` is the folder an agent works in once it's held to a mode (on the Agents page). A new one may do everything, and
  works in the host's own folder: name the folder in its first message.
- First messages go out 3 seconds apart, so that many programs don't start in one moment. The command waits for them. If
  you stop it, the host still makes the rest.
- A first message counts as one from the command line, not as your own word: an agent can't pass it on as something you said.
- An agent begins on its `--account` and stays there while there's room: it moves to another sign-in only when that one is
  limited, nearly full or signed out. Without `--account` the host chooses, by what each subscription's
  week has left and when it resets (`docs/agents.md`).
- A name follows the rules of every agent's name, and one that another agent in the same project had can't be used again there.

# A message from a script

    sagebrush-host agent send lead --file report.txt --from queue-watchdog
    sagebrush-host agent send lead,tests7 --text 'master is red' --from queue
    some-program | sagebrush-host agent send lead -

NAME is an agent's name, or its chat's id. An idle agent is woken by the message; one at work gets it within its turn, as it does
another agent's message, and the command says so. What can't go into a turn goes as that ends, before anything newer.

With `--low` the message begins no turn: an idle agent gets it with its next one, whoever begins that, and one at work within its turn.
Use it for news that nobody has to act on at once. What is sent without it doesn't wait behind such messages.

- The command ends with 0 only once the host has written the message down for every agent named. After that a restart
  doesn't lose it, and it's sent once. With a name that isn't there, nothing is sent to anyone.
- While the host restarts, the command waits up to 20 seconds for it (`--wait 60` for longer), and still sends once.
- The agent is told that a program on this computer sent it, with the word after `--from`. It never counts as your word, or as
  another agent's: any program you run here could send one.
- It counts as a wake-up: while you have paused those, or the day's budget is used up, it's held and goes later. The command
  says so.
- 120 messages go in a minute, and 100 to an agent that hasn't taken the ones before. What comes past that is taken too: it
  waits on the disk (`programs/` in the host's folder), and goes in its order as there's room. The command says so, and ends
  with 0. Many that wait for one agent don't keep another agent's waiting.
- At most about 31,000 characters, 50 agents at once, and 1,000 waiting for one agent. Past any of these, nothing is sent. A
  message with what looks like a key in it isn't sent either.
- Only for agents of the host on this computer. For another computer, run the command there, over `ssh` say.
