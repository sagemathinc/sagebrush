# Sage's driver, the oracle and reference timings (Sage 10.10):
#   $SAGE drivers/sage.sage INPUTS_DIR OUT_JSON [ID ...]
# The problems, timing and output are in common.sage, shared with sagebrush.sage,
# so both systems answer exactly the same calls.
import os, sys
SYSTEM = "sage"
load(os.path.join(os.path.dirname(os.path.abspath(sys.argv[0])), "common.sage"))
main(sys.argv)
