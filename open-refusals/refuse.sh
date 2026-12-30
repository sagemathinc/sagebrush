#!/bin/bash
# [BODY=refuse|needs] refuse.sh CHECKOUT : how a host's open model takes a provider's refusals of reasoning; needs: a small context, and thoughts that must come back
export PATH="$HOME/.bun/bin:$PATH"; D=$(cd "$(dirname "$0")" && pwd); cd "$1" || exit 1; B=${BODY:-refuse}; T=host/test/test-openmodel.mjs; Z=host/test/zz-$B.mjs; L=$(grep -n '^await part("steers after failure"' $T | cut -d: -f1)
{ sed -n '1,29p' $T; echo 'mkdirSync(join(home, "work"), { recursive: true });'; sed -n "$(grep -n '^const seen = ' $T | cut -d: -f1),$((L-1))p" $T; cat $D/$B.body.mjs; } > $Z
python3 -I $D/think.py $Z; (ulimit -v 40000000; timeout 80 bun --smol $Z); rm $Z
