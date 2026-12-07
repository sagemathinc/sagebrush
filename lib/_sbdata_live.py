"""Live data for Sagebrush's library modules (design-data-access r3.1 §1):
the closed operations by which Python asks the page for data fetched live.
They never take a URL, a header or a key; this module checks the parameters'
form only, and the page checks everything again.

- fred_series_observations: a FRED series with the reader's own key.  The
  page holds the key and attaches it after admission, so it never reaches
  Python.  With no page to ask (the command line, a page without shared
  memory, a board), every call is `unavailable`.
- seaborn_dataset: one of seaborn's example datasets, by name; the page (on
  the command line, the host) fetches it from seaborn's data repository.

Neither goes through urllib or _sbdata (the replay layer): live data is never
recorded or replayed."""

import json

ERRORS = ("no_key", "not_in_catalog", "rate_limited", "unavailable", "timeout", "interrupted", "not_found")


class LiveDataError(Exception):
    """The page's answer was one of ERRORS (never upstream text)."""

    def __init__(self, code):
        super().__init__(code)
        self.code = code


def fred_series_observations(params):
    """{"dates": [...], "values": [...]} for {"series_id", "observation_start"?,
    "observation_end"?}, from the page; LiveDataError otherwise, and
    KeyboardInterrupt for a Stop while it waited."""
    if type(params) is not dict:
        raise TypeError("fred_series_observations: the parameters must be a dict")
    return _ask("fred.series_observations", params)


def seaborn_dataset(name):
    """The text of seaborn's example dataset `name` (<name>.csv in seaborn's data repository), from the page;
    LiveDataError otherwise (not_found: no such dataset), and KeyboardInterrupt for a Stop while it waited."""
    if not isinstance(name, str):
        raise TypeError("seaborn_dataset: the name must be a str")
    # (a str subclass's text, as a plain str: json writes it as its characters)
    return _ask("seaborn.dataset", {"name": "".join((name,))})["text"]


def _ask(op, params):
    answer = __pyjs_host__("live_data", op, json.dumps(params, sort_keys=True))
    if answer is None:
        raise LiveDataError("unavailable")
    a = json.loads(answer)
    if "error" in a:
        if a["error"] == "interrupted":
            raise KeyboardInterrupt
        raise LiveDataError(a["error"] if a["error"] in ERRORS else "unavailable")
    return a["ok"]
