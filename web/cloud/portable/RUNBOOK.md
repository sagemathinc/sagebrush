# Sagebrush, self-hosted: the runbook for a maintained deployment

> **Status: draft.** The fresh-VM end-to-end script (`vm/e2e.sh`) runs these steps on a fresh Ubuntu 24.04 VM, adapted:
> scripted, with a local CA trusted by the test's browser in place of public DNS and TLS. It passed 18 of 18 phases with
> the scripts in cloud main ce3fa8eb. Downloads
> aren't published yet: `EXAMPLE` and `nN` below are placeholders for the release's real URL and number.
>
> **Not tested yet:** a site with public DNS names and certificates from Let's Encrypt, and backups to a real S3 provider.
> The short way, an upgrade, a restore on a new machine, a power cut and a full disk were rehearsed on empty Ubuntu 24.04
> machines with a certificate of our own (`--cert`).
>
> **This site doesn't sync notebooks or files between devices.** They stay in the browser they were made in, and the
> site's backups don't hold them. Tell your people this before they start: download a notebook or file to keep a copy,
> and to move it to another device (upload it there).
>
> To try Sagebrush on your own computer first, use the Docker image and its QUICKSTART.md. That setup is for
> evaluation; this runbook is for a production deployment.

This sets up one Sagebrush site on one Linux x64 machine (Ubuntu 24.04 is what we test on):
- the site at `https://math.example.edu`;
- its files at `https://math-files.example.net`.

Use your own two hostnames wherever these appear.

Everything runs as one program, `sagebrush-server`, with its data in one directory. Caddy in front of it provides HTTPS.

## Before you start

- **A Linux x64 machine you control.** Every command below runs as root or with `sudo`.
- **Two hostnames that point at it.**
  - One is the site.
  - The other is where users' files are served from. Users' files are kept on a hostname of their own: a separate origin, so the browser doesn't let a user's file act as the site, and the site's sign-in cookies are never sent to it.
  - Best: put the files hostname on a separate domain from the site, e.g. `math-files.example.net` beside `math.example.edu`. A subdomain such as `files.math.example.edu` also works. The site still refuses any change that doesn't come from its own pages, but a separate domain is the stronger separation.
  - The two must be different hostnames. Different ports of one hostname are not enough, because browsers share cookies across ports.
- **Ports 80 and 443 open,** for Caddy and its certificates.

## The short way: one command

On Ubuntu 24.04 or Debian 12, `install-site.sh` does sections 1 to 6, and section 11 when you run it again with a newer download. It is in the download itself. Replace `EXAMPLE` and `nN` as in section 1:

```sh
d=$(mktemp -d) && cd "$d" &&
curl -fLO https://EXAMPLE/sagebrush-server-nN-linux-x64.tar.zst &&
curl -fLO https://EXAMPLE/sagebrush-server-nN-linux-x64.tar.zst.sha256 &&
sha256sum -c sagebrush-server-nN-linux-x64.tar.zst.sha256 &&
sudo apt-get install -y zstd &&
tar --zstd -xf sagebrush-server-nN-linux-x64.tar.zst --strip-components=1 sagebrush-server-nN-linux-x64/install-site.sh &&
sudo bash install-site.sh --download sagebrush-server-nN-linux-x64.tar.zst \
  --site math.example.edu --files math-files.example.net --admin-email you@example.edu
```

Copy it whole. It works in a new folder only you can write to, and the `&&` at the end of each line stops it at the first step that fails. You can delete the folder afterwards.

It prints the admin's one-time password (once), and what to do next: sign in, and copy the backup key off the machine.

- **It checks first.** A hostname that isn't in DNS, a port that's taken, a download that isn't what its `.sha256` says, a certificate for another name, a Caddyfile it would break: it stops before it changes the site. It may have installed missing packages by then (zstd, curl, openssl, python3, caddy), and says which.
- **If a first install stops half way,** put right what it names, then run the same command again. It goes on where it stopped.
- **Accounts:** only an admin makes them, unless you add `--signup`: then whoever can reach the site can make one (section 7).
- **The relay (section 14)** is on for the admin's account only. `--relay-for a@example.edu,b@example.edu` names others, `--relay-for everyone` opens it to every account, and `--no-relay` turns it off.
- **Your own certificate:** `--cert FILE --key FILE`, valid for both names. The file needs the whole chain, the site's certificate first. For a trial without public names, `--local-ca` has Caddy make one that no browser trusts by itself. Otherwise Caddy gets one from Let's Encrypt, which needs both names in public DNS and ports 80 and 443 open to the internet.
- **Agent hosts installed from your site:** `--agent-host DIR`, a folder with an agent host release (there is no public download for these yet). Your site then serves it at `/agent-host/`, and the script prints the commands for connecting a host.
- **If Caddy already runs here,** the script adds one `import` line to its Caddyfile and leaves the rest as it is. If you set the site up by hand and both its names are in the Caddyfile (section 6), the script leaves Caddy alone.
- **To upgrade:**
  - Take a backup first (section 12). A new release may change the databases when it starts. Only a backup takes that back.
  - The script first tries the new release on a copy of the site, which nobody can reach. Only if that works does the site change over to it. The copy needs free disk space for the databases twice over; the files people stored aren't copied.
  - The site is off twice: while its databases are copied, and while the new release starts. People stay signed in; tabs already open go on working until they are reloaded.
  - Run the same commands with the newer release's number, leaving out `--site`, `--files` and `--admin-email`.
  - A new release that gives no answer for 3 minutes has failed. While it is at work on the databases, or once it has changed them so that the release before can't go on, it gets up to half an hour.
  - If the new release doesn't work on the copy, or the machine stops meanwhile, the site goes on with the release before.
  - The script never puts older data in place of the site's: what people save during an upgrade stays. If the new release works on the copy and then doesn't start on the site, the release before goes on if it can use the databases as they are now. If it can't, the script says so, and you need the backup.
  - It keeps the release before it for tabs still open (`--previous`). Older ones stay in `/opt/sagebrush/releases` until you delete them.

