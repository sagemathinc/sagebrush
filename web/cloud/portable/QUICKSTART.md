# Sagebrush, self-hosted: try it on your own computer with Docker

> **The image:** `sagemathinc/sagebrush-cloud` on Docker Hub. Its tags:
> - **A release, such as `n1758`:** this page uses `n1758`, so every command runs the same release. Newer releases are
>   listed at <https://hub.docker.com/r/sagemathinc/sagebrush-cloud/tags>. Don't use one before `n1758`: those could sync
>   people's files to the site's server, in a form whoever runs the server can read.
> - **`latest`, or no tag at all:** the most recently published tested main build.
>
> The image's smoke test (`docker/ci-smoke.sh`) runs this page's commands in CI, on Linux, under a test name for the
> image. It doesn't run Safari, Docker Desktop, or an upgrade to a different release.

This runs a complete Sagebrush site on your own computer, in one container, so you can see what you'd be getting: the
notebooks, sharing by link, accounts and the admin pages. Notebooks and files stay in the browser they were made in: a
self-hosted site doesn't sync them between devices.

**This is for evaluation, not a hardened setup.**
- It is plain HTTP, reachable only from this computer.
- Users' files are served from `files.localhost`, beside the site's `site.localhost`. Both names are this computer. A
  production site keeps users' files on a separate domain over HTTPS, which isolates them from the site much more
  strongly.

For a production deployment, see RUNBOOK.md.

## What you need

- **Docker:** Docker Desktop on macOS or Windows, or Docker Engine on Linux.
- **The image is linux/amd64.** On Apple silicon, Docker Desktop runs it under emulation. We haven't tested that.
- The commands below are for a macOS or Linux terminal. On Windows, use WSL or Git Bash.

## 1. Start it

```sh
docker run -d --name sagebrush --restart unless-stopped \
  -v sagebrush:/var/lib/sagebrush \
  -p 127.0.0.1:8787:8787 -p 127.0.0.1:8788:8788 \
  sagemathinc/sagebrush-cloud:n1758
```

The first start sets up a new site in the volume `sagebrush`, with one admin account, `admin@example.com`. Everything
the site stores is in that volume.

Keep the `-v` line, or put a folder of the computer in its place (`-v /srv/sagebrush:/var/lib/sagebrush`; its owner must
be user 10001). Without it Docker makes a new unnamed volume for each `docker run`, and the next container sets up
a new, empty site. Never keep the data in the container's own layer: it goes when the container is removed. There is a
second reason (see "Stop, start, logs"): a server killed outright in the middle of its work can't check that layer
against the disk, and starts again only after a reboot.

## 2. Sign in

1. Get the admin's one-time password:

   ```sh
   docker exec sagebrush cat /var/lib/sagebrush/first-admin.txt
   ```

2. Open <http://site.localhost:8787/auth/login> and sign in as `admin@example.com` with that password.
3. Choose your own password: at least 15 characters.
4. Delete the file:

   ```sh
   docker exec sagebrush rm /var/lib/sagebrush/first-admin.txt
   ```

Chrome, Edge and Firefox open `site.localhost` and `files.localhost` on this computer by themselves. **Safari** needs
these two lines in `/etc/hosts` first (edit it with `sudo`):

```
127.0.0.1 site.localhost
127.0.0.1 files.localhost
```

To add people, open <http://site.localhost:8787/site-admin/accounts>. Each change there asks for your own password. Each new account gets a one-time password,
shown to you once.

## Let people sign up

By default nobody can sign up on their own. To let them, turn sign-up on and restart:

```sh
docker exec sagebrush /opt/sagebrush/current/bin/sagebrush-server signup --data /var/lib/sagebrush/site on
docker restart sagebrush
```

The sign-in page then has a "Create an account" button. Whoever can reach the site can make a user account, never an admin's.
Sagebrush sends no mail, so it doesn't check that an address belongs to the person who typed it: turn this on only
where everyone who can reach the site is welcome. `signup ... off` turns it off again; the accounts made stay.

## Your own email, or other ports

These settings are read only by the first start, on an empty volume:

```sh
docker run -d --name sagebrush --restart unless-stopped \
  -v sagebrush:/var/lib/sagebrush \
  -p 127.0.0.1:9000:8787 -p 127.0.0.1:9001:8788 \
  -e SB_ADMIN_EMAIL=you@example.org \
  -e SB_PUBLIC_URL=http://site.localhost:9000 -e SB_FILES_URL=http://files.localhost:9001 \
  sagemathinc/sagebrush-cloud:n1758
```

The site answers only at the URL it was set up with. If you change the ports, change the URLs to match.

## Accounts from the command line

```sh
S="docker exec sagebrush /opt/sagebrush/current/bin/sagebrush-server admin --data /var/lib/sagebrush/site"
$S list
$S create someone@example.org          # add --admin for an admin
$S reset someone@example.org           # a new one-time password
```

RUNBOOK.md, section 8, lists the rest.

## Agent hosts, through the site's own relay

An agent host (`sagebrush-host`) is a program on a computer of yours that the site's Agents page works with. The page
and the host meet at a **relay**. The site can be that relay itself. This is off unless you turn it on.

1. Turn it on. For a new site, add `-e SB_RELAY=1` to step 1's command. **That lets every account on the site use the
   relay.** To allow only some, leave it out and use the command below with `--accounts you@example.com` after `on`. For
   a site you already have:

   ```sh
   docker exec sagebrush /opt/sagebrush/current/bin/sagebrush-server relay --data /var/lib/sagebrush/site on
   docker stop sagebrush && docker start sagebrush
   ```

