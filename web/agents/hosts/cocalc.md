# Make a CoCalc project a Sagebrush host

For the agent that does the setup. Tried: not tried yet.

A host is a computer where Claude Code or Codex works for a person, on that computer's files. The person talks to it from https://sagebrush.space/agents/. After these steps this CoCalc project is one, and it's a host again each time the project starts.

## Rules

- Run the commands in a terminal of the CoCalc project. If you aren't in the project, tell the person so and stop.
- Never ask for a token, a password or a pairing link in this chat, and never print one. The person types them in a terminal of their own.
- Do the steps in order. After each one run its check. If a check fails, see "When something fails"; don't go on.

## Tell the person first

Say this, and wait for a yes:

> Everybody who can open this project, now or later, can use this host as you: read its chats, use its agents, use the Claude Code or Codex account signed in here, and copy this host's keys and its relay token. They can also let their own browser in at any time. Use a project that only you can open. The host is online only while the project runs. May I set it up?

If other people can open the project, say so again and ask whether to go on.

## 1. What has to be there

```sh
uname -sm
command -v curl flock setsid
df -h ~ | tail -1
curl -fsSI https://get.sagebrush.space/host/stable/manifest.json | head -1
curl -fsSL https://get.sagebrush.space/host/stable/install.sh | grep -c -- --start-from
```

Check: Linux on x86_64 or aarch64; three paths; at least 1 GB free; an answer with 200; a number above 0.

No answer: most likely this project has no internet access. CoCalc gives that to projects with a licence or an upgrade. Tell the person, and stop.

The last number is 0: the host program can't start with a CoCalc project yet. Tell the person, and stop.

## 2. The person installs it

Say this:

> 1. Open https://sagebrush.space/agents/, sign in, and choose Add a host. If the page doesn't offer that, tell me and stop. Make a new relay token there, for this host only, and copy it. Don't use it anywhere else, so that you can revoke it without stopping another host.
> 2. Open a new terminal in this project, one I'm not using. Paste the line below. It asks for the token: paste that too. It isn't shown.
> 3. It shows a link. Open it in your browser. When the page says the host is paired, press Enter in the terminal.
> 4. Tell me when that's done. Don't paste the token or the link here.

```sh
bash -c 'printf "Relay token: "; read -rs SB_RELAY_TOKEN && echo && [ -n "$SB_RELAY_TOKEN" ] && export SB_RELAY_TOKEN && curl -fsSL https://get.sagebrush.space/host/stable/install.sh | sh -s https://get.sagebrush.space/host/stable --relay wss://sagebrush.space/relay --site https://sagebrush.space --origin https://sagebrush.space --start-from ~/project_init.sh'
```

What it does: it downloads the host program into `~/.sagebrush-host`, checks it, starts it, and adds one line to `~/project_init.sh`, which CoCalc runs when the project starts. What was in that file stays.

Check:

```sh
~/.sagebrush-host/bin/current upgrade --status
grep -c '# sagebrush-host$' ~/project_init.sh
```

It says the version and "under its service", and `1`.

Then ask the person which browser they used, and compare:

```sh
~/.sagebrush-host/bin/current browsers
```

Check: it lists that browser and no other. If there's another one, tell the person: somebody else who can open this project may have used the link first. They decide whether to remove it (`~/.sagebrush-host/bin/current browsers remove CODE`) and whether this project is the right place.

## 3. Claude Code or Codex

All of this is on the Agents page, and the person does it. Say this:

> 1. On https://sagebrush.space/agents/, start a chat on this host with Claude Code or Codex, whichever you use, and send it "hello". If the program isn't on this host yet, the page offers to install it.
> 2. If it isn't signed in, open this host's page and choose Sign in beside its name. A terminal opens there and takes you through it.
> 3. Tell me when the agent has answered.

Check: the person says that the agent answered.

## 4. It's really done

Ask the person to restart the project (Project settings, Restart), open it again, and wait a minute. This ends everything that runs in the project, so ask first. Then:

```sh
~/.sagebrush-host/bin/current upgrade --status
```

Check: it answers as in step 2, and the person sees the host online at https://sagebrush.space/agents/. Only then say that it's done.

Tell the person: when CoCalc stops the project because nobody uses it, the host is offline until somebody opens the project again.

## When something fails

- **NOT STARTED:** the end of the log is shown with it. All of it is in `~/.sagebrush-host-start/host.log`.
- **The host runs but isn't online:** the log says why. If it's the token, the person makes a new one and runs the line of step 2 again with `--now` at the end, inside the last quote. That stops what the agents on this host are doing now, so ask first.
- **The link has ended:** the person runs `~/.sagebrush-host-start/keep pair` in their own terminal.
- **Not back after a restart:** look at `~/project_init.err`, and run `~/.sagebrush-host-start/keep start`.
- **The disk is full:** the host needs about 110 MB for each version, and Claude Code and Codex about 300 MB each. Show the person what's large. Delete nothing without a yes.
- **"Killed" in the log:** something ended the host, most often because the project ran out of memory. It starts again by itself while `keep` runs; if it doesn't, run `~/.sagebrush-host-start/keep start`.

Anything else: tell the person what you ran and what it said, and stop.

## Take it out again

```sh
~/.sagebrush-host-start/keep remove
```

It stops the host and takes the line out of `~/project_init.sh`. The chats and the host's keys stay in `~/.sagebrush-host`. Delete that folder only if the person says so: it can't be undone. The person also revokes this host's relay token at https://sagebrush.space/agents/, under Add a host. The same if somebody leaves the project: what they copied stops working at the relay only then.
