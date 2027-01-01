#!/bin/sh
# The container's first process, as root: all that needs root, and then the ordinary user `agent` for good, with no
# capability left and none to be had again. Nothing that an agent can write is read or run here.
#   1. looks at what this container was given. What would open more of the computer than the person chose is refused, in one
#      sentence that names the word which allows it. They're the person's own choices, each with its word on the line:
#        SB_NETWORK=open   the home network and the computer's own services too (--network host with it, if they like);
#        SB_FOLDERS=any    a whole home folder, folders of keys, settings or programs, single files;
#        SB_RIGHTS=any     Docker's socket, /tmp and others where programs keep sockets, devices, --privileged, --cap-add, --pid host;
#        SB_SUDO=on       the real sudo, without a password: agents are root in here when they like. No wall is claimed then.
#      What can't work here yet stays refused, and says so;
#   2. with SB_NETWORK=closed, or none: closes the network to this computer, private networks, other containers and all of
#      IPv6, and to the addresses in SB_ADDRESSES (this computer's own, as the line names them: $(hostname -I)); open are the
#      internet, and port 53 of the name servers Docker gave. Not set as written here: no start;
#   3. gives `agent` the number of the chosen folders' owner, and tries to write in each;
#   4. writes what is open to /run/sagebrush/container.json (root's, for the host to show; container.sh), and becomes `agent`.
# `start.sh sudo-calls`: the list of system calls for SB_SUDO=on, for the person's line.
# `start.sh check-folder NAME [PLACE KIND]`, `check-mounts RECORD` and `check-bits NAME FILE` say why it's refused, if it is, and
# `check-listed RECORD` what in it isn't Docker's own, `check-addresses VALUE` what is taken of SB_ADDRESSES, `check-kind KIND NAME` whether it's the kernel's: for the test.
set -eu
PATH=/usr/sbin:/usr/bin:/sbin:/bin
export PATH
if [ "${1-}" = sudo-calls ]; then exec cat /opt/sagebrush-host/sudo-calls.json; fi
say() { printf 'sagebrush: %s\n' "$*" >&2; }
# (kept in a file too, which `docker exec ... sagebrush-host pair` waits for and says: cli.sh. And a pause before the end:
#  Docker starts a container that ended again at once, and this would only fill its log)
R=/run/sagebrush
refuse() {
  say "NOT STARTED. $*"
  { printf 'NOT STARTED. %s\n' "$*"; echo "Then take this container away (docker rm -f and its name; the volumes stay) and run the corrected line."; } >"$R/refused.new" 2>/dev/null && mv "$R/refused.new" "$R/refused"
  sleep 20; exit 1
}

