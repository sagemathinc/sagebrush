__doc__ = """Total variation denoising: signals and pictures without noise that keep their edges.

    from sagebrush.signal import denoise_tv
    x, moved = denoise_tv([1.0, 2.0, 9.0, 8.0], 1.0)     # [2, 2, 8, 8]

    denoise_tv            the exact minimizer for signals, pictures and volumes, and how far the data was rounded
    denoise_tv_isotropic  for pictures, with lengths of gradients, to a proved bound
    denoise_tv_path       at which weights the pieces of a signal join

Filters and spectra are in scipy.signal.

Each is also in `sagebrush` itself: sagebrush.denoise_tv.  Each has its own help, help(sagebrush.signal.denoise_tv).
"""

from _sagebrush_homes import subject as _subject

# (a function comes from its file in lib/_packs, and its kernel, at the first use)
__all__, __getattr__, __dir__ = _subject("sagebrush.signal")
