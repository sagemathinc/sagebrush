"""`import sage` in Python mode, where there is no such package: the error says where Sage's names are.  In Sage mode the
package is _sage_shim's, and this file isn't read.  Not in the Python package, where it would hide a real Sage
(scripts/sync-python-package.sh)."""
_WORDS = ("No module named 'sage' in Python mode. Sage's names and syntax are in Sage mode: run the file with "
          "`sagebrush --sage FILE.py`, or name it FILE.sage; a command with `sagebrush --sage -c '...'`")
raise ModuleNotFoundError(_WORDS, name="sage")