# ---- what is mounted in. $1: its path
# (over a folder this image needs: that can't work, whoever wants it)
ours() {
  case $1 in
    /var/home/*) ;;
    / | /bin | /bin/* | /boot | /boot/* | /etc | /etc/* | /home | /home/agent | /home/agent/* | /lib | /lib/* | /lib64 | /lib64/* | /opt | /opt/sagebrush-host* | /root | /root/* | /run | /run/* | /sbin | /sbin/* | /usr | /usr/* | /var | /var/*) return 0 ;;
  esac
  return 1
}
# (why it isn't shared without the person's word, or nothing)
why_not() {
  # (in small letters: on most Macs .SSH is .ssh)
  n=$(printf %s "$1" | tr A-Z a-z)
  case $n in
    /home | /users | /var/home | /mnt/?/users) echo "it holds whole home folders"; return ;;
    /mnt/c) echo "it's a whole drive of Windows"; return ;;
    */.ssh | */.ssh/* | */.gnupg | */.gnupg/* | */.config | */.config/* | */.aws | */.aws/* | */.azure | */.azure/* | */.docker | */.docker/* | */.kube | */.kube/* | */.claude | */.claude/* | */.codex | */.codex/* | /users/*/library | /users/*/library/*) echo "it may hold keys or settings of yours"; return ;;
    */.sagebrush-host | */.sagebrush-host/* | */.sagebrush-host-*) echo "Sagebrush keeps this computer's key and chats there"; return ;;
    /home/*/bin | /users/*/bin | */.local | */.local/*) echo "programs you run may lie in it"; return ;;
  esac
  for d in /home/ /users/ /var/home/ "/mnt/?/users/"; do
    case ${n#$d} in "$n") ;; */*) ;; *) echo "it's a whole home folder"; return ;; esac
  done
}
# (the same of one mounted under another name, by what lies in it)
looks() {
  if [ -e "$1/.ssh" ] || [ -e "$1/.bash_history" ] || [ -e "$1/.zsh_history" ]; then echo "it looks like a whole home folder"
  elif { [ -d "$1/etc" ] && [ -d "$1/usr" ]; } || { [ -d "$1/Windows" ] && [ -d "$1/Users" ]; }; then echo "it looks like the whole computer"; fi
}
# (where the computer's programs keep their sockets: a terminal's and an ssh agent's in /tmp, the desktop's in its runtime folder.
#  $1: a folder's name, or its place outside)
sockets() {
  n=$(printf %s "$1" | tr A-Z a-z)
  case ${n#/private} in
    /run/media/*/*) ;;
    /tmp | /tmp/.* | /tmp/tmux-* | /tmp/ssh-* | /tmp/com.apple.* | /var/folders | /var/folders/* | /dev/shm | /dev/shm/* | /run | /run/* | /var/run | /var/run/*) return 0 ;;
  esac
  return 1
}
# (why a folder isn't shared without a word, and which word. $1: its name in here; $2, $3: its place outside and its disk's kind)
judge() {
  # (/tmp and runtime folders mostly lie in memory; and by what lies in it)
  if sockets "$1" || sockets "${2-}" || [ "${3-}" = tmpfs ] || [ -d "$1/.X11-unix" ] || [ -n "$(find "$1/" -maxdepth 1 -name 'tmux-[0-9]*' 2>/dev/null | head -n 1)" ]; then
    [ "${SB_RIGHTS-}" = any ] || { echo "programs that run on this computer keep their sockets there, a terminal's or an ssh agent's, and agents could use them. Choose another folder, or add -e SB_RIGHTS=any: agents may then reach everything on this computer."; return; }
  fi
  w=$(why_not "$1"); [ -n "$w" ] || w=$(why_not "${2-}"); [ -n "$w" ] || w=$(looks "$1")
  [ -z "$w" ] || [ "${SB_FOLDERS-}" = any ] || echo "$w. Choose a folder in it, or add -e SB_FOLDERS=any to share it all the same."
}
# (this computer's own addresses, as the line names them: a container can't learn them. A line each: "is" and a whole IPv4 address, or "not" and
#  the start of anything else. An address of IPv6 isn't mentioned, as all of that is closed)
named() {
  printf '%s' "$1" | tr -s '[:space:]' '\n' | LC_ALL=C awk -v o='(25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9]?[0-9])' '
    BEGIN { four = "^" o "[.]" o "[.]" o "[.]" o "$" }
    $0 == "" || had[$0]++ { next }
    $0 ~ four { print "is " $0; next }
    /^[0-9A-Fa-f.]*:[0-9A-Fa-f.:]*:[0-9A-Fa-f.:]*(%[0-9A-Za-z]+)?$/ { next }
    { gsub(/[^!-~]/, "?"); print "not " substr($0, 1, 40) }'
}
# (those that are no private network's, nor others that are closed anyway)
public() {
  while IFS= read -r a; do
    case $a in 0.* | 10.* | 127.* | 169.254.* | 192.168.* | 192.0.0.* | 168.63.129.16 | 172.1[6-9].* | 172.2[0-9].* | 172.3[01].* | 100.6[4-9].* | 100.[7-9][0-9].* | 100.1[01][0-9].* | 100.12[0-7].* | 198.1[89].* | 22[4-9].* | 23[0-9].* | 24[0-9].* | 25[0-5].* | '') ;; *) echo "$a" ;; esac
  done
}
# (is $2, of a disk of the kind $1, no disk at all, but the kernel's own view of this computer: its processes, devices, settings? These by their
#  names; and a kind that isn't named here by having no size, which disks have. What others serve may not say its size)
KERNELS='proc|sysfs|devtmpfs|devpts|cgroup|cgroup2|debugfs|tracefs|securityfs|configfs|mqueue|nsfs|efivarfs|bpf|pstore|binfmt_misc|fusectl|hugetlbfs|selinuxfs'
kernels() {
  case "|$KERNELS|" in *"|$1|"*) return 0 ;; esac
  case $1 in
    tmpfs | fuse* | 9p | virtiofs | fakeowner) return 1 ;;
  esac
  [ "$(stat -f -c %b "$2" 2>/dev/null)" = 0 ]
}
if [ "${1-}" = check-kind ]; then ! kernels "$2" "$3" || echo "the kernel's"; exit; fi
if [ "${1-}" = check-addresses ]; then named "$2"; named "$2" | sed -n 's/^is //p' | public | sed 's/^/public /'; exit; fi
if [ "${1-}" = check-folder ]; then w=$(judge "$2" "${3-}" "${4-}"); [ -n "$w" ] || ! ours "$2" || w="this image needs its own there"; printf '%s' "$w"; exit; fi
MI=/proc/self/mountinfo
# What the kernel's record of mounts says of what's mounted at $1: the kind of its disk, that disk's name, ro or rw, and its place on the
# disk, which for a folder of the computer is mostly its place there (with what Docker on a Mac, or btrfs, puts before it left out).
mount_of() {
  awk -v f="$(printf %s "$1" | sed 's/ /\\\\040/g')" '$5 == f { for (i = 7; i < NF && $i != "-"; i++); p = $4; gsub(/\\040/, " ", p); l = $(i + 1) " " $(i + 2) " " substr($6, 1, 2) " " p } END { print l }' "$MI" |
    sed -E 's#^([^ ]* [^ ]* [^ ]* )(/run/host_mark|/host_mnt|/@rootfs|/@)(/|$)#\1/#; s#^([^ ]* [^ ]* [^ ]* )/@home#\1/home#; s#^([^ ]* [^ ]* [^ ]* )//#\1/#'
}

# What's mounted beside Docker's own and the two volumes, a line each: its name in here, its disk's number, its place on that, its kind. Docker's own
# are told by name and kind, as the computer's may lie under the same names: /proc is this container's ($OWN, looked at below), and what
# Docker lays over parts of it is read only and the same one, or an empty one; /dev is in memory; its pts are this container's, where
# anybody may open ptmx (the computer's say ptmxmode=000), its shm is called shm; /sys and the control groups are read only. And three files
# in /etc, from Docker's folder for this container; and --init's.
# One can't be told apart: the computer's own message queues, mounted at /dev/mqueue, look like the container's. They're neither refused
# nor named there; under any other name they are.
OWN=1
listed() {
  awk -v own="$OWN" '
    { for (i = 7; i < NF && $i != "-"; i++); kind = $(i + 1); ro = $6 ~ /^ro(,|$)/; mask = $4 == "/null" && kind ~ /^(dev)?tmpfs$/ || kind == "tmpfs" && ro && $4 == "/" }
    $5 ~ /^\/(home\/agent|var\/lib\/sagebrush)?$/ { next }
    $5 ~ /^\/etc\/(resolv\.conf|hostname|hosts)$/ && $4 ~ /\/containers\/[0-9a-f]+\/(resolv\.conf|hostname|hosts)$/ { next }
    $5 ~ /^\/(usr\/)?sbin\/docker-init$/ && ro { next }
    $5 == "/proc" && kind == "proc" && $4 == "/" { proc = $3; if (own) next }
    $5 ~ /^\/proc\// && (kind == "proc" && ro && $3 == proc || mask) { next }
    $5 == "/dev" && kind == "tmpfs" && $4 == "/" { next }
    $5 ~ /^\/dev\/(pts|console)$/ && kind == "devpts" && $(i + 3) ~ /(^|,)ptmxmode=0*666(,|$)/ { next }
    $5 == "/dev/mqueue" && kind == "mqueue" { next }
    $5 == "/dev/shm" && kind == "tmpfs" && $(i + 2) == "shm" { next }
    $5 ~ /^\/sys(\/|$)/ && (kind ~ /^(sysfs|cgroup2?)$/ && ro || mask) { next }
    { print $5, $3, $4, kind }' "$MI"
}
# The same without what lies below one of the kernel's own: that came along with it (the computer's /proc has others in it), and the outer one
# is refused, or named, for itself. Of two at one name the last counts, as it lies on top.
apart() {
  listed | awk -v kernels="^($KERNELS)\$" '
    { line[NR] = $0; name[NR] = $1; kind[$1] = $4 }
    END { for (i = 1; i <= NR; i++) { along = 0; for (n in kind) if (kind[n] ~ kernels && index(name[i], n "/") == 1) along = 1; if (!along) print line[i] } }'
}
# Why what's mounted can't be so, whatever the words, or nothing. By the record alone.
mounts() {
  # (the two volumes are given to `agent` whole: so never a folder of the computer)
  for v in /home/agent /var/lib/sagebrush; do
    awk -v p="$v" '$5 == p && $4 !~ /\/volumes\/[^\/]+\/_data$/ { n = 1 } END { exit n }' "$MI" || {
      echo "A folder of this computer is mounted at $v, which has to be a volume of Docker's: -v sagebrush-home:/home/agent -v sagebrush-own:/var/lib/sagebrush. Nothing in that folder was changed. Share a folder of yours under its own name, with --mount."; return; }
  done
  # (nor is anything mounted within them, be it a folder, a file or a socket)
  w=$(listed | awk '$1 ~ /^\/(home\/agent|var\/lib\/sagebrush)\// { print $1; exit }' | sed 's/\\040/ /g')
  [ -z "$w" ] || { echo "$w lies in a folder that this image needs itself: share yours under another name, dst=/shared/... for example, and agents can make a link to it in their home folder."; return; }
  # (a space is \040 there; no other odd character)
  ! listed | awk '{ print $1 }' | sed 's/\\040//g' | grep -q '\\' || { echo "A folder with a tab, a line's end or a backslash in its name can't be shared yet. That's missing on our side."; return; }
  # (folders lie beside each other, never one in another, whatever the words: by their names in here, and by their places on the
  #  same disk, as the two may differ. Big and small letters count as the same, as on most Macs)
  apart | awk '
    # (/proc, /dev and /sys aside, where the computer'"'"'s come with others in them: each of those is refused or named for itself)
    function within(a, b) { a = tolower(a); b = tolower(b); return a != b && (b == "/" || index(a, b "/") == 1) }
    { name[NR] = $1; disk[NR] = $2; place[NR] = $3 }
    END {
      for (i = 1; i <= NR; i++) for (j = 1; j <= NR; j++) if (i != j && name[i] != name[j] && (name[j] !~ /^\/(proc|dev|sys)(\/|$)/ && within(name[i], name[j]) || (disk[i] == disk[j] && within(place[i], place[j])))) {
        print name[i] " lies in " name[j] ", which you share already: leave out the inner one." (disk[i] == disk[j] ? "" : " (If you named only one of them, a disk of its own is mounted in there. That can\047t be shared yet.)"); exit
      }
    }' | sed 's/\\040/ /g'
}
# Why $1, which agents may write in, can't be shared with sudo on, or nothing: a program in it that has its owner's rights already. Root in
# here could change what it does, and it keeps them.
bits() {
  w=$({ find "$1" -ignore_readdir_race -xdev -type f -perm /6000 2>&3 | head -n 1; } 3>"$2")
  if [ -n "$w" ]; then echo "$w runs with its owner's rights (setuid or setgid), and agents with sudo could change what it does. Take it out, or share $1 to be read only: ,readonly after dst=..."
  elif [ -s "$2" ]; then echo "Couldn't look through all of $1 for programs that run with their owner's rights, which agents with sudo could change ($(head -n 1 "$2")). Share it to be read only: ,readonly after dst=..."; fi
}
case ${1-} in
  check-mounts) MI=$2; mounts; exit ;;
  check-listed) MI=$2 OWN=${3-1}; apart | awk '{ print $1 }'; exit ;;
  check-bits) bits "$2" "$3"; exit ;;
esac

# ---- 1. what this container was given
[ "$(id -u)" = 0 ] || { say "NOT STARTED. This image starts as root and gives that up by itself: leave out --user."; sleep 20; exit 1; }
install -d -m 755 "$R"
rm -f "$R/refused" "$R/container.json"
case ${SB_NETWORK:=closed} in open | closed) ;; *) refuse "SB_NETWORK is open or closed, not $SB_NETWORK." ;; esac
case ${SB_FOLDERS:=chosen} in any | chosen) ;; *) refuse "SB_FOLDERS is any, or left out, not $SB_FOLDERS." ;; esac
case ${SB_RIGHTS:=few} in any | few) ;; *) refuse "SB_RIGHTS is any, or left out, not $SB_RIGHTS." ;; esac
case ${SB_SUDO:=off} in on | off) ;; *) refuse "SB_SUDO is on, or left out, not $SB_SUDO." ;; esac
read -r a b c </proc/self/uid_map
[ "$a $b $c" = "0 0 4294967295" ] || refuse "Docker without root (rootless), Podman without root and userns-remap don't work with this image yet: it can't tell there whose the folders are. That's missing on our side."
groups=''
if [ "$SB_RIGHTS" = few ]; then
  may="To allow it, add -e SB_RIGHTS=any: agents may then reach everything on this computer."
  # (--init puts a small program of Docker's first, which is fine)
  [ "$$" = 1 ] || case $(cat /proc/1/comm) in docker-init | podman-init | catatonit | tini) ;; *) refuse "It sees the computer's own processes (--pid). $may" ;; esac
  # (Docker's own fourteen capabilities, and NET_ADMIN; and its list of system calls)
  has=$(sed -n 's/^CapBnd:[[:space:]]*//p' /proc/self/status)
  [ $((0x$has & ~0xa80435fb)) = 0 ] && grep -q '^Seccomp:[[:space:]]*2' /proc/self/status || refuse "It was given more rights than it needs (--privileged, --cap-add or --security-opt). $may"
  extra=$(ls /dev | grep -vxE 'console|core|fd|full|mqueue|null|ptmx|pts|random|shm|stderr|stdin|stdout|tty|urandom|zero' | head -n 1)
  [ -z "$extra" ] || refuse "It was given a device of the computer, /dev/$extra. $may"
  # (Docker's own piece of memory there is called shm; the computer's isn't)
  case $(mount_of /dev/shm) in '' | 'tmpfs shm '*) ;; *) refuse "It shares the memory of the computer's own programs (--ipc host, or /dev/shm mounted). $may" ;; esac
