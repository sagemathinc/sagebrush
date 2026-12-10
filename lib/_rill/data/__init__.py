"""rill-data: R's datasets, one module per set (scripts/rill-datasets.py); SETS maps each R name to its module, and tree(name) imports that one module (a static import each, never a computed one)."""

SETS = {
    "InsectSprays": "InsectSprays",
    "LifeCycleSavings": "LifeCycleSavings",
    "OrchardSprays": "OrchardSprays",
    "Puromycin": "Puromycin",
    "Titanic": "Titanic",
    "UCBAdmissions": "UCBAdmissions",
    "USArrests": "USArrests",
    "USJudgeRatings": "USJudgeRatings",
    "attenu": "attenu",
    "attitude": "attitude",
    "chickwts": "chickwts",
    "esoph": "esoph",
    "gait": "gait",
    "infert": "infert",
    "islands": "islands",
    "longley": "longley",
    "precip": "precip",
    "rivers": "rivers",
    "sleep": "sleep",
    "state.abb": "state_abb",
    "state.area": "state_area",
    "state.center": "state_center",
    "state.division": "state_division",
    "state.name": "state_name",
    "state.region": "state_region",
    "state.x77": "state_x77",
    "swiss": "swiss",
    "trees": "trees",
    "warpbreaks": "warpbreaks",
}


def tree(name):
    if name == "InsectSprays":
        from . import InsectSprays
        return InsectSprays.VALUE
    if name == "LifeCycleSavings":
        from . import LifeCycleSavings
        return LifeCycleSavings.VALUE
    if name == "OrchardSprays":
        from . import OrchardSprays
        return OrchardSprays.VALUE
    if name == "Puromycin":
        from . import Puromycin
        return Puromycin.VALUE
    if name == "Titanic":
        from . import Titanic
        return Titanic.VALUE
    if name == "UCBAdmissions":
        from . import UCBAdmissions
        return UCBAdmissions.VALUE
    if name == "USArrests":
        from . import USArrests
        return USArrests.VALUE
    if name == "USJudgeRatings":
        from . import USJudgeRatings
        return USJudgeRatings.VALUE
    if name == "attenu":
        from . import attenu
        return attenu.VALUE
    if name == "attitude":
        from . import attitude
        return attitude.VALUE
    if name == "chickwts":
        from . import chickwts
        return chickwts.VALUE
    if name == "esoph":
        from . import esoph
        return esoph.VALUE
    if name == "gait":
        from . import gait
        return gait.VALUE
    if name == "infert":
        from . import infert
        return infert.VALUE
    if name == "islands":
        from . import islands
        return islands.VALUE
    if name == "longley":
        from . import longley
        return longley.VALUE
    if name == "precip":
        from . import precip
        return precip.VALUE
    if name == "rivers":
        from . import rivers
        return rivers.VALUE
    if name == "sleep":
        from . import sleep
        return sleep.VALUE
    if name == "state.abb":
        from . import state_abb
        return state_abb.VALUE
    if name == "state.area":
        from . import state_area
        return state_area.VALUE
    if name == "state.center":
        from . import state_center
        return state_center.VALUE
    if name == "state.division":
        from . import state_division
        return state_division.VALUE
    if name == "state.name":
        from . import state_name
        return state_name.VALUE
    if name == "state.region":
        from . import state_region
        return state_region.VALUE
    if name == "state.x77":
        from . import state_x77
        return state_x77.VALUE
    if name == "swiss":
        from . import swiss
        return swiss.VALUE
    if name == "trees":
        from . import trees
        return trees.VALUE
    if name == "warpbreaks":
        from . import warpbreaks
        return warpbreaks.VALUE
    return None
