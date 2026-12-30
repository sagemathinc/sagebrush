"""Where Sagebrush's own algorithms are, those that NumPy, SciPy, pandas and scikit-learn don't have.

Each is in a module for its subject, sagebrush.optimize say, and most also in `sagebrush` itself: sagebrush.knapsack.
lib/sagebrush/<subject>.py and lib/sagebrush/__init__.py take their names from FUNCTIONS; the function comes from its
file in lib/_packs at the first use, so importing a subject loads no kernel.  `hint` names the right place after an
import that found nothing (src/runtime/modules.ts) and in importlib.util.find_spec.
"""

# subject -> {file in lib/_packs: its functions here, "name" or "name=its name there"}
FUNCTIONS = {
    "optimize": {"knapsack_knapsack": "knapsack=solve",
                 "tours_tsp_local": "traveling_salesman=points traveling_salesman_matrix=matrix",
                 "evolution_evolutionary": "particle_swarm genetic_algorithm=genetic genetic_order cma_es=cma simulated_annealing=annealing"},
    "cluster": {"medoids_kmedoids": "k_medoids=fit k_medoids_line=line k_medoids_gap=gap",
                "choosek_choose_k": "gap_statistic=gap choose_k=choose consensus_clustering=consensus consensus_calibrate=calibrate "
                                    "consensus_delta=delta"},
    "geometry": {"triangles_predicates": "orient2d orient3d incircle insphere",
                 "triangles_cdt": "triangulate_polygon=polygon",
                 "triangles_power_voronoi": "power_diagram lloyd",
                 "polygons_minkowski_convex": "minkowski_sum=convex_sum"},
    "signal": {"denoise_tv": "denoise_tv=anisotropic denoise_tv_isotropic=isotropic denoise_tv_path=path"},
    "text": {"words_phonetic_stem": "stem soundex metaphone nysiis cologne match_rating_codex match_rating_compare fold syllables tokens "
                                    "remove_stop_words sentences text_counts readability ngram_profile profile_distance guess_language"},
    "approx": {"minimax_remez": "minimax",
               "rational_pade_fh": "robust_pade=padeapprox",
               "approx_taylor_diff": "nth_derivative jacobian_matrix hessian_matrix complex_step difference_weights"},
    "linkage": {"linkage_record_linkage": "Full Exact Sorted Tokens Soundex Prefix exact_levels jaro_winkler_levels levenshtein_levels "
                                          "numeric_levels date_levels pairs count_pairs blocking_stats compare start_model smoothed fit score "
                                          "weights all_vectors shares decide random_agreement random_levels one_to_one greedy clusters evaluate sweep jaro "
                                          "jaro_winkler levenshtein levenshtein_similarity"},
    "numbers": {"numerals_number_format": "Style round_decimals round_significant format_number format_significant format_percent "
                                          "format_currency format_currency_minor engineering binary_prefix format_bytes ordinal "
                                          "format_uncertainty format_p_value format_column format_matrix parse_number parse_column"},
}
# (of sagebrush.linkage only these are in `sagebrush` too: fit or score by itself doesn't say what it does)
_FLAT_LINKAGE = ("jaro", "jaro_winkler", "levenshtein", "levenshtein_similarity")

