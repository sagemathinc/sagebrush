# Sagebrush in Docker

One way to run a computer with Sagebrush (the ordinary one: [install.md](install.md)): Sagebrush and its agents are whole inside a
container, and reach of the computer what the person chose. No image is published yet.

> **On this computer's disk, agents can only reach the folders you choose.** They can still change or delete those, use your network,
> the sign-ins you give them and what this computer may open in your account, and send out what they can read. Run what agents wrote
> inside too, not on your computer.
>
> Agents in the container can also act as this computer in Sagebrush, and read what Sagebrush keeps there, its chats included.

The first sentence is for a container with none of the four words below: with one of them it isn't said. The rest holds for every one. The last
sentence of the first part is the one most people would miss: a git hook, a Makefile or a build script that an agent wrote runs with all of the
person's rights once they use it outside, and `git status` can be enough.

## The line

```
docker run -d --name sagebrush --restart unless-stopped --cap-add NET_ADMIN --security-opt no-new-privileges \
  -v sagebrush-home:/home/agent -v sagebrush-own:/var/lib/sagebrush \
  --mount type=bind,src="$HOME/proj",dst=/shared/proj -e SB_ADDRESSES="$(hostname -I 2>/dev/null)" -e SB_RELAY_TOKEN \
  IMAGE --name "$(hostname) in Docker" --relay wss://RELAY --direct off \
  && docker exec sagebrush sagebrush-host pair
```

A `--mount` for each folder: after `src=` where it is on this computer, after `dst=` a whole path for it inside, like `/shared/proj`. Two
folders can't have the same one. `,readonly` after it is for one that agents may only read. The host's
options go after the image. `SB_ADDRESSES` names this computer's own addresses, so that they're closed too: a container can't learn them by
itself. With no `--mount` at all agents reach no folder of this computer, and work in the volume. For a Sagebrush site of your own add
`--site https://SITE` after the image: the pairing link opens there. `--direct off`: every browser reaches the container through the relay,
also one on this same computer or network, and none without it. What they say is encrypted between the browser and Sagebrush, and the relay
can't read it. Direct connections weren't tried with a container yet.
The second half waits for Sagebrush and prints the pairing link; if the container doesn't start, it says why.

## What's open is the person's choice

| choice | on the line | agents then reach |
|---|---|---|
| Internet only (at first) | nothing | the internet. Not this computer's services, nor the home network. Without `SB_ADDRESSES`: also its services by a public address of its own |
| Internet, your network and this computer's services | `-e SB_NETWORK=open` | also a NAS, a printer, a database or a model server at home, and what listens on this computer. `--network host` works with it too |
| Any folder or file | `-e SB_FOLDERS=any` | a whole home folder, folders of keys, settings or programs, or single files, if mounted |
| More rights | `-e SB_RIGHTS=any` | possibly everything on the computer: what `--privileged`, `--cap-add`, `--device`, `--pid host`, `--ipc host`, a mounted socket, or `/tmp` and a runtime folder with the sockets in them give. Docker's own socket gives everything for certain |
| sudo inside | `-e SB_SUDO=on`, and some more changes to the line: `--cap-drop MKNOD --cap-drop SETFCAP --cap-drop FSETID` in place of `--security-opt no-new-privileges`, and the list of system calls below | root in the container, so `apt-get` works. See below |

Each is supported. Without its word, what it's for is refused at the start, in one sentence that names the word, so nothing opens by a
slip. With any of the first three, agents are still an ordinary user inside; a mounted socket or a single device is theirs to use by its group.

A whole home folder on a disk of its own, with no `.ssh` and no shell history in it, isn't recognised as one: what you name after `src=` is
what agents get.

**If this computer has a public address of its own, as rented servers often do, and the line doesn't name it, agents can reach its services by
that address, also those that only your provider's firewall hides from the internet.** `hostname -I` names it on most Linuxes. Where it
doesn't, write the address yourself (`-e SB_ADDRESSES="203.0.113.7"`, several with spaces between). One that the computer gets later is
closed from the next time the line is run. What the container took of it, `sagebrush-host container` says.

**A relay or a Sagebrush site of your own on this same computer is closed to the container too.** To open it, leave its public address out
of `SB_ADDRESSES`: agents then reach everything that listens on that address, and the rest stays closed. If it has only a private address,
it takes `-e SB_NETWORK=open`, which opens your network and all of this computer's services.

