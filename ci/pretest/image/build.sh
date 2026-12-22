#!/usr/bin/env bash
# Bake a worker image, pretest-img-<yyyymmdd>-<sha8> in family pretest-img (pretest design §2 C1). Run by an admin with
# their own gcloud login: the controller's service account can use pretest-img-* images but never create one.
#
#     bash ci/pretest/image/build.sh <worker sha>          # a commit on master (or, for step 1, the worker PR's head)
#     DRY_RUN=1 bash ci/pretest/image/build.sh <sha>       # prints the gcloud calls only
#
# The builder VM is imgbuild-<sha8>, never pretest-* (the controller's rights reach every pretest-w-* name). It boots
# pretest-base in the controller's subnet with no service account and no external address, gets this directory's files
# through its instance metadata, runs bake.sh as its startup script, and reports through a guest attribute. The image is
# made from its stopped disk, and the builder is deleted whatever happened.
set -euo pipefail
umask 077

SHA="${1:-}"
[[ "$SHA" =~ ^[0-9a-f]{40}$ ]] || { echo "usage: build.sh <40-hex worker sha>" >&2; exit 2; }
PROJECT_ID="${PROJECT_ID:-sagebrush-pretest}"
ZONE="${ZONE:-us-central1-a}"
TYPE="${TYPE:-n2d-standard-16}"
DISK_GB="${DISK_GB:-100}"
BAKE_MINUTES="${BAKE_MINUTES:-90}"
DRY_RUN="${DRY_RUN:-0}"
HERE="$(cd "$(dirname "$0")" && pwd)"
SHORT="${SHA:0:8}"
VM="imgbuild-$SHORT"
IMAGE="pretest-img-$(date -u +%Y%m%d)-$SHORT"

g() { printf '  $ gcloud %s\n' "$*" >&2; [ "$DRY_RUN" = 1 ] || gcloud "$@"; }

# (the startup script: the files from metadata into /opt/pretest/src, then the bake; its outcome as a guest attribute)
LOADER="$(mktemp)"
trap 'rm -f "$LOADER"' EXIT
cat > "$LOADER" <<'L'
#!/bin/bash
MD=http://169.254.169.254/computeMetadata/v1/instance
H=(-fsS -H 'Metadata-Flavor: Google')
say() { printf '%s' "$1" | curl "${H[@]}" -X PUT --data-binary @- "$MD/guest-attributes/bake/status" >/dev/null || true; }
[ -e /etc/pretest-baked ] && exit 0
install -d -m 0755 /opt/pretest/src
for f in bake.sh boot.sh ssh-entry.py check-rules.sh build-check.sh rules.v4 rules.v6; do
  k="pretest-src-${f//./-}"
  curl "${H[@]}" "$MD/attributes/$k" > "/opt/pretest/src/$f" || { say "failed: $f"; exit 1; }
done
say running
if bash /opt/pretest/src/bake.sh > /var/log/pretest-bake.log 2>&1; then
  touch /etc/pretest-baked; rm -rf /opt/pretest/src; say "done"
else
  # (the log's last 60 lines as guest attributes bake/log-00 .. log-59, printable ASCII only (the security review N9), so build.sh can
  #  print them: nothing else of the builder's is readable from outside)
  # (the status first, so the failure is known whatever the writes below do; then the last 25 lines, each sent on stdin
  #  (--data-binary @-), never as an argument curl could read as @file)
  say "failed: bake.sh (its last lines are below; the whole log is /var/log/pretest-bake.log on the builder's disk)"
  i=0
  tail -n 25 /var/log/pretest-bake.log | LC_ALL=C tr -cd '\11\12\40-\176' | cut -c1-240 | while IFS= read -r line; do
    printf '%s' "${line:- }" | curl "${H[@]}" -X PUT --data-binary @- "$MD/guest-attributes/bake/log-$(printf %02d "$i")" >/dev/null || true
    i=$((i + 1))
  done
fi
L

files=""
for f in bake.sh boot.sh ssh-entry.py check-rules.sh build-check.sh rules.v4 rules.v6; do
  files+="pretest-src-${f//./-}=$HERE/$f,"
