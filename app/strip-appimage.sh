#!/bin/sh
# Remove GTK's TIFF image loader, and so libtiff and libjbig (GPL-2+), from
# the AppImage that tauri builds: the app never loads TIFF images, and
# JBIG-KIT's license is not one the desktop app takes on (the systematic
# review's DIST-F1, SR-0158; William's decision, Oct 10 2026).  Fails if
# anything left in the image still needs either library.
# The runtime (the program at the head of an AppImage) is the pinned file
# APPIMAGE_RUNTIME, never one that a tool downloaded: checked in the image
# given, and in the one written.
#   APPIMAGE_RUNTIME=FILE sh app/strip-appimage.sh app/src-tauri/target/release/bundle/appimage/X.AppImage
set -eu
img=$(realpath "$1")
runtime=$(realpath "${APPIMAGE_RUNTIME:?the pinned runtime file}")
# an image is the runtime, then a squashfs ("hsqs"); appimagetool changes only
# the 16 bytes of the runtime's .digest_md5 section
size=$(wc -c < "$runtime")
digest=$(readelf -SW "$runtime" | sed -n 's/^.*\] \.digest_md5  *PROGBITS  *[0-9a-f]*  *\([0-9a-f]*\) 000010 .*$/\1/p')
[ -n "$digest" ] || { echo "FAIL: no 16-byte .digest_md5 section in $runtime" >&2; exit 1; }
has_runtime() {
  head=$(mktemp)
  head -c "$size" "$1" > "$head"
  dd if="$runtime" of="$head" bs=1 skip=$((0x$digest)) seek=$((0x$digest)) count=16 conv=notrunc 2> /dev/null
  cmp "$head" "$runtime" && [ "$(tail -c +$((size + 1)) "$1" | head -c 4)" = hsqs ] ||
    { echo "FAIL: the runtime of $1 is not the pinned one ($2)" >&2; exit 1; }
  rm "$head"
}
has_runtime "$img" "as built: was LDAI_RUNTIME_FILE set for the build?"
work=$(mktemp -d)
cd "$work"
"$img" --appimage-extract >/dev/null
root=squashfs-root
find "$root" -name 'libpixbufloader-tiff.so' -print -delete
find "$root" \( -name 'libtiff.so*' -o -name 'libjbig.so*' \) -print -delete
rm -rf "$root"/usr/share/doc/libtiff* "$root"/usr/share/doc/libjbig*
# the loaders cache: drop the TIFF loader's block (a quoted path line, then
# its description lines, up to a blank line)
find "$root" -name loaders.cache | while read -r c; do
  python3 - "$c" <<'EOF'
import sys
path = sys.argv[1]
blocks = open(path).read().split("\n\n")
kept = [b for b in blocks if "libpixbufloader-tiff.so" not in b]
open(path, "w").write("\n\n".join(kept))
print(path, len(blocks) - len(kept), "block(s) removed")
EOF
done
# nothing may still need them
left=$(find "$root" -type f -exec sh -c 'readelf -d "$1" 2>/dev/null | grep -E "NEEDED.*\[(libtiff|libjbig)" >/dev/null && echo "$1"' _ {} \; || true)
if [ -n "$left" ]; then
  echo "still needed by: $left" >&2
  exit 1
fi
if find "$root" -name 'libjbig*' -o -name 'libtiff*' | grep -q .; then
  echo "libtiff or libjbig still present" >&2
  exit 1
fi
tool=${APPIMAGETOOL:-appimagetool}
# Extracted AppDirs can inherit private modes; packaged files must be readable
# and directories/existing executables traversable by every user.
chmod -R a+rX "$root"
ARCH=x86_64 "$tool" --no-appstream --runtime-file "$runtime" "$root" "$img"
has_runtime "$img" "as stripped"
echo "stripped: $img"