On a rented machine, the open network also opens the address where the cloud hands out its passes. Agents also get whatever this computer's own services hand out: a notebook server or a desktop that listens there
can open files outside the folders. And **a socket that a program of yours puts into a shared folder can be used by agents.**

### With sudo

`SB_SUDO=on` lets agents use `sudo` without a password. It's off at first, because with it none of the sentences about walls holds: not
"only the folders you choose", and not "internet only". Before you turn it on:

- **A few packages don't finish installing**, `mariadb-server` and `redis` among them.
- **Root in there reads and changes every file in the folders you share, as this computer's root**, also those that belong to other users.
- **With ordinary Docker, a fault in Docker or in the system's kernel gives away the whole computer**, not only the shared folders.

```
docker run --rm IMAGE sudo-calls | docker run -d --name sagebrush --restart unless-stopped --cap-add NET_ADMIN \
  --cap-drop MKNOD --cap-drop SETFCAP --cap-drop FSETID --security-opt seccomp=/dev/stdin -e SB_SUDO=on \
  -v sagebrush-home:/home/agent -v sagebrush-own:/var/lib/sagebrush \
  --mount type=bind,src="$HOME/proj",dst=/shared/proj -e SB_ADDRESSES="$(hostname -I 2>/dev/null)" -e SB_RELAY_TOKEN \
  IMAGE --name "$(hostname) in Docker" --relay wss://RELAY --direct off \
  && docker exec sagebrush sagebrush-host pair
```

- What goes through the pipe is Docker's own list of system calls, less those that make a program run with its owner's rights (setuid, setgid): without it, one that root inside left in a shared
  folder could give whoever runs it on this computer all rights on it. Docker sets the list for the whole container, for `docker exec` too.
  To see that the container has this list and no other, ask Docker for the sum of the one it keeps (on a Mac: `shasum -a 256` at the end):
  `docker inspect -f '{{range .HostConfig.SecurityOpt}}{{println .}}{{end}}' sagebrush | sed -n 's/^seccomp=//p' | sha256sum`
  It has to be `1976941eb013785d1103368d1f33fd3dceb9481cd63ccc46184ee2b03ead6954`.
  To look for such programs all the same, on the computer itself: `find FOLDER -xdev -type f \( -perm -4000 -o -perm -2000 \) -ls`
- A folder that has such a program in it already is refused, and so is such a program shared by itself, unless it's shared to be read only:
  root inside could change what the program does. So is a folder that can't be looked through whole. Don't put one there later either.
- So a package that insists on such a program or folder doesn't finish. Of 19 usual ones 17 install, `build-essential`, `nodejs`, `postgresql`,
  `chromium`, `r-base` and `octave` among them; `mariadb-server` and `redis` stay half done. The next package installs all the same; apt speaks
  of the half done one each time until it's taken out (`sudo apt-get purge` and its name). 32-bit programs don't run.
- `apt-get` leaves out what a package only recommends. To have it too: `sudo apt-get install --install-recommends NAME`.
- `sudo` itself gets no upgrades inside: a newer image brings them.
- Files that root inside makes in a shared folder are root's on the computer too.
- To run something in the container later: `docker exec -u agent sagebrush ...`. Without `-u agent` it starts as root, and agents may have
  changed what it starts.
- Root inside can change the container itself, also what runs at its next start and behind `docker exec`. So what `sagebrush-host container`
  says isn't relied on, and it says so.
- **To turn it off, make a new container** with the line at the top, on the same volumes. What lies in the volumes runs there without root's
  rights. What `apt-get` installed is gone then, as with every new container.

**To see or change it later:** `docker exec -u 0 sagebrush /usr/local/bin/sagebrush-host container` says what is open now, and how to change it: put the
container aside, run the line you started it with once more with the change, and remove the old one when the new one runs. On the same
volumes chats, sign-ins, what agents installed and the computer's key stay, and browsers find it as before. It prints no whole line to
paste: from inside, where a folder lies on the computer isn't known for sure.

**To update:** Sagebrush updates itself inside. For a newer image, which brings Debian's part, do the same with the new image on the line:

```
docker rename sagebrush sagebrush-before && docker stop sagebrush-before
```

then the line, and `docker rm sagebrush-before` when the new one runs. **To go back** as long as the one before is there:

```
docker container inspect sagebrush-before >/dev/null && { docker stop sagebrush; docker rm sagebrush; docker rename sagebrush-before sagebrush && docker start sagebrush; }
```

