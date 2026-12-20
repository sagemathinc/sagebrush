"""SciPy datasets require the optional pooch downloader."""

__all__ = ["face", "ascent", "electrocardiogram", "download_all", "clear_cache"]


def _missing():
    raise ImportError("Missing optional dependency 'pooch' required for scipy.datasets module. "
                      "Please use pip or conda to install 'pooch'.")


def face(gray=False):
    """Load the raccoon face image."""
    _missing()


def ascent():
    """Load the ascent image."""
    _missing()


def electrocardiogram():
    """Load the electrocardiogram recording."""
    _missing()


def download_all(path=None):
    """Download the example datasets."""
    _missing()


def clear_cache(datasets=None):
    """Clear cached datasets."""
    _missing()

try:
    __import__("_not_yet").install(__name__)
except ImportError:
    pass
