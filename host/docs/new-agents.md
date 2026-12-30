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