fi
if [ "$SB_SUDO" = on ]; then
  grep -q '^NoNewPrivs:[[:space:]]*0' /proc/self/status || refuse "With -e SB_SUDO=on, take --security-opt no-new-privileges out of the line: with it, sudo can't work."
  # (MKNOD, SETFCAP, FSETID: taken from the whole container, so that docker exec hasn't got them either)
  [ "$SB_RIGHTS" = any ] || [ $((0x$has & 0x88000010)) = 0 ] || refuse "With -e SB_SUDO=on, add --cap-drop MKNOD --cap-drop SETFCAP --cap-drop FSETID: root in here doesn't need them, and could leave devices and programs with rights of their own in your folders."
  # (set from in here it would need SYS_ADMIN; set by Docker it holds for docker exec too, and nobody in here takes it off)
  : >"$R/try"
  [ "$SB_RIGHTS" = any ] || ! chmod 4755 "$R/try" 2>/dev/null || refuse "With -e SB_SUDO=on, begin the line with docker run --rm IMAGE sudo-calls | and add --security-opt seccomp=/dev/stdin: without that, a program left in your folders could give whoever runs it all rights on this computer."
  rm -f "$R/try"
fi
if [ "$SB_NETWORK" = closed ]; then
  may="To allow it, add -e SB_NETWORK=open: agents then reach this computer's own services and your home network."
  # (the computer's own network has its card, or Docker's bridge; one of its own has neither, and nobody listens in it yet but
  #  Docker's name server at 127.0.0.11. It's looked at before any rule is made: rules in the computer's would be its own)
  for i in /sys/class/net/*; do
    [ ! -e "$i/device" ] && [ ! -d "$i/bridge" ] || refuse "It has the computer's own network (--network host), or the computer's own /sys, which shows that network. $may"
  done
  [ -z "$(awk '$4 == "0A" && $2 !~ /^0B00007F:/' /proc/net/tcp /proc/net/tcp6 2>/dev/null)" ] || refuse "It shares a network where programs listen already (--network). $may"
fi
# (is /proc this container's? Then this program has the same number there as in here. The computer's knows it by another)
read -r n _ </proc/self/stat && [ "$n" = "$$" ] || OWN=''
w=$(mounts)
[ -z "$w" ] || refuse "$w"
mounted=$(apart | awk '!had[$1]++ { print $1 }' | sed 's/\\040/ /g')
NL='
'
folders='' others='' owner='' first='' all='' ro='' places='' yours='' ro_owner=''
unchanged() {
  [ "$SB_SUDO" = on ] && [ "$rw" != ro ] && [ "$SB_RIGHTS" != any ] || return 0
  [ ! -d "$1" ] || say "Looking through $1 for programs that run with their owner's rights. In a folder with very many files this takes a while."
  w=$(bits "$1" "$R/find")
  [ -z "$w" ] || refuse "$w"
}
while IFS= read -r f; do
  [ -n "$f" ] || continue
  m=$(mount_of "$f") kind=${m%% *}
  m=${m#* * } rw=${m%% *} place=${m#* }
  # (a name that isn't the end of its place, nor the same, is said with its place: src= and dst= differ, or a link led elsewhere)
  # (the kernel's, and what lies in memory, have no place on the disk)
  k=''
  ! kernels "$kind" "$f" || k=1
  case $k$kind$place:$f in 1* | tmpfs/:* | *:*"$place") ;; *) places="$places${places:+$NL}$f	$place" ;; esac
  case $f in /dev | /dev/* | /proc | /proc/* | /sys | /sys/*)
    [ "$SB_RIGHTS" = any ] || refuse "Something of this computer's is mounted at $f, among the container's own. To allow it, add -e SB_RIGHTS=any: agents may then reach everything on this computer."
    others="$others${others:+$NL}$f"; continue ;;
  esac
  # (the kernel's own view of the computer, under whatever name)
  if [ -n "$k" ]; then
    [ "$SB_RIGHTS" = any ] || refuse "$f shows this computer's own processes, devices or settings ($kind). To allow it, add -e SB_RIGHTS=any: agents may then reach everything on this computer."
    # (no folder of the person's: nobody's number is taken from it, and nothing is tried in it)
    others="$others${others:+$NL}$f"; continue
  fi
  if [ -S "$f" ]; then
    # (Docker's own answers as Docker does, whatever it's called in here)
    if curl -s -m 5 --unix-socket "$f" http://docker/version 2>/dev/null | grep -q '"ApiVersion"'; then
      all=1 what="$f is Docker's socket. Whoever has that has all rights on this computer: every file, every program. To give agents that"
    else what="$f is a socket, which leads to a program of this computer's. To let agents use it"; fi
    [ "$SB_RIGHTS" = any ] || refuse "$what, add -e SB_RIGHTS=any."
    groups="$groups$(stat -c %g "$f"),"
  elif [ ! -d "$f" ]; then
    case $f in /etc/passwd | /etc/group | /opt/sagebrush-host*) refuse "$f is this image's own: it can't work with another one." ;; esac
    [ "$SB_FOLDERS" = any ] || [ "$SB_RIGHTS" = any ] || refuse "$f is a single file, not a folder. To allow it, add -e SB_FOLDERS=any."
    [ "$rw" = ro ] || ! ours "$f" || refuse "$f lies where this image keeps its own: share the file to be read only (,readonly), or under another name (the part after dst=)."
    unchanged "$f"
  else
    w=$(judge "$f" "$place" "$kind")
    [ -z "$w" ] || refuse "$f isn't shared like that: $w"
    ! ours "$f" || refuse "$f is a folder this image needs itself: share yours under another name (the part after dst=), dst=/data for example."
    folders="$folders${folders:+$NL}$f"
    [ "$rw" != ro ] || ro="$ro${ro:+$NL}$f"
    # (with SB_FOLDERS=any: one whose files the person's own shell and programs read or run)
    if [ "$rw" != ro ] && [ -n "$(why_not "$f")$(why_not "$place")$(looks "$f")" ]; then yours="$yours${yours:+$NL}$f"; fi
    unchanged "$f"
    # ---- whose the folders are. (A Mac shows them as somebody else's than they are: so what counts is writing in them, below)
    o=$(stat -c %u:%g "$f")
    # (one that's only read doesn't have to be theirs: its owner counts where there's no other)
    if [ "$rw" = ro ]; then [ "${o%%:*}" = 0 ] || ro_owner=${ro_owner:-$o}
    elif [ "${o%%:*}" != 0 ]; then
      [ -n "$owner" ] || { owner=$o first=$f; }
      [ "${o%%:*}" = "${owner%%:*}" ] || refuse "$first and $f belong to different users of the computer. That doesn't work yet: share folders of one of them."
    fi
    continue
  fi
  others="$others${others:+$NL}$f"
done <<X
$mounted
X
# (a device given by itself is for the agents: its group. Not all of --privileged's, the disks among them)
if [ "$SB_RIGHTS" = any ] && ! [ -e /dev/kmsg ]; then
  for d in /dev/*; do [ ! -c "$d" ] || case ${d##*/} in console | full | null | ptmx | random | tty | urandom | zero) ;; *) groups="$groups$(stat -c %g "$d")," ;; esac; done
