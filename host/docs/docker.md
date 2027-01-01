# Sagebrush in Docker

One way to run a computer with Sagebrush (the ordinary one: [install.md](install.md)): Sagebrush and its agents are whole inside a
container, and reach of the computer what the person chose. No image is published yet.

> **On this computer's disk, agents can only reach the folders you choose.** They can still change or delete those, use your network,
> the sign-ins you give them and what this computer may open in your account, and send out what they can read. Run what agents wrote
> inside too, not on your computer.
>
> Agents in the container can also act as this computer in Sagebrush, and read what Sagebrush keeps there, its chats included.

The first part is for a container with none of the three words below: with one of them it isn't said. Its last sentence is the one most people would miss: a git hook, a Makefile or a build script that an agent wrote runs with all of the
person's rights once they use it outside, and `git status` can be enough.

## The line

```
docker run -d --name sagebrush --restart unless-stopped --cap-add NET_ADMIN --security-opt no-new-privileges \
  -v sagebrush-home:/home/agent -v sagebrush-own:/var/lib/sagebrush \
  --mount type=bind,src="$HOME/proj",dst="$HOME/proj" -e SB_RELAY_TOKEN IMAGE --name "$(hostname) in Docker" --relay wss://RELAY \
  && docker exec sagebrush sagebrush-host pair
```

A `--mount` for each folder, at the same path inside as outside; `,readonly` after it for one that agents may only read. The host's
options go after the image. The second half waits for Sagebrush and prints the pairing link; if the container doesn't start, it says why.

## What's open is the person's choice

| choice | on the line | agents then reach |
|---|---|---|
| Internet only (at first) | nothing | the internet. Not this computer's services, nor the home network |
| Internet, your network and this computer's services | `-e SB_NETWORK=open` | also a NAS, a printer, a database or a model server at home, and what listens on this computer. `--network host` works with it too |
| Any folder or file | `-e SB_FOLDERS=any` | a whole home folder, folders of keys, settings or programs, or single files, if mounted |
| More rights | `-e SB_RIGHTS=any` | possibly everything on the computer: what `--privileged`, `--cap-add`, `--device`, `--pid host`, `--ipc host`, a mounted socket, or `/tmp` and a runtime folder with the sockets in them give. Docker's own socket gives everything for certain |

Each is supported. Without its word, what it's for is refused at the start, in one sentence that names the word, so nothing opens by a
slip. With any of them, agents are still an ordinary user inside; a mounted socket or a single device is theirs to use by its group.

On a rented machine, the open network also opens the address where the cloud hands out its passes. Agents also get whatever this computer's own services hand out: a notebook server or a desktop that listens there
can open files outside the folders. And **a socket that a program of yours puts into a shared folder can be used by agents.**

**To see or change it later:** `docker exec -u 0 sagebrush /usr/local/bin/sagebrush-host container` says what is open now, and how to change it: put the
container aside, run the line you started it with once more with the change, and remove the old one when the new one runs. On the same
volumes chats, sign-ins, what agents installed and the computer's key stay, and browsers find it as before. It prints no whole line to
paste: from inside, where a folder lies on the computer isn't known for sure.

Docker's own word on the same, in which the container has no part (the folders, the network, the rights, the words given):

```
docker inspect -f '{{range .Mounts}}{{.Source}} -> {{.Destination}} (may write: {{.RW}}){{println}}{{end}}mounts from another container: {{.HostConfig.VolumesFrom}}{{println}}network: {{.HostConfig.NetworkMode}}, open ports: {{.HostConfig.PortBindings}}{{println}}privileged: {{.HostConfig.Privileged}}, added rights: {{.HostConfig.CapAdd}}, security: {{.HostConfig.SecurityOpt}}{{println}}user: {{.Config.User}}, added groups: {{.HostConfig.GroupAdd}}, devices: {{.HostConfig.Devices}}{{println}}processes: {{.HostConfig.PidMode}}, memory: {{.HostConfig.IpcMode}}{{println}}image: {{.Image}}{{println}}{{range .Config.Env}}{{if eq (printf "%.10s" .) "SB_NETWORK" "SB_FOLDERS" "SB_RIGHTS="}}{{.}}{{println}}{{end}}{{end}}' sagebrush
```

For the line above it prints the chosen folder and the two volumes, and then: nothing from another container, network `bridge` (or
`default`), no open ports, not privileged, `NET_ADMIN` alone as an added right, `no-new-privileges`, no user, group or device, nothing for
processes, and `private` for memory; no word at the end. It names single fields on purpose: the whole of `docker inspect` shows tokens.

This shows what is shared and which rights the container has, at this moment: run it again after a change. It doesn't show whether the home
network is closed. To test that, ask from inside for something at home that answers outside, such as the router's page:
`docker exec -u agent sagebrush /usr/bin/curl -m 5 http://192.168.1.1/` (with its address) has to fail.

**Choose folders that lie beside each other, never one in another**: that's refused. And where agents could write in a folder before, choose
that one again, not one from within it.

Not possible yet: Docker or Podman without root, and folders of several owners in one container.

## How it's done

`docker/start.sh` is the first process, as root. It looks at what the container was given, closes the network (nftables, in the
container's own network; if the rules can't be set, it doesn't start), gives the user `agent` the number of the folders' owner, and
becomes that user for good: no capability left, none to be had again. `sagebrush-host` under `docker exec` does the same before it looks
at a volume. Then `docker/entrypoint.sh` keeps the host running, restarts it for an update, and ends it in order at `docker stop`.

- **Closed** are: this computer by each of its private addresses, private, shared (100.64.0.0/10) and link-local networks, a cloud's address for
  passes, other containers, and all of IPv6. Nothing gets in that wasn't begun inside. Port 53 of the name servers Docker gave stays open, so
  names of the home network can be looked up. A server that has its public address on itself may be reached by that one.
- **Volumes:** `/home/agent` is the agents'; Sagebrush's own folder is apart, in `/var/lib/sagebrush/host`. Both are volumes of Docker's: a folder
  of the computer in their place is refused, whatever the words.
- **Nobody is root**, so `sudo` and `apt-get` don't work, and say what does: `pip install`, `npm install -g` and `micromamba` (conda-forge's
  packages) install into the home folder, and stay there. Compilers and the usual libraries are in the image.
- **Updates:** Sagebrush updates itself in its volume. Debian's part of the image is updated by making the container anew from a newer image.
- **On a Mac** agents have Linux, not macOS. Nothing was tried there yet.

Tests: `test/test-docker-entrypoint.mjs`, and `test/docker/run.mjs`, which needs a Linux computer with Docker that's thrown away: the line, a
turn, a hostile agent, each choice, and a change of the network and back.