The sections below are the same steps by hand, and explain each one.

## 1. Download and check

Replace `EXAMPLE` with the release's download location and `nN` with its release number.

```sh
d=$(mktemp -d) && cd "$d" &&
curl -fLO https://EXAMPLE/sagebrush-server-nN-linux-x64.tar.zst &&
curl -fLO https://EXAMPLE/sagebrush-server-nN-linux-x64.tar.zst.sha256 &&
sha256sum -c sagebrush-server-nN-linux-x64.tar.zst.sha256
```

It downloads into a new folder only you can write to: in a shared one such as `/tmp`, another user of the machine could put files of their own in place first. The last command must print `OK`. If it doesn't, stop. Stay in this folder for the next step.

## 2. Unpack

```sh
sha256sum -c sagebrush-server-nN-linux-x64.tar.zst.sha256 &&
sudo apt-get install -y zstd &&
sudo install -d -m 0755 /opt/sagebrush /opt/sagebrush/releases &&
sudo tar --zstd --no-same-owner -xf sagebrush-server-nN-linux-x64.tar.zst -C /opt/sagebrush/releases &&
sudo ln -sfn /opt/sagebrush/releases/sagebrush-server-nN-linux-x64 /opt/sagebrush/current &&
/opt/sagebrush/current/bin/sagebrush-server --version
```

## 3. A user and a data directory

```sh
sudo useradd --system --home /var/lib/sagebrush --shell /usr/sbin/nologin sagebrush
sudo install -d -o sagebrush -g sagebrush -m 0700 /var/lib/sagebrush
```

`/var/lib/sagebrush` belongs to the `sagebrush` user. Inside it:
- `site/` is the **data directory**: the configuration, including the site's secrets (in a file only `sagebrush` can read), the databases and every user's files. `init` creates it.
- `site.backup-key` is the site's **backup key** (step 12), which `init` writes beside the data directory, never inside it.

Keep `/var/lib/sagebrush` on a disk with room for your users' files.

## 4. Set the site up

```sh
sudo -u sagebrush /opt/sagebrush/current/bin/sagebrush-server init \
  --data /var/lib/sagebrush/site \
  --admin-email you@example.edu \
  --public-url https://math.example.edu \
  --files-url https://math-files.example.net
```

This creates the configuration and the first admin account, and prints that account's **one-time password**.
- Copy it now. It is shown only once, and it expires in 7 days.
- If you lose it, run `admin reset` (section 8) for a new one.

It also writes the backup key, `/var/lib/sagebrush/site.backup-key`. Copy that file somewhere safe off this server now (step 12 says why).

The server listens on 127.0.0.1 only, port 8787 for the site and 8788 for the files. Caddy (step 6) is how anyone else reaches it.

## 5. Run it as a service

Write `/etc/systemd/system/sagebrush.service`:

```ini
[Unit]
Description=Sagebrush (self-hosted)
After=network-online.target
Wants=network-online.target

[Service]
User=sagebrush
Group=sagebrush
ExecStart=/opt/sagebrush/current/bin/sagebrush-server serve --data /var/lib/sagebrush/site
Restart=on-failure
UMask=0077
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
ReadWritePaths=/var/lib/sagebrush

[Install]
WantedBy=multi-user.target
```

Then:

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now sagebrush
sudo systemctl status sagebrush
```

The status should show `Serving https://math.example.edu`.

## 6. HTTPS with Caddy

```sh
sudo apt-get install -y caddy
```

Write `/etc/caddy/Caddyfile`:

```
math.example.edu {
	reverse_proxy 127.0.0.1:8787
}

math-files.example.net {
	reverse_proxy 127.0.0.1:8788
}
```

Then:

```sh
sudo systemctl reload caddy
```

Caddy gets the certificates itself. It also passes each visitor's address to Sagebrush, and Sagebrush trusts that address only from 127.0.0.1, where Caddy runs. With a proxy elsewhere, set `trusted_proxy` in `config.json` to its address. Otherwise everyone counts as one address (see the next paragraph).

**Many people behind one address** (a classroom, a campus network): Sagebrush sends one address at most 100 files at once. Whoever asks for one more is told to try again in a few seconds. To change the number, stop the service, set `"downloads_per_address": 400` in `/var/lib/sagebrush/site/config.json`, and start it again.

## 7. Sign in

1. Open `https://math.example.edu/auth/login`.
2. Sign in with your email and the one-time password.
3. You are asked to choose your own password: at least 15 characters.

Then open `https://math.example.edu/site-admin/accounts` to create accounts.
- Each new account gets its own one-time password, shown to you once.
- Give it to its owner, who chooses a password at their first sign-in.
- Each change there asks for your own password. Your own account isn't reset there: change its password at `https://math.example.edu/auth/password`, or, if you've forgotten it, run `admin reset` (section 8).
- Anyone signed in can change their own password at `/auth/password`. It signs them out in every browser. A browser that was paired with a computer can still reach it, by a direct connection for example: if a device was lost, remove its browser on the Agents page too, in each computer's window, under Details, and revoke its relay token (section 14).
- Nobody can sign up on their own, unless you turn that on.

