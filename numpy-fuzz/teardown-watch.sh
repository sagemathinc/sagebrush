#!/usr/bin/env bash
# Run in a separate session, with output redirected to a persistent log.
set -euo pipefail
vm=${1:?expected VM}
gcp=${2:?expected GCP_DIR}
minutes=${3:?expected MINUTES}
export LC_ALL=C
seconds=$(awk -v m="$minutes" 'BEGIN { if (m <= 0) exit 1; printf "%.9f", m * 60 }')
echo "armed $$ for $vm for $seconds seconds"
sleep "$seconds"
for attempt in 1 2 3; do
    echo "delete $vm attempt $attempt"
    if python3 -I "$gcp/sbvm.py" delete "$vm"; then
        echo "deleted $vm"
        exit 0
    fi
    if (( attempt < 3 )); then sleep 1; fi
done
echo "failed to delete $vm" >&2
exit 1