fi

# ---- 2. the network
NEAR="0.0.0.0/8 10.0.0.0/8 100.64.0.0/10 127.0.0.0/8 168.63.129.16 169.254.0.0/16 172.16.0.0/12 192.0.0.0/24 192.168.0.0/16 198.18.0.0/15"
own='' not_taken=''
if [ "$SB_NETWORK" = closed ]; then
  given=$(named "${SB_ADDRESSES-}")
  own=$(printf '%s\n' "$given" | sed -n 's/^is //p') not_taken=$(printf '%s\n' "$given" | sed -n 's/^not //p')
  # (the name servers: resolv.conf's, and those Docker's own one asks from in here)
  names=$(sed -nE 's/^nameserver[[:space:]]+([0-9]+(\.[0-9]+){3})[[:space:]]*$/\1/p; s/^# ExtServers: \[(.*)\]$/\1/p' /etc/resolv.conf | grep -oE '[0-9]+(\.[0-9]+){3}' | sort -u || :)
  {
    echo "table inet sagebrush {"
    echo "  chain out {"
    echo "    type filter hook output priority 0; policy drop;"
    echo '    oifname "lo" accept'
    echo "    meta nfproto ipv6 reject with icmpx admin-prohibited"
    for s in $names; do echo "    ip daddr $s udp dport 53 accept"; echo "    ip daddr $s tcp dport 53 accept"; done
    for r in $NEAR; do echo "    ip daddr $r reject with icmpx admin-prohibited"; done
    echo "    ip daddr 224.0.0.0/3 reject with icmpx admin-prohibited"
    for a in $own; do echo "    ip daddr $a reject with icmpx admin-prohibited"; done
    echo "    accept"
    echo "  }"
    echo "  chain in {"
    echo "    type filter hook input priority 0; policy drop;"
    echo '    iifname "lo" accept'
    echo "    ct state established,related accept"
    echo "  }"
    echo "}"
  } >"$R/nft"
  # (again after a restart: the container's network is a new one then, but never two tables)
  nft delete table inet sagebrush 2>/dev/null || :
  nft -f "$R/nft" 2>"$R/nft.err" || refuse "The network couldn't be closed, and nothing on this computer was changed ($(head -n 1 "$R/nft.err")). Closing it needs --cap-add NET_ADMIN, and a Linux with nftables. With -e SB_NETWORK=open it starts without that: agents then reach this computer's own services and your home network."
  # (read back: every rule is there, and what isn't named is dropped)
  is=$(nft list table inet sagebrush)
  for r in $NEAR 224.0.0.0/3; do printf '%s\n' "$is" | grep -qE "ip daddr $r .*reject" || refuse "The network isn't closed: the rule for $r isn't there."; done
  for a in $own; do printf '%s\n' "$is" | grep -qF "ip daddr $a reject" || refuse "The network isn't closed: the rule for $a isn't there."; done
  printf '%s\n' "$is" | grep -q 'nfproto ipv6 .*reject' && [ "$(printf '%s\n' "$is" | grep -c 'policy drop')" = 2 ] || refuse "The network isn't closed: a rule isn't there."
