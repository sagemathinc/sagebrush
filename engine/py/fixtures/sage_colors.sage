# Prints, as JSON, every named color Sage reports: its bytes (html_color) and its three numbers (rgb).
# Run in Sage: sage sage_colors.sage > sage_colors.json
import json
from sage.version import version
names = sorted(colors)
print(json.dumps({
    "source": {
        "sage": str(version),
        "program": "sage_colors.sage",
        "command": "sage sage_colors.sage > sage_colors.json"},
    "colors": {n: str(colors[n].html_color()) for n in names},
    "rgb": {n: [float(t) for t in colors[n].rgb()] for n in names},
}, indent=int(1)))
