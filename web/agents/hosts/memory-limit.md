# Linux with systemd: a limit on memory (for every host on a computer that does anything else)

For the agent that does the setup. An earlier version was tried by its author on two computers. In this one, only the commands that read were tried: setting the limit (step 3) and taking it back were not.

Without a limit, one runaway test can take all the memory, and the whole computer stands still. This sets one for the account the host runs as: for its logins, terminals and user services together. A system service that runs as the same account isn't under it.

At the limit, Linux first takes back what it can, such as file cache. If that isn't enough, some requests for memory fail, or it ends one or more programs under this account. For a short time the account can use more than the limit.

It needs `sudo`, so show the person the commands in steps 3 and "To take it back" and get a yes first. Do the steps in order. If a command fails or a check isn't as described, stop and tell the person.

## 1. Look first

Put the account's name in place of NAME:

```sh
U=$(id -u -- NAME) && echo "UID $U" && cd "/sys/fs/cgroup/user.slice/user-$U.slice" &&
grep . memory.current memory.swap.current memory.max memory.swap.max &&
free -b &&
systemctl is-active "user-$U.slice" &&
systemctl show "user-$U.slice" -p MemoryMax -p MemorySwapMax -p DropInPaths
```

Check: it says the UID, four values from `memory.` files, the computer's memory, and `active`. `memory.max` and `memory.swap.max` are `max`, and MemoryMax and MemorySwapMax are `infinity`.

If one of them is a number, somebody has set a limit already. Don't change it: ask the person, or whoever looks after this computer. Keep what the commands said for "To take it back".

Below, put the number after `UID` in place of UID.

## 2. Choose the number

- One account with a host: about 70% of the memory, e.g. 44G where there are 62. G is 1073741824 bytes here: divide the total of `Mem:` in step 1 by that.
- Several accounts with a limit: all their limits together, each account counted once, stay below the computer's memory, with 4G or more left for the system and everything else that runs. For two accounts on 62G, 29G each, not 44G each.
- It has to be well above `memory.current` from step 1, which is in bytes. A limit below that can end programs at once. File cache counts in it too, so it can look high: if your number isn't well above it, ask the person before you go on.
- Swap is counted by itself: 2G for each account here. If `memory.swap.current` is above that, it can stay so for a while.

## 3. Set it

With your number in place of 44G:

```sh
sudo systemctl set-property user-UID.slice MemoryMax=44G MemorySwapMax=2G
```

It holds at once, with nothing restarted, and after a reboot.

Check:

```sh
cat /sys/fs/cgroup/user.slice/user-UID.slice/memory.max /sys/fs/cgroup/user.slice/user-UID.slice/memory.swap.max
systemctl cat user-UID.slice
```

The first shows both limits in bytes: 44G is 47244640256, 2G is 2147483648. The second shows files under `/etc/systemd/system.control/` with `MemoryMax=` and `MemorySwapMax=` and the same values.

## 4. The host itself

Nothing to set. Its service asks systemd to go on when one of its programs is ended (`OOMPolicy=continue`), and to start it again if the host ends (`Restart=always`). The host also marks its agents and their commands as the ones to end first, where Linux lets it. That makes it likely that the host stays, but it's no promise.

A host that was already running when you set the limit counts it in only when it next starts. Until then its agents can reach the account's limit before their own, and the host is only less likely to be ended, not kept apart from them. Don't restart it for that: its next update does it.

Check, as the host's account:

```sh
systemctl --user show sagebrush-host -p OOMPolicy -p Restart
```

It says `continue` and `always`. Don't set a negative OOMScoreAdjust: a user's service normally may not.

## To take it back

Only if the limits are still the ones you set: look with the check of step 3 first. If they aren't, somebody has changed them since: ask.

```sh
sudo systemctl set-property user-UID.slice MemoryMax=infinity MemorySwapMax=infinity
cat /sys/fs/cgroup/user.slice/user-UID.slice/memory.max /sys/fs/cgroup/user.slice/user-UID.slice/memory.swap.max
```

Check: `max`, twice.

- This leaves two settings that say "no limit". If the computer later gets a default limit for all accounts, they go before it. A limit set above this account, such as on `user.slice`, still holds. Tell the person.
- Don't use `systemctl revert`: it also removes what others have set for this account.
- A host that started under the limit can keep a limit of its own for its agents until it starts again. Restart it only when the person says that no work is running: `systemctl --user restart sagebrush-host`, as the host's account.

A Mac has no such limit. In a container use its own (`docker run --memory`).
