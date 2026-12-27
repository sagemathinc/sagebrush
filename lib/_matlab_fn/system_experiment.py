"""experimentNames, experimentResultNames, experimentResult, experimentTrial, runExperiment (R2026b).

An experiment is made and configured only in MATLAB's Experiment Manager app, and no page says how its project
stores the experiments and their results.  So these check what their pages say of the arguments, and that the project's
folder or PRJ file is there, and then refuse: no list, not even an empty one, and no result is made up."""

import os

import numpy as np

import _matlab as _m
from _matlab import _err
from _matlab_fn import bs


def _word(fn, v, what):
    """a string scalar or character vector that isn't empty or missing"""
    t = type(v)
    s = v.s if t is _m.Str else _m._text(v) if t is _m.Char and _m._dims(v)[0] == 1 and len(_m._dims(v)) == 2 else None
    if not s:
        raise _err("%s: the %s must be a nonempty string scalar or character vector." % (fn, what))
    return s


def _refuse(fn, project, *names):
    path = _word(fn, project, "project folder")
    for v, what in names:
        _word(fn, v, what)
    if not (os.path.isdir(path) or os.path.isfile(path)):
        raise _err("%s: Unable to find file or directory '%s'." % (fn, path))
    if os.path.isfile(path) and not path.lower().endswith(".prj"):
        raise _err("%s: the project must be a folder or a PRJ file, and '%s' is neither." % (fn, path))
    raise _err("%s is not supported in Sagebrush: the format in which MATLAB's Experiment Manager app stores experiments "
               "and their results is not documented. To try each combination of some parameters, call your function in "
               "a loop over them." % fn)


@bs("experimentNames")
def experiment_names(project):
    """the names of a project's experiments: refused, as the format of an Experiment Manager project isn't documented"""
    _refuse("experimentNames", project)


@bs("experimentResultNames")
def experiment_result_names(project, experiment):
    """the names of an experiment's results: refused, as the format they are stored in isn't documented"""
    _refuse("experimentResultNames", project, (experiment, "experiment name"))


@bs("experimentResult")
def experiment_result(project, experiment, result):
    """a stored result of an experiment: refused, as the format it is stored in isn't documented"""
    _refuse("experimentResult", project, (experiment, "experiment name"), (result, "result name"))


@bs("experimentTrial")
def experiment_trial(project, experiment, result, number):
    """one trial of a stored result: refused, as the format it is stored in isn't documented"""
    fn = "experimentTrial"
    ok = _m._isnumlike(number) and not _m._istext(number) and _m._prod(_m._dims(number)) == 1
    if ok:
        x = np.asarray(_m._arr(number)).reshape(-1)[0]
        ok = x.imag == 0 and x.real >= 1 and x.real != np.inf and x.real == np.floor(x.real)
    if not ok:
        raise _err("%s: the trial number must be a positive integer." % fn)
    _refuse(fn, project, (experiment, "experiment name"), (result, "result name"))


@bs("runExperiment")
def run_experiment(project, experiment, *options):
    """runs an experiment made in the Experiment Manager app: refused, as the format it is stored in isn't documented"""
    fn = "runExperiment"
    if len(options) % 2:
        raise _err("%s: each option needs a name and a value." % fn)
    for name, value in zip(options[::2], options[1::2]):
        name = _word(fn, name, "name of an option")
        if name.lower() != "useparallel":
            raise _err("%s: '%s' is not an option; the only one is UseParallel." % (fn, name))
        if _word(fn, value, "value of UseParallel").lower() not in ("off", "auto", "on"):
            raise _err('%s: UseParallel must be "off", "auto" or "on".' % fn)
    _refuse(fn, project, (experiment, "experiment name"))