Only admins see that page, and nothing in the site links to it yet: keep the address. Anyone else who opens it is asked to sign in.

### Letting people make their own accounts

```sh
sudo -u sagebrush /opt/sagebrush/current/bin/sagebrush-server signup --data /var/lib/sagebrush/site on
sudo systemctl restart sagebrush
```

The sign-in page then has a "Create an account" button.
- **Whoever can reach the site can make a user account,** never an admin's. Sagebrush sends no mail, so it doesn't check that an address belongs to the person who typed it. Turn this on only where everyone who can reach the site is welcome.
- `signup ... off` and a restart turn it off again. The accounts made stay.
- If the relay is on for every account, it is on for these too (section 14).
- A release that doesn't have the `signup` command yet lists its commands instead.

## 8. Accounts from the command line

The same commands work whether the server is running or stopped:

```sh
S="sudo -u sagebrush /opt/sagebrush/current/bin/sagebrush-server admin --data /var/lib/sagebrush/site"
$S list
$S create someone@example.edu          # add --admin for an admin
$S reset someone@example.edu           # a new one-time password; ends their sessions first
$S disable someone@example.edu         # ends their sessions; they can't sign in
$S enable someone@example.edu
$S promote someone@example.edu
$S demote someone@example.edu
$S delete someone@example.edu          # shows what the account holds; deletes nothing
```

**Deleting an account** needs the server running, and the email a second time:

```sh
$S delete someone@example.edu --confirm someone@example.edu
```

- It ends the account's sessions and disables it. Then it deletes its shared files (their links stop working), its connected computers and relay tokens, the folders its hosts saved here (section 16), and everything an earlier release synced for it. Nobody else's files are touched. It can't be undone.
- If something couldn't be deleted yet, the command says what is still there and exits with an error. The account stays disabled. The server goes on by itself once a day; to go on sooner, run the same command again after five minutes.
- The last active admin can't be deleted: promote somebody else first.
- While files of the site, or files that anybody synced on an earlier release, are missing from its store, or cut short (`check` says so), files there that the store's index doesn't name are kept, since the missing ones may be among them. If a deletion was once cut short, some of a deleted person's files can be among them too: nobody can tell which. The server removes them by itself, at its next start or with its daily jobs, once nothing is missing any more (section 12).
- What stays: backups made before, and the site's log of admin commands, which keeps the email. Files in the person's own browser aren't on the site.

## 9. Storage

- **Default:** each account gets **5 GiB** of storage, with files of up to 95 MiB.
- **Change it for everyone:** stop the service and edit `default_limits` in `/var/lib/sagebrush/site/config.json` (in bytes). Then start it again. An account given its own limits (below) keeps them.
- **Change it for one account:**

```sh
$S set-limit someone@example.edu --storage 21474836480 --max-file 99614720
```

## 10. Check

```sh
sudo -u sagebrush /opt/sagebrush/current/bin/sagebrush-server check --data /var/lib/sagebrush/site
```

It changes nothing. It checks, one line each:
- permissions;
- the two hostnames, and HTTPS;
- the database migrations;
- the installed files, against the release's own list;
- when the daily jobs last ran.

Run it after any change, and after every upgrade.

## 11. Upgrading

1. Take a backup (section 12). The new release may change the databases when it starts, and only a backup takes that back.
2. Download and check the new release as in section 1, in a new folder. Then unpack it beside the old one:

   ```sh
   sha256sum -c sagebrush-server-nM-linux-x64.tar.zst.sha256 &&
   sudo tar --zstd --no-same-owner -xf sagebrush-server-nM-linux-x64.tar.zst -C /opt/sagebrush/releases
   ```

3. Run `check` with the new binary. Any `FAIL` line is a real problem: fix it before going on. (`INFO` lines are information, such as the migrations `serve` will apply.)
4. Point `current` at the new release.
5. Add `--previous /opt/sagebrush/releases/sagebrush-server-nN-linux-x64` to the `ExecStart` line, then:

   ```sh
   sudo systemctl daemon-reload
   sudo systemctl restart sagebrush
   ```

The site serves its own release's engines, and keeps serving the previous release's (with `--previous`) until the next upgrade. That way, browser tabs still open on the old release keep working until they reload. At the next upgrade, move `--previous` along and delete the oldest release.

## 12. Backups

(Earlier drafts of this guide used `/var/lib/sagebrush` itself as the data directory. No release with that layout was published, so there is nothing to move.)

A backup is a copy of the whole site taken while the server is stopped, encrypted as one file. It goes to a directory or to an S3-compatible bucket. It holds every account, every file the server has and the site's configuration, secrets included.

**Notebooks, boards and people's own files are not in it,** except the copies people have shared by link, and what an earlier release synced ("Files that an earlier release synced", below). They are kept in each person's own browser. Tell people this. To keep a copy of their notebooks, they open the menu under their initial, "Sync and storage", and press "Export all current files (.zip)" in each browser they use.

What is and isn't encrypted:
- **The stored backup is.** `backup` encrypts the archive as it streams it out, so no unencrypted copy of the archive is ever written.
- **The live data directory isn't,** and neither is a restored one. Restore decrypts into a private (0700) staging directory beside the target, then moves it into place.

### The backup key

`init` wrote `/var/lib/sagebrush/site.backup-key`. It holds two things:
- the **identity**, which decrypts this site's backups;
- the **MAC key**, which proves a backup is this site's own.

The site's configuration holds the MAC key too, with the identity's public half (the recipient). `backup` uses those two; only `restore` needs the key file.