fi

# ---- 3. the ordinary user's number
owner=${owner:-${ro_owner:-1000:1000}}
uid=${owner%%:*} gid=${owner##*:}
sed -i "s/^agent:x:[0-9]*:/agent:x:$gid:/" /etc/group
sed -i "s/^agent:x:[0-9]*:[0-9]*:/agent:x:$uid:$gid:/" /etc/passwd
# (the volumes, when they're another number's: only in them, never through a link, nor in a folder mounted further in)
for v in /home/agent /var/lib/sagebrush; do
  from=$(stat -c %u "$v")
  [ "$from" = "$uid" ] || { [ "$from" != 0 ] || [ -z "$(ls -A "$v")" ] || refuse "$v belongs to root: that volume isn't one Sagebrush made."; find "$v" -xdev -uid "$from" -exec chown -h "$uid:$gid" {} +; }
done
if [ -n "$groups" ]; then groups="--groups=${groups%,}"; else groups=--clear-groups; fi
become() { setpriv --reuid "$uid" --regid "$gid" "$groups" --inh-caps=-all --ambient-caps=-all --bounding-set=-all --no-new-privs "$@"; }
while IFS= read -r f; do
  [ -n "$f" ] || continue
  # (one shared to be read only stays so)
  ! printf '%s\n' "$ro" | grep -qxF -- "$f" || continue
  become sh -c ': >"$1" && rm "$1"' sh "$f/.sagebrush-may-write-$$" 2>/dev/null ||
    refuse "Agents couldn't write in $f, which belongs to $(stat -c %U "$f" | sed 's/^UNKNOWN$/another user/'). They never run as root here. Nothing in it was changed. Choose a folder that is yours on the computer, or share this one to be read only: ,readonly after dst=..."
done <<X
$folders
X

# ---- 4. what is open, and the ordinary user for good
list() { [ -z "$1" ] || printf '%s\n' "$1"; }
# (this container's number: from Docker's own line for /etc/hostname alone)
id=$(awk '$5 == "/etc/hostname" { print $4 }' /proc/self/mountinfo | sed -nE 's#^.*/containers/([0-9a-f]{12})[0-9a-f]{52}/hostname$#\1#p' | tail -n 1)
jq -n --arg n "$SB_NETWORK" --arg f "$SB_FOLDERS" --arg r "$SB_RIGHTS" --arg all "$all" --arg sudo "$SB_SUDO" --arg folders "$(list "$folders")" --arg others "$(list "$others")" --arg ro "$(list "$ro")" --arg id "$id" --arg places "$(list "$places")" --arg yours "$(list "$yours")" --arg own "$own" --arg public "$(list "$own" | public)" --arg not_taken "$not_taken" \
  'def lines: split("\n") | map(select(. != ""));
  {v: 1, network: $n, any_folders: ($f == "any"), any_rights: ($r == "any"), all_rights: ($all == "1"), sudo: ($sudo == "on"), folders: ($folders | lines), read_only: ($ro | lines), others: ($others | lines), places: ($places | lines | map(split("\t") | {(.[0]): .[1]}) | add // {}), yours: ($yours | lines), addresses: ($own | lines), public: ($public | lines), not_taken: ($not_taken | lines), container: $id}' >"$R/container.new" && mv "$R/container.new" "$R/container.json"
list "$(jq -r -f /opt/sagebrush-host/open.jq "$R/container.json")" | while IFS= read -r l; do say "$l"; done
export HOME=/home/agent USER=agent LOGNAME=agent SHELL=/bin/bash PATH=/home/agent/.local/bin:/usr/local/bin:/usr/bin:/bin SB_HOST_CONTAINER=1
# (with sudo, root in here has what apt needs and no more; without, nobody is root again)
bound=-all nnp=--no-new-privs
if [ "$SB_SUDO" = on ]; then
  rm -f /usr/local/bin/sudo /usr/local/bin/apt /usr/local/bin/apt-get /usr/local/bin/aptitude
  (umask 337; echo 'agent ALL=(ALL:ALL) NOPASSWD: ALL' >/etc/sudoers.d/agent)
  bound=-all,+chown,+dac_override,+fowner,+kill,+setgid,+setuid nnp=''
fi
unset SB_FOLDERS SB_RIGHTS SB_SUDO SB_ADDRESSES
cd /home/agent
exec /usr/bin/setpriv --reuid "$uid" --regid "$gid" "$groups" --inh-caps=-all --ambient-caps=-all --bounding-set="$bound" $nnp \
  /usr/bin/tini -s -- /opt/sagebrush-host/entrypoint.sh "$@"