done

# (the builder boots ONE named base image, never the family: an image's family is chosen freely when it is made and IAM
#  conditions see only names, so an image made into family pretest-base under another name must never become the
#  builder's start; the security review's C1 on pretest-ops-setup.sh. The newest image in the family must be named pretest-base-*.
#  A read, so it runs in a dry run too)
BASE_IMAGE="$(gcloud compute images describe-from-family pretest-base --project="$PROJECT_ID" --format='value(name)' 2>/dev/null || true)"
[[ "$BASE_IMAGE" =~ ^pretest-base-[a-z0-9-]+$ ]] || { echo "STOP: the newest image in family pretest-base is '${BASE_IMAGE:-none}', not a pretest-base-* image" >&2; exit 1; }

# (on a failure before the image: the builder is deleted and its disk KEPT for a look, said loudly; it must be deleted
#  by hand after: gcloud compute disks delete imgbuild-<sha8>)
cleanup() {
  g compute instances delete "$VM" --zone="$ZONE" --project="$PROJECT_ID" --quiet || echo "STOP: couldn't delete the builder $VM: delete it by hand" >&2
  echo "NOTE: the builder's disk $VM is kept for a look; delete it after: gcloud compute disks delete $VM --zone=$ZONE --project=$PROJECT_ID" >&2
}
trap 'rm -f "$LOADER"; cleanup' EXIT

g compute instances create "$VM" --project="$PROJECT_ID" --zone="$ZONE" --machine-type="$TYPE" \
  --image="$BASE_IMAGE" --image-project="$PROJECT_ID" --boot-disk-size="${DISK_GB}GB" --boot-disk-type=pd-balanced \
  --no-boot-disk-auto-delete --network=pretest-net --subnet=pretest-controller --no-address --no-service-account --no-scopes \
  --shielded-secure-boot --shielded-vtpm --shielded-integrity-monitoring \
  --metadata=enable-guest-attributes=TRUE,enable-oslogin=FALSE,block-project-ssh-keys=TRUE,pretest-worker-sha="$SHA" \
  --metadata-from-file="startup-script=$LOADER,${files%,}" \
  --labels=owner=sagebrush,purpose=pretest-imgbuild

[ "$DRY_RUN" = 1 ] && { echo "(dry run: no wait, no image)"; trap 'rm -f "$LOADER"' EXIT; exit 0; }
end=$((SECONDS + BAKE_MINUTES * 60))
status=""
while [ $SECONDS -lt $end ]; do
  sleep 30
  status="$(gcloud compute instances get-guest-attributes "$VM" --zone="$ZONE" --project="$PROJECT_ID" \
    --query-path=bake/status --format='value(value)' 2>/dev/null || true)"
  case "$status" in "done"|failed*) break;; esac
done
if [ "$status" != "done" ]; then
  echo "STOP: the bake didn't finish: '${status:-no status}'." >&2
  echo "---- the bake log's last lines (from the builder's guest attributes):" >&2
  gcloud compute instances get-guest-attributes "$VM" --zone="$ZONE" --project="$PROJECT_ID" --query-path=bake/ \
    --format='value(key,value)' 2>/dev/null | grep '^log-' | sort | cut -f2- | LC_ALL=C tr -cd '\11\12\40-\176' >&2 || true
  echo "----" >&2
  exit 1
fi

g compute instances stop "$VM" --zone="$ZONE" --project="$PROJECT_ID" --quiet
g compute images create "$IMAGE" --project="$PROJECT_ID" --family=pretest-img --source-disk="$VM" --source-disk-zone="$ZONE" \
  --labels=owner=sagebrush,worker-sha="$SHA" --description="pretest worker image, bake.sh at worker sha $SHA"
# (the image made: the builder goes with its boot disk, and a failure here fails the build, never hidden: a disk left
#  behind is a cost someone must see)
trap 'rm -f "$LOADER"' EXIT
g compute instances delete "$VM" --zone="$ZONE" --project="$PROJECT_ID" --delete-disks=boot --quiet
echo "image: $IMAGE (family pretest-img)"