Restore refuses any backup whose record the MAC key doesn't authenticate. So someone who can write to your bucket, but has neither this key file nor the server's data directory, can't plant a backup. Someone who has the server's data directory can make backups that restore will accept.

Keep copies of the key file **away from the backups**: not in the bucket, and not only on this server. A password manager or an offline USB stick are good places. Without it, no backup can be restored. Anyone with it and a backup can read everything in the backup.

To make a new key (for example, if a copy may have leaked), run `backup-key --data /var/lib/sagebrush/site --out FILE` with the server stopped. Keep the old key file as long as you keep backups made with it: they need it.

### The bucket

- Make a **private** bucket used only for these backups, with server-side encryption if your provider offers it.
- **Versioning** helps you recover an overwritten or deleted backup. It doesn't stop a compromised server from deleting history if its credentials may delete versions.
- **Preventing deletion** takes enforced object lock (retention) on the bucket, plus credentials that can write and read but not delete. Set those up if your provider offers them.
- The endpoint must be `https://`.
- One backup can be at most about 156 GiB in a bucket: it is uploaded in at most 10,000 parts of 16 MiB. A larger site backs up to a directory (`--to /some/directory`).

### The bucket's credentials

They go in the environment, never on a command line (where any user on the machine can see them). Put them in a file only `sagebrush` can read:

```sh
sudo install -d -o sagebrush -g sagebrush -m 0700 /etc/sagebrush
sudo -u sagebrush sh -c 'umask 077; : > /etc/sagebrush/backup.env'
sudoedit -u sagebrush /etc/sagebrush/backup.env
```

with these two lines:

```sh
SAGEBRUSH_S3_ACCESS_KEY_ID=...
SAGEBRUSH_S3_SECRET_ACCESS_KEY=...
```

### Taking a backup

```sh
sudo systemctl stop sagebrush
sudo -u sagebrush sh -c 'set -a; . /etc/sagebrush/backup.env; set +a; exec /opt/sagebrush/current/bin/sagebrush-server backup \
  --data /var/lib/sagebrush/site --to s3://my-sagebrush-backups/math --s3-endpoint https://s3.example.com'
sudo systemctl start sagebrush
```

- `--to /some/directory` backs up to a directory instead, for example a mounted disk. The directory must belong to `sagebrush`:

  ```sh
  sudo install -d -o sagebrush -g sagebrush -m 0700 /mnt/backups
  sudo systemctl stop sagebrush
  sudo -u sagebrush /opt/sagebrush/current/bin/sagebrush-server backup --data /var/lib/sagebrush/site --to /mnt/backups
  sudo systemctl start sagebrush
  ```

  A backup on this machine is lost with this machine: copy its folder, `<id>`, to another one.
- `backup` refuses while the server runs. It also refuses if `check` reports a problem it would copy: an unfinished restore, an object the server refused, a file store that has none of the files the database lists, or a disk-state record that isn't "clean" (see "After a disk error"). When only some of the files are missing, it makes the backup and warns: run `check`.
- Each backup is `<id>/backup.tar.age`, then `<id>/COMPLETE.json`, which is written last. An upload that didn't finish has no `COMPLETE.json` and is never restored.

### Restoring

Restore into a **new** directory, then point the service at it:

```sh
sudo systemctl stop sagebrush
sudo -u sagebrush sh -c 'set -a; . /etc/sagebrush/backup.env; set +a; exec /opt/sagebrush/current/bin/sagebrush-server restore \
  --from s3://my-sagebrush-backups/math --s3-endpoint https://s3.example.com --latest \
  --into /var/lib/sagebrush/restored --key /path/to/site.backup-key'
```

The key file must belong to `sagebrush` and be readable only by it (`chmod 600`), in a folder `sagebrush` can enter. Your home folder usually isn't one: pass the key on standard input then, as below.

- `--latest` takes the newest finished backup. `--id ID` takes one in particular.
- `--key -` reads the key from standard input instead of a file: `cat site.backup-key | sudo -u sagebrush ... --key -`.
- Restore needs free disk space for the encrypted backup as well as the restored site: it checks the whole backup before it decrypts anything.

What restore does to the site:
- **Everyone is signed out.**
  - It deletes every session and every pending sign-in (a forced password change not yet made), and advances every account's generation.
  - It replaces the site's three signing keys: sessions, the control socket, and signed file links. So a session cookie or a signed file link from before the backup no longer works.
  - Each person signs in again with their password. Someone who hadn't yet chosen their password uses their one-time password again, or you `admin reset` them.
- **What it doesn't change:** passwords, one-time passwords, public share links and the backup key are as they were in the backup.
- **Before anything is put in place,** every byte is checked and every database passes `quick_check`. A failure before that point leaves the target untouched.
- **If it is interrupted** (a crash, a power cut), `serve`, `check` and `restore` refuse that directory. They print the exact commands to run, which depend on how far it got:
  - **Before the restored site was put in place:** the commands remove what it left. Then run the same `restore` again.
  - **After it was put in place:** the site is complete (its sessions already ended, its keys new). The commands remove the markers. Then run `check` on it.

Then use it:

```sh
sudo mv /var/lib/sagebrush/site /var/lib/sagebrush/site.old     # keep the old one until you're sure
sudo mv /var/lib/sagebrush/restored /var/lib/sagebrush/site
sudo -u sagebrush /opt/sagebrush/current/bin/sagebrush-server check --data /var/lib/sagebrush/site
sudo systemctl start sagebrush
```

### Restoring on a new machine

You need the backup, the backup key, and the release the site ran or a newer one. The site keeps its two hostnames.

