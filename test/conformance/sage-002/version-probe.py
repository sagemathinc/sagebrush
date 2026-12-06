from sage.version import version
import json, platform, sys
print(json.dumps(dict(version=version, platform=platform.platform(), python=sys.version), sort_keys=True))