It looks first whether the one before is there, and does nothing if it isn't. If the new line failed before there was a container, Docker
says "No such container" twice, and the rest still works.

What lies in the volumes stays as it is then, Sagebrush's own newer version too. The two never run at once, as they share the volumes.

Docker's own word on the same, in which the container has no part (the folders, the network, the rights, the words given):

```
docker inspect -f '{{range .Mounts}}{{.Source}} -> {{.Destination}} (may write: {{.RW}}){{println}}{{end}}mounts from another container: {{.HostConfig.VolumesFrom}}{{println}}network: {{.HostConfig.NetworkMode}}, open ports: {{.HostConfig.PortBindings}}{{println}}privileged: {{.HostConfig.Privileged}}, added rights: {{.HostConfig.CapAdd}}, security: {{range .HostConfig.SecurityOpt}}{{printf "%.40s" .}} {{end}}{{println}}user: {{.Config.User}}, added groups: {{.HostConfig.GroupAdd}}, devices: {{.HostConfig.Devices}}{{println}}processes: {{.HostConfig.PidMode}}, memory: {{.HostConfig.IpcMode}}{{println}}image: {{.Image}}{{println}}{{range .Config.Env}}{{if eq (printf "%.10s" .) "SB_NETWORK" "SB_FOLDERS" "SB_RIGHTS=" "SB_SUDO=on" "SB_ADDRESS"}}{{.}}{{println}}{{end}}{{end}}' sagebrush
```

For the line above it prints the chosen folder and the two volumes, and then: nothing from another container, network `bridge` (or
`default`), no open ports, not privileged, `NET_ADMIN` alone as an added right, `no-new-privileges`, no user, group or device, nothing for
processes, and `private` for memory; at the end the addresses the line named, and none of the four words. It names single fields on purpose: the whole of `docker inspect` shows tokens.

This shows what is shared and which rights the container has, at this moment: run it again after a change. It doesn't show whether the home
network is closed. To test that, ask from inside for something at home that answers outside, such as the router's page:
`docker exec -u agent sagebrush /usr/bin/curl -m 5 http://192.168.1.1/` (with its address) has to fail.

**Choose folders that lie beside each other, never one in another**: that's refused. And where agents could write in a folder before, choose
that one again, not one from within it.

**What stands after `dst=` never lies in `/home/agent` or `/var/lib/sagebrush`, also when an agent asks for it.** Docker mounts a folder before
anything of this image runs, so the image can't keep you from it in every case. If your own home folder is `/home/agent`, take
`dst=/shared/proj`, for example. An agent that wants a folder at another place can make a link to it.

Not possible yet: Docker or Podman without root, and folders of several owners in one container.

## How it's done

`docker/start.sh` is the first process, as root. It looks at what the container was given, closes the network (nftables, in the
container's own network; if the rules can't be set, it doesn't start), gives the user `agent` the number of the folders' owner, and
becomes that user for good: no capability left, none to be had again. `sagebrush-host` under `docker exec` does the same before it looks
at a volume. Then `docker/entrypoint.sh` keeps the host running, restarts it for an update, and ends it in order at `docker stop`.

- **Closed** are: this computer by each of its private addresses, private, shared (100.64.0.0/10) and link-local networks, a cloud's address for
  passes, other containers, and all of IPv6. Nothing gets in that wasn't begun inside. Port 53 of the name servers Docker gave stays open, so
  names of the home network can be looked up, also where the name server has one of the closed addresses. The addresses in `SB_ADDRESSES` are
  closed as the private ones are; only whole IPv4 addresses are taken from it.
- **Volumes:** `/home/agent` is the agents'; Sagebrush's own folder is apart, in `/var/lib/sagebrush/host`. Both are volumes of Docker's: a folder
  of the computer in their place is refused, whatever the words.
- **Nobody is root** without `SB_SUDO=on`, so `sudo` and `apt-get` don't work, and say what does: `pip install`, `npm install -g` and `micromamba` (conda-forge's
  packages) install into the home folder, and stay there. Compilers and the usual libraries are in the image.
- **The image** that the setup page names is in `docker/image.json`: version and sum, or nothing as long as none is published.
- **On a Mac** agents have Linux, not macOS. Nothing was tried there yet.

Tests: `test/test-docker-entrypoint.mjs`, and `test/docker/run.mjs`, which needs a Linux computer with Docker that's thrown away: the line, a
turn, what an agent reaches, each choice, and a change of the network and back.
