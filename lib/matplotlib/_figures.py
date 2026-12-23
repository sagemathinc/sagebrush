"""pyplot's figures by number and label: figure(num=), close(num) and subplots(num=), the less common ways. Ported from
Matplotlib 3.11.1's pyplot (matplotlib License; NOTICE.md)."""
import warnings


def find(num, given):
    """(number, label, figure) for figure(num): the figure there is, or None with the number and the label of a new one
    (number None: the next). given: other properties given too, which a figure there is ignores, with a warning"""
    from matplotlib import pyplot as plt
    if isinstance(num, plt.Figure):
        if num not in plt._figs and given:
            raise ValueError("You cannot pass figure properties when calling figure() with an existing Figure instance")
        if num in plt._figs and given:
            _ignored(num._number)
        return None, None, num
    if given and num in plt.get_fignums():
        _ignored(num)
    label = ""
    if isinstance(num, str):
        label, labels = num, plt.get_figlabels()
        if label in labels:
            num = plt.get_fignums()[labels.index(label)]
        else:
            if label == "all":
                warnings.warn("close('all') closes all existing figures.", UserWarning, stacklevel=3)
            num = None
    else:
        num = int(num)
    return num, label, next((f for f in plt._figs if f._number == num), None)


def _ignored(num):
    warnings.warn("Ignoring specified arguments in this call because figure with num: %s already exists" % (num,),
                  UserWarning, stacklevel=4)


def close(fig):
    from matplotlib import pyplot as plt
    if isinstance(fig, str) and fig == "all":
        plt._figs.clear()
        return
    if isinstance(fig, str):
        labels = plt.get_figlabels()
        num = plt.get_fignums()[labels.index(fig)] if fig in labels else None
    elif isinstance(fig, int) and type(fig).__module__ != "numpy":  # (NumPy's integers are no int)
        num = fig
    elif hasattr(fig, "int"):
        num = fig.int  # (a UUID, which figure() converts too)
    else:
        raise TypeError("'fig' must be an instance of matplotlib.figure.Figure, int, str or None, not a %s"
                        % (type(fig).__name__ if type(fig).__module__ == "builtins" else
                           "%s.%s" % (type(fig).__module__, type(fig).__qualname__)))
    plt._figs[:] = [f for f in plt._figs if f._number != num]


def refuse_existing(num, name):
    from matplotlib import pyplot as plt
    if isinstance(num, plt.Figure):
        raise ValueError("num %r cannot be a FigureBase instance. plt.%s() is for creating new figures. To add to an "
                         "existing figure, use fig.%s() instead." % (num, name, name))
    if plt.fignum_exists(num):
        raise ValueError("Figure %r already exists. Use plt.figure(%r) to get it or plt.close(%r) to close it. "
                         "Alternatively, pass 'clear=True' to %s()." % (num, num, num, name))
