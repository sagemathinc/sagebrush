# Sagebrush, self-hosted: try it on your own computer with Docker

> **The image:** `sagemathinc/sagebrush-cloud` on Docker Hub. Its tags:
> - **A release, such as `n34`:** this page uses `n34`, so every command runs the same release. Newer releases are
>   listed at <https://hub.docker.com/r/sagemathinc/sagebrush-cloud/tags>.
> - **`latest`, or no tag at all:** the most recently published tested main build.
>
> The image's smoke test (`docker/ci-smoke.sh`) runs this page's commands in CI, on Linux, under a test name for the
> image. It doesn't run Safari, Docker Desktop, or an upgrade to a different release.

This runs a complete Sagebrush site on your own computer, in one container, so you can see what you'd be getting: the
notebooks, sync between devices, accounts and the admin pages.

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
  sagemathinc/sagebrush-cloud:n34
```

The first start sets up a new site in the volume `sagebrush`, with one admin account, `admin@example.com`. Everything
the site stores is in that volume.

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

To add people, open <http://site.localhost:8787/site-admin/accounts>. Each new account gets a one-time password,
shown to you once.

## Let people sign up

**This needs an image newer than `n368`.** Releases up to `n368` don't have the `signup` command, and that includes
`n34`, the one this page uses. To check an image, run this with its tag: the usage line it prints lists `signup` if the
image has it.

```sh
docker run --rm sagemathinc/sagebrush-cloud:latest help
```

To move your site to a newer image, see "Upgrading" below.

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
  sagemathinc/sagebrush-cloud:n34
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

## Stop, start, logs

```sh
docker stop sagebrush
docker start sagebrush
docker logs sagebrush
```

**Always stop it with `docker stop`.** That commits what is pending and closes every database cleanly.

Images that include the server's disk-state record add one more rule. **n34 does not include it**, so for n34 this rule
doesn't apply. To check an image, run `docker exec sagebrush ls /var/lib/sagebrush/site/state/disk-state.json`: the file
is there only on images that have the record.

On those images, a server killed outright while its disk-state record is armed won't start again until the machine
restarts: what reached the disk can't be known before then. The record is armed during a database transaction, and until
roughly 2 seconds of database inactivity after any statement (reads too) or bucket write. That covers `docker rm -f`,
`docker kill`, running out of memory, and a crash.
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
  sagemathinc/sagebrush-cloud:n34 backup --data /var/lib/sagebrush/site --to /backups
docker start sagebrush
```

To keep a copy of the backups on this computer, outside Docker:

```sh
docker create --name sagebrush-copy -v sagebrush-backups:/backups sagemathinc/sagebrush-cloud:n34
docker cp sagebrush-copy:/backups ./sagebrush-backups
docker rm -v sagebrush-copy
```

### Restoring

Restore the newest backup into a new directory in the volume, then swap it in. The key is read from standard input:

```sh
docker stop sagebrush
docker run --rm -i -v sagebrush:/var/lib/sagebrush -v sagebrush-backups:/backups \
  sagemathinc/sagebrush-cloud:n34 restore --from /backups --latest \
  --into /var/lib/sagebrush/restored --key - < site.backup-key
docker run --rm -v sagebrush:/var/lib/sagebrush --entrypoint sh sagemathinc/sagebrush-cloud:n34 \
  -c 'cd /var/lib/sagebrush && mv site site.old && mv restored site'
docker start sagebrush
```

A restore signs everyone out: each person signs in again with their password. Once you're sure the restored site is
right, delete the old one:

```sh
docker run --rm -v sagebrush:/var/lib/sagebrush --entrypoint rm sagemathinc/sagebrush-cloud:n34 -rf /var/lib/sagebrush/site.old
```

## Upgrading

With a newer release, for example `n35`:

```sh
docker pull sagemathinc/sagebrush-cloud:n35
docker stop sagebrush
docker rm sagebrush
```

Then run step 1's command again with `n35`. The site and its accounts stay in the volume. Open browser tabs need a
reload.

## Removing it

```sh
docker stop sagebrush
docker rm sagebrush
```

That keeps the volumes. **Deleting them deletes the site and the backups Docker holds.** After that, the site can be
recovered only from backups and a backup key you copied out of Docker beforehand:

```sh
docker volume rm sagebrush sagebrush-backups
docker rmi sagemathinc/sagebrush-cloud:n34
```