1. **Point both names at the new machine** in DNS.
2. **Install the program:** sections 1, 2 and 3. Skip section 4: the restored site takes its place.
3. **Restore straight into place.** From a bucket, make `/etc/sagebrush/backup.env` first ("The bucket's credentials") and use the command under "Restoring", with `--into /var/lib/sagebrush/site`. From a folder, copy the backup's folder `<id>` into `/mnt/backups`, then:

   ```sh
   sudo chown -R sagebrush:sagebrush /mnt/backups
   cat site.backup-key | sudo -u sagebrush /opt/sagebrush/current/bin/sagebrush-server restore \
     --from /mnt/backups --latest --into /var/lib/sagebrush/site --key -
   ```

4. **Run it as a service:** section 5.
5. **HTTPS:** in the folder of section 1, the short way's script does it, as for an upgrade. Add the options for the certificate or for agent hosts that the site had before (`--cert` and `--key`, `--local-ca`, `--agent-host`); everything else is in the backup.

   ```sh
   sudo bash /opt/sagebrush/current/install-site.sh --download sagebrush-server-nN-linux-x64.tar.zst
   ```

   Or do section 6 by hand.
6. **Check it** (section 10), and sign in: everyone has to, once.

The restore doesn't put the backup key on the new machine. The next backup doesn't need it, but keep your copies: the key stays the same.

### Files that an earlier release synced

Earlier releases could sync people's files to the server, where whoever runs the server could read them. This release doesn't: nobody can turn sync on, and nothing goes up or comes down. What was synced before is still on the server's disk, in the backups made since, and in every new one; this release doesn't delete it. `check` compares these files too with what each account's own database lists, and says how many are missing (section 12). To delete one account with everything synced for it, use `delete` (section 8). A file that a browser had only listed, and not downloaded yet, can't be downloaded there any more. A browser that had sync on turns it off by itself, and keeps its files.

An earlier release offers sync again. If you have to go back to one, tell your people not to turn sync on there: their files would go to the server as before.

### Recovering the data without Sagebrush

