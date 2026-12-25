<!-- description: What end-to-end encrypted sync hides from Sagebrush's server, what the server can still see, what isn't end-to-end encrypted yet, and what to do if you need more. -->
# What end-to-end encryption hides, and what the server can still see

Sync is always end-to-end encrypted: there's no other kind. Your devices encrypt what they sync before it leaves them, and only your devices hold the keys. Sagebrush's server stores and forwards what they send, but can't read it.

That doesn't make everything invisible. Each change is encrypted on its own, so the server still sees how many there are, how big each one is, when it was made, and which device sent it. We chose this deliberately, to keep sync simple and fast. This page lists what's hidden and what isn't.

## Status today {#status}

Sync is still being tested, and isn't offered everywhere yet: where it isn't, the Sync panel says that sync isn't available on this site, and nothing syncs.

An earlier test version of sync wasn't end-to-end encrypted. This version never uses what that one stored, but it stays on the server, and the server can read it, until it's deleted. When you turn sync on, your files go up again, encrypted, and each notebook goes up again, with its history, from a browser that has it. If one of your browsers had changes that no other has yet, sync says that they aren't here until you open Sagebrush in that browser once.

## What's hidden from the server {#hidden}

These are encrypted on your device, and the server only ever has ciphertext:

- **Your files' contents**: data files, and every earlier version that sync keeps.
- **Your files' and folders' names and paths**, including renames, moves and deletions. The server sees that a change was made, and which stored items it adds or lets go of, but not what the change was.
- **Notebooks:** cells' code and text, their text-cell attachments, and the TimeTravel versions that sync keeps are encrypted before upload.
- **Cell outputs aren't synced at all,** so there's nothing to hide: your other devices run the cell again to see them.

## What the server can still see {#visible}

- **Your account:** your account id, your email address and sign-in details, and when you were last active.
- **Your devices:** each device's id and public keys, and the name you give it (for example "Chrome on my laptop"). Device names are stored as you type them, so avoid putting anything private in them. The server also sees when a device is added or removed and when the keys change.
- **When and from where you're online:** which device is connected, when, and for how long, and the IP address each connection comes from. Cloudflare, Sagebrush's host, also sees these at its network edge.
- **How much and how often:** each change's exact size, and each stored file's original length (sizes aren't padded) and the time it was made, so the server sees your editing activity and its timing, change by change. It also sees how much you store in total, and how often each item is downloaded. It sees which changes refer to which stored items, so it can tell, for example, that a change dropped an item an earlier change added.
- **That a notebook or board exists:** each one has a random id that carries no name or path. The server sees its kind (notebook, board or chat), when it was created, how many changes it has, their sizes and times, and which changes build on which.
- **Repeats:** when the same file content is stored twice in your account, the server can tell the two copies are equal, without reading them.
- **Agents you give access:** each agent's name, the folders you give it access to, and for 7 days the path of each call it makes. These are stored as you see them, not encrypted, until agents' access moves to your devices.
- **Sharing:** whether you share with someone, and with which account. When you publish a link, what you publish is public and anyone can read it, the server included.

An attacker who got a copy of the server's stored sync records would learn the stored parts of the above, though none of your contents, and no names or paths except those of the agent access above.

## What isn't end-to-end encrypted yet {#not-yet}

These are encrypted on the way and at rest, but Sagebrush's server can read them today. Making each of them end-to-end is planned:

- **Agents' conversation logs** that Sagebrush keeps so you can read them on another device.
- **The relay to your own computers**: a remote notebook or terminal, and an agent's requests, pass through Sagebrush's relay.
- **Agents' access to your files:** the folders you name when you give an agent access, and the path each of its calls asks for (kept for 7 days in its access log), are stored in plaintext (listed above). The server can't list or read your files for an agent, so an agent's access doesn't reach them yet.

## The limits {#limits}

- **A web page uses its keys while it's open.** A page served by a compromised or compelled server could use them. This is true of any end-to-end encrypted web app.
- **A device you add can read everything in your synced workspace,** and can keep a copy of what it has read. Removing a device stops it reading what's written afterwards, but it can't make it forget.
- **Boards' contents and TimeTravel aren't synced yet.** Boards can appear in the synced file list, but their contents and history can't be opened on another device through sync yet.
- **Live cursors aren't shared** between your devices.
- **Each browser keeps its own copy of your files and notebooks, unencrypted,** in that browser's storage on that device. End-to-end encryption protects what's on the server, not what's on your devices.

## If you need more {#more}

If this metadata is too much for you:

- **Run your own Sagebrush server.** Then the stored metadata above stays on a machine you control. Your hosting provider, your network and your sign-in provider can still see what they normally see.
- **Don't turn on sync:** without sync, your notebooks and files stay in your browser on your device.
- **Keep sensitive names out of device names, and keep shares to the people who need them.**