# what people try to import instead -> its place here
PACKAGES = {
    "ortools": "optimize.knapsack optimize.traveling_salesman", "python_tsp": "optimize.traveling_salesman", "elkai": "optimize.traveling_salesman",
    "concorde": "optimize.traveling_salesman", "tsp_solver": "optimize.traveling_salesman", "lkh": "optimize.traveling_salesman",
    "mknapsack": "optimize.knapsack", "pyswarms": "optimize.particle_swarm", "pyswarm": "optimize.particle_swarm",
    "sko": "optimize.particle_swarm optimize.genetic_algorithm", "pygad": "optimize.genetic_algorithm", "geneticalgorithm": "optimize.genetic_algorithm",
    "deap": "optimize.genetic_algorithm", "cma": "optimize.cma_es", "kmedoids": "cluster.k_medoids", "sklearn_extra": "cluster.k_medoids",
    "pyclustering": "cluster.k_medoids", "gap_statistic": "cluster.gap_statistic", "skimage": "signal.denoise_tv", "prox_tv": "signal.denoise_tv",
    "shewchuk": "geometry.orient2d", "robust_predicates": "geometry.orient2d", "mapbox_earcut": "geometry.triangulate_polygon",
    "earcut": "geometry.triangulate_polygon", "triangle": "geometry.triangulate_polygon", "pyclipper": "geometry.minkowski_sum",
    "nltk": "text.stem text.sentences", "snowballstemmer": "text.stem", "jellyfish": "text.soundex linkage.jaro_winkler",
    "metaphone": "text.metaphone", "phonetics": "text.metaphone", "textstat": "text.readability", "langdetect": "text.guess_language",
    "recordlinkage": "linkage", "splink": "linkage", "Levenshtein": "linkage.levenshtein",
    "baryrat": "approx.minimax", "humanize": "numbers.format_bytes",
}
# a part of a name looked for in `sagebrush`, scipy or sklearn -> its place here
WORDS = (("knapsack", "optimize.knapsack"), ("tsp", "optimize.traveling_salesman"), ("salesman", "optimize.traveling_salesman"),
         ("swarm", "optimize.particle_swarm"), ("genetic", "optimize.genetic_algorithm"), ("cmaes", "optimize.cma_es"), ("medoid", "cluster.k_medoids"),
         ("gapstat", "cluster.gap_statistic"), ("denoisetv", "signal.denoise_tv"), ("totalvariation", "signal.denoise_tv"), ("minimax", "approx.minimax"),
         ("stemmer", "text.stem"), ("soundex", "text.soundex"), ("metaphone", "text.metaphone"),
         ("minkowskisum", "geometry.minkowski_sum"), ("powerdiagram", "geometry.power_diagram"), ("earcut", "geometry.triangulate_polygon"),
         ("recordlinkage", "linkage"), ("jarowinkler", "linkage.jaro_winkler"))


def names(subject):
    """{public name: (file in lib/_packs, its name there)} of a subject"""
    return {n.split("=")[0]: (file, n.split("=")[-1]) for file, all_ in FUNCTIONS[subject].items() for n in all_.split()}


def flat():
    """{name in `sagebrush`: its subject}"""
    return {n: s for s in FUNCTIONS for n in (_FLAT_LINKAGE if s == "linkage" else names(s))}


def get(subject, name):
    """a subject's function"""
    from importlib import import_module
    file, there = names(subject)[name]
    f = getattr(import_module("_packs." + file), there)
    if not isinstance(f, type):
        # (help and error messages say the name that people know it by)
        f.__name__ = f.__qualname__ = name
        f.__module__ = "sagebrush." + subject
    return f


def subject(module):
    """(__all__, __getattr__, __dir__) of sagebrush.<subject>, `module` its __name__"""
    short = module.rpartition(".")[2]
    known = names(short)

    def __getattr__(name):
        if name in known:
            return get(short, name)
        raise AttributeError(f"module {module!r} has no attribute {name!r}" + (hint("sagebrush." + name) or ""))

    return list(known), __getattr__, lambda: sorted(known)


def hint(name):
    """what to add to "No module named `name`": the function of Sagebrush's own that does it, or None"""
    top, _, rest = name.partition(".")
    if not rest:
        places = PACKAGES.get(top)
    elif top in ("sagebrush", "scipy", "sklearn"):
        last = name.rpartition(".")[2]
        places = f"{flat()[last]}.{last}" if last in flat() else None
        word = last.replace("_", "").lower()
        places = places or next((p for w, p in WORDS if w in word), None)
    else:
        places = None
    return places and ". Sagebrush has " + " and ".join("sagebrush." + p for p in places.split())
