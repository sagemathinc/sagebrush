# Sagebrush's driver (it runs as WebAssembly under node):
#   node build/cli/pyjs.cjs drivers/sagebrush.sage INPUTS_DIR OUT_JSON [ID ...]
# The problems, timing and output are in common.sage, shared with sage.sage.
import os, sys
SYSTEM = "sagebrush"
load(os.path.join(os.path.dirname(os.path.abspath(sys.argv[0])), "common.sage"))
main(sys.argv)
