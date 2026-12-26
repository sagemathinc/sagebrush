#!/bin/sh
# It ran `sagebrush remote`, which hosts have replaced.  Still served at https://get.sagebrush.space/remote.sh
# (release.yml), so that whoever runs an old command is told.
echo "sagebrush remote is gone: your own computers are hosts now; add one at https://sagebrush.space/agents/" >&2
exit 1
