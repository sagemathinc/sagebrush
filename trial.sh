#!/bin/bash
[ "$GITHUB_ACTIONS" = true ] || { echo "only on a GitHub runner" >&2; exit 1; }
# Trials on a throw-away Mac, with made-up files in disk images of this script only. No sign-in, nothing sent anywhere, no sudo.
# It prints what the system answered. Nothing here passes or fails: the answers are what's wanted.
cd "$(dirname "$0")"; W=$(mktemp -d "$HOME/mac-trial.XXXXXX"); IMG=(); cleanup() { for m in "${IMG[@]}"; do hdiutil detach -force "$m" >/dev/null 2>&1; done; chmod -R u+w "$W"; rm -rf "$W"; }; trap cleanup EXIT
echo "## 0 this Mac"; sw_vers; uname -m; csrutil status
clang -o "$W/t" t.c 2>&1 | grep error; swiftc -o "$W/f" trash.swift 2>&1 | grep error; T=$W/t; F=$W/f
left() { df -k "$V" | awk 'END{print "   (free by df: " $4 " KB)"}'; }
# what works now: each on something of its own, so that one answer doesn't change the next
now() { echo "-- $1"; left
  echo "a new empty file: $( (: >"$V/new$2") 2>/dev/null && echo yes || echo no)"
  echo "4 KB more in a file: $( (head -c 4096 /dev/zero >>"$V/log") 2>/dev/null && echo yes || echo no)"
  echo "4 KB written over: $("$T" over "$V/over" 1 | tr '\n' ' ')"
  echo "a new folder: $(mkdir "$V/dir$2" 2>/dev/null && echo yes || echo no)"
  echo "$("$T" rename "$V/a$2" "$V/.moved-a$2") (a folder renamed in its place)"
  echo "$("$F" trash "$V/b$2") (another into the Trash)"
  echo "a tag on a third: $(xattr -w trial.tag 1 "$V/c$2" 2>/dev/null && echo yes || echo no)"; left; }
for size in 300m 3g; do
  echo; echo "## 1 a full disk of $size"; V=/Volumes/TRIAL$size
  hdiutil create -quiet -size $size -fs APFS -volname TRIAL$size "$W/$size.dmg" && hdiutil attach -quiet -nobrowse "$W/$size.dmg" || { echo "not made"; continue; }; IMG+=("$V")
  for n in 0 1 2 3 4 5; do for x in a b c; do mkdir "$V/$x$n"; echo "$n" >"$V/$x$n/x"; done; done; head -c 1048576 /dev/zero >"$V/over"; : >"$V/log"
  for mb in 1 4 16 64; do head -c $((mb * 1048576)) /dev/urandom >"$V/room$mb"; done; sync
  now "nothing filled yet" 0
  dd if=/dev/urandom of="$V/fill" bs=1m 2>/dev/null; for i in 1 2 3; do dd if=/dev/urandom of="$V/fill-$i" bs=512 2>/dev/null; sync; sleep 1; done
  now "full: nothing more goes in" 1
  n=1; for mb in 1 4 16 64; do n=$((n + 1)); rm "$V/room$mb"; echo "a file of $mb MB removed: exit $?"; [ $mb = 1 ] && now "at once after that" $n; sync; sleep 3; [ $mb != 1 ] && now "3 s after that" $n; done
done
echo; echo "## done"
