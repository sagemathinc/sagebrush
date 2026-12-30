# Make another Linux account on this computer a Sagebrush host

For the agent that does the setup. Tried: not tried yet.

A host is where Claude Code or Codex works for a person. The person talks to it from https://sagebrush.space/agents/. Here it gets a Linux account of its own, without sudo, so its agents work apart from the person's account and can't open what is private there. What every account on this computer may read, they can read too. They also reach the network, and whatever listens on this computer itself (127.0.0.1), such as a database without a password. Several such accounts can be on one computer, each its own host.

## Rules

- Never ask for a token, a password or a pairing link in this chat, and never print one. The person types them in a terminal of their own.
- The commands with `sudo` change the computer. Show them to the person, tell them what the new account can still reach (above), and get a yes before the first one. If you may not use sudo, the person runs them.
- The person enters the new account only in a new terminal window that is for nothing else, with the line of step 3 that begins with `exec`. They close that window afterwards. A program of that account could otherwise type into the person's own terminal.
- Do the steps in order. After each one run its check. If a check fails, see "When something fails"; don't go on.
- The account is called `agents` here. If the person wants another name, use that everywhere.

## 1. What has to be there

```sh
uname -sm
ps -p 1 -o comm=
command -v curl loginctl sudo setsid
id agents
stat -c "%A %U:%G %n" "$HOME"
```

Check: Linux on x86_64 or aarch64; `systemd`; four paths; "no such user".

If `agents` exists already, ask the person for another name. The last line says who may open the person's home folder. Change nothing there now: step 2 checks whether the new account can get in.

## 2. The account

```sh
sudo useradd --create-home --shell /bin/bash agents
sudo chmod 700 /home/agents
sudo loginctl enable-linger agents
```

It has no password, so nobody can log in to it with one. The last line lets it run things while nobody is logged in to it.

Check:

```sh
id agents
sudo -u agents sudo -n true
sudo -u agents sh -c 'if test -x "$1"; then echo "can get in"; else echo "kept out"; fi' sh "$HOME"
```

`id` names only the account's own group. A group such as `sudo`, `wheel`, `docker` or `lxd` would give it the whole computer. The second line is refused. The third says "kept out"; if it says neither, it didn't run, and nothing is known yet.

If it says "can get in", the new account can open every file in the person's home folder that other accounts may read. Tell the person, and ask whether you may take that right away:

```sh
chmod o-rwx "$HOME"
```

This only takes rights away from other accounts, and gives none to anybody. A web server or another program that reads files there from its own account would lose them. Run the third line of the check again. If the person says no, or it still says "can get in", tell them what that means and go on only if they say so.

## 3. The person installs it

Say this:

> 1. Open https://sagebrush.space/agents/, sign in, and choose Add a host. If the page doesn't offer that, tell me and stop. Make a relay token there and copy it.
> 2. Open a new terminal window on this computer, only for this. Run the first line below, then the second. The second asks for the token: paste that too. It isn't shown.
> 3. It shows a link. Open it in your browser, and wait until the page says the host is paired. Then type `clear`, and then `exit`. If the window is still there, close it.
> 4. Tell me when that's done. Don't paste the token or the link here.

```sh
exec sudo -u agents -H env XDG_RUNTIME_DIR=/run/user/$(id -u agents) bash -l
```

```sh
cd && printf "Relay token: " && read -rs SB_RELAY_TOKEN && echo && [ -n "$SB_RELAY_TOKEN" ] && export SB_RELAY_TOKEN && curl -fsSL https://get.sagebrush.space/host/stable/install.sh | sh -s https://get.sagebrush.space/host/stable --relay wss://sagebrush.space/relay --site https://sagebrush.space --origin https://sagebrush.space; unset SB_RELAY_TOKEN
```

Check:

```sh
sudo -u agents -H setsid -w /home/agents/.sagebrush-host/bin/current upgrade --status
```

It says the version and "under its service".

## 4. Claude Code or Codex

All of this is on the Agents page, and the person does it. Say this:

> 1. On https://sagebrush.space/agents/, start a chat on this host with Claude Code or Codex, whichever you use, and send it "hello". If the program isn't on this host yet, the page offers to install it.
> 2. If it isn't signed in, open this host's page and choose Sign in beside its name. A terminal opens there and takes you through it.
> 3. Tell me when the agent has answered.

Check: the person says that the agent answered.

## 5. It's really done

```sh
sudo systemctl restart user@$(id -u agents).service
sleep 20
sudo -u agents -H setsid -w /home/agents/.sagebrush-host/bin/current upgrade --status
```

Check: it answers as in step 3, and the person sees the host online at https://sagebrush.space/agents/. This is what happens when the computer starts. Only then say that it's done.

Tell the person: files for the agents go into `/home/agents`. The agents still share this computer's processor, memory, disk and network with everything else on it.

## When something fails

- **"Failed to connect to bus":** run `sudo systemctl start user@$(id -u agents).service`, then step 3 again.
- **NOT STARTED:** the end of the log is shown with it.
- **The host runs but isn't online:** if it's the token, the person makes a new one and does step 3 again.
- **The link has ended:** the person runs `~/.sagebrush-host/bin/current pair` in the window of step 3 if it's still open. If not, they open a new terminal window only for this and run the first line of step 3 (`exec sudo -u agents ...`) before it. When the page says the host is paired, they type `exit` and close the window.

Anything else: tell the person what you ran and what it said, and stop.

## Take it out again

The person opens a new terminal window only for this, and runs:

```sh
exec sudo -u agents -H env XDG_RUNTIME_DIR=/run/user/$(id -u agents) bash -l
```

Then, in the same window:

```sh
~/.sagebrush-host/bin/current uninstall
exit
```

That stops the host and leaves its files. `exit` ends that window; if it's still there, the person closes it. The person also revokes this host's relay token at https://sagebrush.space/agents/, under Add a host.

Deleting the account deletes its home folder with all its files, chats and keys, and its mail. It can't be undone. Files it made elsewhere stay, in `/tmp` or `/var/tmp` for example. The account's number becomes free, so an account made later can get it and then owns them. Do it only after the person has said yes to exactly that. From the person's own account, in another window:

```sh
whoami
getent passwd agents
sudo loginctl disable-linger agents
sudo systemctl stop user@$(id -u agents).service
ps -u agents -o pid,tty,args
sudo crontab -u agents -l
if command -v atq; then sudo atq; fi
sudo find /tmp /var/tmp -xdev -user agents
```

Check: `whoami` isn't `agents`; the account's home folder is `/home/agents`; `ps` lists nothing below its heading; there is no crontab, and `atq` lists no job of `agents`; `find` lists no file. If `ps` lists a shell, somebody is still in it: they leave it with `exit`. If anything else is listed, tell the person what it is, and ask what to do with it. Don't go on while `ps` lists anything or a timed job is left, and never force it. Then:

```sh
sudo userdel --remove agents
id agents
```

Check: "no such user".