2. Make a relay token for your account. It is shown once, and lets a host register as yours:

   ```sh
   docker exec sagebrush /opt/sagebrush/current/bin/sagebrush-server admin --data /var/lib/sagebrush/site \
     relay-token admin@example.com --label "my computer"
   ```

3. Start the host **on this same computer**, outside Docker. The leading `read` keeps the token out of your shell's
   history: paste it and press Enter.

   ```sh
   read -rs SB_RELAY_TOKEN && export SB_RELAY_TOKEN
   sagebrush-host --relay ws://site.localhost:8787/relay --site http://site.localhost:8787
   ```

4. Sign in to the site in your browser **first**. Then open the pairing link the host printed, in that browser, and
   press **Pair**. The link works once, for 5 minutes. Only use one from your own host's terminal.

What works over plain HTTP, and what doesn't:
- **Only this computer.** The page uses the site's relay over HTTP only at `site.localhost`, `localhost`, `127.0.0.1` or
  `[::1]`. The host sends its token over HTTP only to its own computer.
- **A host on another computer, or in a container, needs the site on HTTPS.** Inside a container, `site.localhost` is
  that container.
- **Safari itself isn't tested.** The page's security policy allows this connection as `'self'`, which not every browser
  has always applied to `ws:`. A current WebKit, Safari's engine, allowed it on Linux. If pairing fails in Safari, use
  Chrome, Edge or Firefox, or put the site on HTTPS.

**Behind a proxy, everyone may count as one address.** The relay lets one address open 120 connections a minute. This
image doesn't name a proxy it trusts (`trusted_proxy` in `config.json`), so with a proxy in front of it all your visitors
share that one limit, and one busy person can keep the others out for a minute. RUNBOOK.md, section 14, "Behind a proxy",
says how to set it.

Turn it off with `relay --data /var/lib/sagebrush/site off`: that takes effect at once and ends every open connection.
RUNBOOK.md, section 14, has the rest: who may use the relay, what it can see, and HTTPS.

## Stop, start, logs

```sh
docker stop sagebrush
docker start sagebrush
docker logs sagebrush
```

**Always stop it with `docker stop`.** That commits what is pending and closes every database cleanly.

A server killed outright (`docker rm -f`, `docker kill`, running out of memory, a crash) checks its data when it next
starts, and then serves. It first compares its files with the disk itself. Data on a file system where that can't be done
needs the machine restarted instead, if the server was killed during a database transaction, or within roughly 2 seconds
of any statement (reads too) or bucket write. The server says so in its log.
- **Docker Desktop:** restarting Docker Desktop counts as a restart.
- **Linux:** the host has to reboot.

After the restart, the server checks every database before it serves (RUNBOOK.md, "After a disk error").

## Backups

### The backup key

The first start also wrote the site's **backup key**. Without it no backup can be restored, and anyone with it and a
backup can read everything in the backup. Copy it off this computer now:

```sh
docker cp sagebrush:/var/lib/sagebrush/site.backup-key .
```

RUNBOOK.md, section 12, explains the key.

### Taking a backup

A backup is taken with the site stopped. It goes into a second volume, `sagebrush-backups`:

```sh
docker stop sagebrush
docker run --rm -v sagebrush:/var/lib/sagebrush -v sagebrush-backups:/backups \
  sagemathinc/sagebrush-cloud:n1758 backup --data /var/lib/sagebrush/site --to /backups
docker start sagebrush
```

To keep a copy of the backups on this computer, outside Docker:

```sh
docker create --name sagebrush-copy -v sagebrush-backups:/backups sagemathinc/sagebrush-cloud:n1758
docker cp sagebrush-copy:/backups ./sagebrush-backups
docker rm -v sagebrush-copy
```

### Restoring

Restore the newest backup into a new directory in the volume, then swap it in. The key is read from standard input:

```sh
docker stop sagebrush
docker run --rm -i -v sagebrush:/var/lib/sagebrush -v sagebrush-backups:/backups \
  sagemathinc/sagebrush-cloud:n1758 restore --from /backups --latest \
  --into /var/lib/sagebrush/restored --key - < site.backup-key
docker run --rm -v sagebrush:/var/lib/sagebrush --entrypoint sh sagemathinc/sagebrush-cloud:n1758 \
  -c 'cd /var/lib/sagebrush && mv site site.old && mv restored site'
docker start sagebrush
```

A restore signs everyone out: each person signs in again with their password. Once you're sure the restored site is
right, delete the old one:

```sh
docker run --rm -v sagebrush:/var/lib/sagebrush --entrypoint rm sagemathinc/sagebrush-cloud:n1758 -rf /var/lib/sagebrush/site.old
```

## Upgrading

Take a newer release's number from the list of tags, and put it in place of `nNEW`:

```sh
docker pull sagemathinc/sagebrush-cloud:nNEW
docker stop sagebrush
docker rm sagebrush
```

Then run step 1's command again with that number. The site and its accounts stay in the volume. Open browser tabs need a
reload.

**From a release before `n1758`:** files that people synced on it stay on the site's server, and in backups made of it.
Nothing syncs any more, and each person's browser keeps the files it already has. RUNBOOK.md has the rest, under
"Files that an earlier release synced".

**From a release as old as `n34`:** the new container may keep restarting, and `docker logs sagebrush` says that the
site "has no readable state/disk-state.json". The old release didn't keep that record of what is on the disk. Restart
the computer once (with Docker Desktop, restarting Docker Desktop is enough). The site then checks its databases and
starts.

## Removing it

```sh
docker stop sagebrush
docker rm sagebrush
```

That keeps the volumes. **Deleting them deletes the site and the backups Docker holds.** After that, the site can be
recovered only from backups and a backup key you copied out of Docker beforehand:

```sh
docker volume rm sagebrush sagebrush-backups
docker rmi sagemathinc/sagebrush-cloud:n1758
```