If you have a backup and its key file but no working `sagebrush-server`, you can still get at the files with the standard [age](https://age-encryption.org) and `tar` tools. The key file has one line `age` doesn't know (the MAC key), so make a plain identity file first:

```sh
umask 077
grep -v '^sagebrush-backup-mac:' site.backup-key > identity.txt
mkdir recovered
age -d -i identity.txt backup.tar.age | tar -x -C recovered
```

This is **raw data recovery, not a restore.** It skips:
- the record's MAC check: it doesn't prove the backup is your site's own;
- Sagebrush's checks of the archive against its manifest;
- ending sessions and replacing keys.

What you get is the files as they were backed up (`MANIFEST.json` lists each with its sha256). It isn't a site that's safe to start as is: use `restore` whenever the binary is available.

### Practise

Restore your latest backup into a scratch directory now and then, and run `check` on it. A backup you have never restored is a hope, not a backup.

### When files are gone and there is no backup

`serve` and `backup` refuse a site whose database lists files when its file store has none of them, and `check` counts those that are missing. First look for them: is the disk with `/var/lib/sagebrush/site/bucket` mounted, was the folder moved, is there a backup? If they are gone for good, one command lets the site go on without them:

```sh
sudo systemctl stop sagebrush
sudo -u sagebrush /opt/sagebrush/current/bin/sagebrush-server forget-files --data /var/lib/sagebrush/site
```

It changes nothing yet: it says how many files are gone. Run it again with that number, for example `--count 3`, and it takes those files out of the site's lists. Then start the server again.

- No file is removed, and everything that is still there stays. The links to what is gone stop working, and a share with nothing left is removed. People can share it again.
- A version of a share that lost only its list of files, and still has files, is left as it is: its link doesn't work, and `check` goes on counting its list as missing until its owner deletes that share.
- Only what the disk says isn't there counts as gone. If the folder can't be read (another owner after a disk was mounted again, for example), the command stops: give it back to the `sagebrush` user.
- It also stops when the store has files that its index doesn't name. The index is then probably older than the files: copied without `index.sqlite-wal`, or an old one put back. Put the right index back. Until then don't start the server: what people add would go into the wrong index. (It removes none of these files while any are missing.) If there is no other index, move the files the command names to a folder outside the site's directory, and keep them.
- A file that is there with another size is left as it is. The site still starts with it, even if none of the files it lists is whole: `check` counts them. To go on without it, move it away, and run the command again.
- It first copies the database beside itself, as `data/share.sqlite.before-…` (and `bucket/index.sqlite.before-…`, if that changes too). Delete these copies when all is well: people you delete later are still in them, and in every backup made while they are there.
- If the store has files but its index is gone, nobody can say which file is which. The command then asks you to move the `bucket` folder out of the site's directory. Keep it.
- Files that people synced on an earlier release are listed in each account's own database, not in the site's. `check` counts them too, but this command leaves those lists as they are. If such files are gone for good, `check` says so in a `note` line, with how many files and whose, which doesn't hold up an upgrade; it ends when that account is deleted (section 8). If the store has files that its index doesn't name, `check` fails instead, since the missing ones may be among them: put the right index back or, if there is none, move the unnamed files to a folder outside the site's directory, and keep them.
- It needs a disk-state record that says "clean", as `backup` does.

### When the database is older than the files

If `data/share.sqlite` is replaced by an older one, or copied without its `share.sqlite-wal`, it doesn't list what people added since: their links fail, though their files are still in the store. The server sees this when it starts, and says so in its log; `check` says it too. From then on its daily jobs remove no file only because no list names it, and the cleanup after a deletion (section 8) waits, for as long as this database is used.

- If you know that a database is older, copy the site's `bucket` folder before you start the server with it. One saved in the middle of an upload may not be noticed if nothing else was added after it, and that upload's files are then removed a day later.
- Stop the server, and put the right `share.sqlite` back, with its `share.sqlite-wal` if there is one. If you started the server in between, what people added in that time isn't listed in the right one: `check` says so. Do it before people go on working: if somebody deletes a share in the older database, files go that a later share of theirs may use too, and only the right database knows of that one.
- If there is no other, restore a backup into a new folder (above) and compare, or go on with the older database: people add again what is missing. The files that nothing lists take up space, and no command removes them yet. That includes what a deletion that was cut short left behind (section 8): that cleanup waits for as long as you use the older database.
- An account made after the older database was saved isn't there any more either, so `delete` can't remove what it had. Keep that in mind if somebody asks you to.
- The other way round, what was deleted after the older database was saved is listed again: an account with its email and its sign-in, and shares whose files are gone. If you go on with the older database, run `delete` again for the accounts that you had deleted (section 8).

## 13. After a disk error

The server keeps a record of what its disk may hold, in `/var/lib/sagebrush/site/state/disk-state.json`:
- **"armed"** while the databases are in use. Before the first database statement (a read too) or bucket write after a quiet spell, the record is made "armed" and durable; only then does that statement run. It goes back to "clean" once there has been no statement and no open transaction for about 2 seconds.
- **"poisoned"** after a disk error: an I/O error, a full disk or quota, a failed `fsync`, a database that turns out to be damaged, or a stored file that is missing or not the size it was stored with (nothing of it is served).
  - At that moment the server stops serving altogether: while the process lives, every new request on both origins answers 503, and a WebSocket message closes its socket. If even the "poisoned" record can't be written, the process ends at once (SIGKILL).
  - It keeps every database open and unchanged until it is stopped. Don't restart the service: it would refuse to start until the machine has been rebooted, and people would see Caddy's "502" instead.
  - On a full disk it first frees `state/reserve` (1 MiB, made at `init`), so the record fits.

A server stopped with `systemctl stop` (or `docker stop`) records "clean".

**After the server was killed** (`kill -9`, running out of memory, a crash), it starts again by itself, checked first. If it was killed while the record was "armed", `serve`:
1. tries a write in each data directory, writes out what the operating system still holds, and compares every database, and every recently changed file in the bucket (every file, if the clock was set back meanwhile, even if it is right again), with what the disk itself has;
2. runs `PRAGMA integrity_check` on every database, and checks that every object in the bucket's index has its file at its size;
3. makes the record "clean" and serves.

This takes about a second on a small site and minutes on a large one: it reads every database from the disk two or three times. `journalctl -u sagebrush` shows its progress. Don't reboot meanwhile: that only starts it over.

**When it won't start.** It refuses, and says why:
- **After a disk error,** seen while it ran or found by the comparison ("the disk lost a write"): fix the cause first (below), then reboot. After a reboot, `serve` runs step 2 and serves if all is well.
- **When the comparison can't be made here** ("couldn't be compared without a reboot"): reboot. It needs a file system known to let a program read past the operating system's cache:
  - **ext4 and XFS** work, with their usual options (ext4 with its own journal, as it is made by default), on a local or cloud disk. ext4 is what we test every time.
  - **Docker** works when the data is in a volume, as in QUICKSTART.md, and the host's own file system is one of these.
  - **Everything else can't,** and is refused as before: ZFS, btrfs, ext4 mounted with `data=journal`, `tmpfs`, network file systems, and a Docker container's own layer. There a kill while the record is "armed" still needs a reboot, or a restart of the container's host.
  - **To know before you need it:** `sudo -u sagebrush /opt/sagebrush/current/bin/sagebrush-server check --data /var/lib/sagebrush/site` says whether this disk can be compared. It writes and removes a small file in each data directory to see, and fails if the disk takes no writes.
- **When a check finds a problem,** it names it. Restore from a backup (section 12). This is so even when only one stored file is damaged: the server can't set it aside yet.
- **When the reason names a file of the release** (`bucket read (engine/…)`): the installed program is damaged, not the site's data. `check` lists the files that are wrong. Remove that release's folder and unpack its download again (sections 1 and 2) before you reboot.

systemd tries a few times and then gives up ("Start request repeated too quickly"). The reason is further up in `journalctl -u sagebrush`. A reboot starts the service again.

Before rebooting after a disk error, fix its cause: free space, raise a quota, or replace a failing disk. `journalctl -u sagebrush` and `check` show the reason recorded.

**Don't delete the record to get going again.** A missing or unreadable record counts as unclean. If a database changed since this boot began, it is refused the same way. A record is only a record: whether the disk holds what the server last wrote is decided by the comparison or the reboot, and the check, not by the file.

`check`, offline `admin` and `backup` all read the record:
- `check` reports it;
- offline `admin` and `backup` refuse unless it says "clean".

### Known limits

- **A disk that hangs.** If a write never returns, the server hangs with it rather than stopping with a disk error: there is no watchdog yet. Restart the machine.
- **Checkpoints.** SQLite folds each database's write-ahead log back into it automatically, inside a commit. SQLite normally retains the WAL until a checkpoint completes; checkpoint failures are not explicitly checked here. A later operation that reports a classified disk error poisons the site.
- **After a disk error** the machine has to restart, even when the cause is gone: only then does the operating system read everything from the disk again.

## 14. The relay

An agent host (`sagebrush-host`) runs on a person's own computer, and the site's Agents page works with it. The two meet at a relay, because the host's computer usually can't be reached from outside. The site can be that relay, at `wss://math.example.edu/relay`. **It is off unless you turn it on.**

### Turning it on and off

```sh
R="sudo -u sagebrush /opt/sagebrush/current/bin/sagebrush-server relay --data /var/lib/sagebrush/site"
$R on --accounts you@example.edu,someone@example.edu   # only these accounts
$R on                                                  # or every account
sudo systemctl restart sagebrush                       # `on` takes effect at the next start
$R off                                                 # takes effect at once
```

- **Name the accounts if you can.** `on` alone lets every account use the relay. If people can make their own accounts on your site, that includes strangers, who then use your server's bandwidth to reach their own hosts.
- **`off` ends everything the relay has open:** hosts' registrations and people's connections to them. The relay's addresses then answer 404, and the Agents page is no longer told of it.
- The server refuses to start with the relay on if the site has no origin of its own, or without the relay's two rate limits.

### Connecting a host

1. Make a relay token for the person's account. It is shown once; the site keeps only its hash:

   ```sh
   $S relay-token someone@example.edu --label "lab computer"
   $S relay-tokens someone@example.edu            # their ids, labels and last use
   $S relay-revoke someone@example.edu ID         # ends at once all it opened: hosts' registrations and connections
   ```

   (`$S` is section 8's.) The token lets whoever holds it register a host as that account's, and connect to that account's hosts through the relay. It doesn't sign in to the site. Give it only to that person. One token serves at most 16 hosts at a time; a host that has gone makes room for the next.
2. On the host's computer, put the token in the environment variable `SB_RELAY_TOKEN`, never on the command line, and start the host:

   ```sh
   sagebrush-host --relay wss://math.example.edu/relay --site https://math.example.edu
   ```

3. The person signs in to the site first, then opens the pairing link the host printed, in that browser, and presses Pair.

The page has no form for relay tokens yet, so an admin makes them.

### Behind a proxy

The relay limits how many connections one address may open a minute (120, of which 30 as a host). The address is the one the proxy passes on, and Sagebrush believes it only from the `trusted_proxy` in `config.json`.
- **With section 6's Caddy on the same machine** it is already right: `init` sets `trusted_proxy` to 127.0.0.1.
- **If the proxy connects from another address** (another machine, or a container network), set `trusted_proxy` to that address and restart. Otherwise everyone counts as one address and shares one limit, so one busy person can keep everybody else out. The server logs a warning at start if the site is HTTPS with no `trusted_proxy`, and once if `X-Forwarded-For` arrives from any other address.
- The proxy must pass WebSockets through at `/relay/`. Caddy does.

Connections that haven't yet said who they are are also few: at most 64 in all and 32 from one address (an IPv6 address counts by its /64). Past that the oldest is closed for the new one, so strangers who hold connections open don't keep others out this way. Browsers signed in here are counted apart, by account.

### Behind a front with its own sign-in

Some sites stand behind a front (a proxy or an access service) that asks everybody to sign in there first. A browser can do that; a computer running an agent host can't. It has no cookie of the front's and sends nothing the front could ask for, so the front answers it with its own sign-in page, and the host can't use the site.

Let exactly these pass without the front's sign-in, each by its method and its whole path:

```text
WebSocket  /relay/v1/host
WebSocket  /relay/v1/accept
POST       /api/relay/v1/chain
POST       /api/drive/v1/token
GET, PUT   /sb-store/s3/*
```

- **The last two only if hosts' folders are saved here** (section 16). `/sb-store/s3/*` is everything below that path, as the names of the stored objects follow it. All the others are one path each.
- **Never open more than these:** not `/api/`, not `/relay/`, not `/sb-store/`. Sagebrush itself asks for the computer's own token, grant or signature at each of them, so the front's sign-in isn't what guards them. The other paths are for browsers.
- **The front must compare the path that Sagebrush will see:** with `..`, `%2e` and the like resolved first, or such requests refused. Otherwise `/sb-store/s3/../../` leads past it to every other path. To try it, without signing in: `curl -i --path-as-is https://math.example.edu/sb-store/s3/../../api/share/me` has to get the front's answer, not Sagebrush's.
- **`/relay/v1/connect` stays behind the front.** Browsers use it, signed in to both. A person's computers also use it to call each other, so agents on two of them can't reach each other through this site while it is behind the front.
- **The front passes on** the `Host` and `Origin` headers as they came, WebSockets, and the visitor's address in `X-Forwarded-For`. Set `trusted_proxy` to the address that connects to Sagebrush ("Behind a proxy", above).
- **A host on another computer or in a container needs HTTPS:** `--relay wss://math.example.edu/relay --site https://math.example.edu`. It sends its token over nothing less.

If a host says that the relay or the site "can't be reached" while the site opens in your browser, look at the front first: a host says the same when it gets a sign-in page instead of the relay.

### What the relay can and can't see

- **It sees** which account connects to which host, when, from which address, and how many bytes. Bytes and connections per account and day are kept in the site's database.
- **It can't see the content.** The page and the host encrypt everything end to end, and the page knows the host by the key in its pairing link, so the relay can't read, change or stand in for either.
- **The site itself is trusted with more than the relay is.** It serves the page's code, and people who sign in already trust it for that. Someone who can change that code could change what the page does.

### When a connection ends

- **Signing out** ends the connections that browser session opened. Other browsers' stay, and so do hosts' registrations: those belong to the token.
- **A connection opened with a relay token** stays after a sign-out. Revoke the token to end it.
- **Revoking a relay token** ends every connection opened with it, every registration made with it, and the connections to those hosts.
- **Disabling an account, or its owner deleting everything,** ends its connections and its hosts' registrations.
- **Resetting or changing a password, demoting an admin, and changing how someone signs in** end every connection the person's browser sessions opened, also one whose session had already ended. Relay tokens keep working: revoke those too if a computer was lost.
- **When a session expires,** the connections it opened end too. Using the relay alone doesn't keep a session alive; using the site does.
- **Signing in again without signing out** leaves the earlier session, and its connections, until that session ends or one of the above happens. To end it at once, reset the password.
- **A connection whose reader stops reading** is ended after 60 seconds, when more than 1 MiB waits for it. A slow reader isn't cut off, unless more than 20 MiB waits for it, or its line is so slow (under about 1 Mbit/s) that one large message takes minutes: that connection can end, and is made again. All connections to one host together may have 64 MiB waiting; past that, the one with the most waiting is ended.
- **Restarting the server** ends all of them. Hosts register again by themselves.

### Plain HTTP

Outside this computer the relay needs HTTPS. The Agents page uses it over plain HTTP only at `localhost`, `127.0.0.1`, `[::1]` or a name ending in `.localhost`, and a host refuses to send its token over plain HTTP to any other computer. On a LAN address, or for a host in a container, set up HTTPS (section 6). Pairing over plain HTTP in Safari isn't tested.

## 15. Removing the site

Two steps: the program first, then the data. After the first step you can still bring the site back.

People's notebooks and boards are kept in their own browsers, under the site's address. Once the site is gone, a browser may still open them from what it has saved of the site, but nobody should count on that. Ask people to download theirs first. If you may want the site again, take a backup (section 12), and keep it and the backup key on another machine.

### The program

```sh
sudo systemctl disable --now sagebrush
sudo rm /etc/systemd/system/sagebrush.service
sudo systemctl daemon-reload
sudo sed -i -E --follow-symlinks '\|^[[:space:]]*import[[:space:]]+["`]?/etc/caddy/sagebrush\.caddy["`]?([[:space:]]+#.*)?[[:space:]]*$|d' /etc/caddy/Caddyfile
! sudo grep -nE '(^|[^[:alnum:]_.-])sagebrush\.caddy([^[:alnum:]_.-]|$)' /etc/caddy/Caddyfile
```

If the last command prints a line that imports `/etc/caddy/sagebrush.caddy` (or just `sagebrush.caddy`, the same file), take that line out of `/etc/caddy/Caddyfile` by hand. Leave every other line. Then:

```sh
sudo rm -f /etc/caddy/sagebrush.caddy /etc/caddy/sagebrush.crt /etc/caddy/sagebrush.key
sudo test -s /etc/caddy/Caddyfile || echo "# no sites" | sudo tee /etc/caddy/Caddyfile
sudo systemctl reload caddy
sudo rm -r /opt/sagebrush
```

- If you wrote the site's two names into the Caddyfile yourself (section 6), take them out first, before these commands.
- Caddy doesn't accept an empty Caddyfile and would go on with the old one: that's why a comment is written into it if nothing is left.
- Other sites of this Caddy go on. If there are none, `sudo apt-get remove caddy` removes it.
- Agent hosts on people's computers aren't touched. They can't connect through this site any more.

**To bring the site back:** follow sections 1, 2 and 5 with the release it ran, or a newer one. Then run `install-site.sh` as for an upgrade, for HTTPS. If you gave it `--cert` and `--key`, `--local-ca` or `--agent-host` before, give them again.

### The data

**This deletes every account and every file on the site.** Backups you keep in `/var/lib/sagebrush` go too, and so does the backup key, without which no backup can be restored.

First see whether all of it is really there:

```sh
sudo find /var/lib/sagebrush /var/lib/sagebrush/ -type l -ls
```

If that prints a link, the data is where the link points, and the next command removes only the link. Note where that is, and delete that folder too, once you have looked at what else is in it.

```sh
sudo rm -r /var/lib/sagebrush
sudo userdel sagebrush
```

If you made `/etc/sagebrush/backup.env` (section 12), delete it as well: it holds the bucket's credentials. Backups in a bucket stay there until you delete them.

Then delete the DNS records of the site's two names, and don't give the names to anyone else: browsers still hold people's notebooks under them.

## 16. Hosts' folders

A person can have one folder of each of their agent hosts saved on the site, so they can open its files while the host is off. **It is off unless you turn it on.**

```sh
D="sudo -u sagebrush /opt/sagebrush/current/bin/sagebrush-server drive --data /var/lib/sagebrush/site"
$D on --accounts you@example.edu,someone@example.edu   # only these accounts
$D on                                                  # or every account
$D on --bytes 50000000000                              # how much each host may take (20 GB unless you say)
$D off                                                 # what is stored stays (a deleted account's is removed)
sudo systemctl restart sagebrush                       # either takes effect at the next start
```

- **`on` sets who may use it anew each time:** without `--accounts` that is every account, strangers too if people can make their own.
- **It can take a lot of disk:** up to 20 hosts for each account, each up to its limit. It is in `data/host-drives`, and backups include it (section 12).
- **Files are encrypted on the host.** The site keeps no key to them, so you can't read them, and you can't get them back for someone who has lost the host and every browser paired with it.
- **Keep `drives.store_key` in `config.json`.** Without it nothing stored can be reached. A backup has it.
- A host sends what it saves to `/sb-store/` on the site. The proxy must let request bodies of up to 64 MB through there. Caddy does.
- An account's deletion takes its hosts' copies with it, also while this is off. Someone who deletes everything they shared keeps them: each host's copy is deleted on its own.
