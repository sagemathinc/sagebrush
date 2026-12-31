__doc__ = """Knapsacks, tours and searches for a minimum that need no derivative.

    from sagebrush.optimize import knapsack
    knapsack([10, 40, 30, 50], [5, 4, 6, 3], 10).value     # 90

    knapsack                   the most profitable choice of items below a weight, proved optimal
    traveling_salesman         a short tour through points (good, not proved shortest)
    traveling_salesman_matrix  the same for a matrix of costs, symmetric or not
    particle_swarm             a minimum over a box by a particle swarm
    genetic_algorithm          the same by a genetic algorithm, with integer variables and constraints
    genetic_order              the best order of n things, by a genetic algorithm
    cma_es                     a minimum by CMA-ES, from a start
    simulated_annealing        a minimum by simulated annealing, from a start

scipy.optimize has the minimizers that people know from SciPy.

Each is also in `sagebrush` itself: sagebrush.knapsack.  Each has its own help, help(sagebrush.optimize.knapsack).
"""

from _sagebrush_homes import subject as _subject

# (a function comes from its file in lib/_packs, and its kernel, at the first use)
__all__, __getattr__, __dir__ = _subject("sagebrush.optimize")
