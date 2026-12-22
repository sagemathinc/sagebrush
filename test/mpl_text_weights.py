# Text weights: getters, defaults, errors (the .out is matplotlib 3.11.1's), then what is drawn (Sagebrush only).
import warnings
import matplotlib
import matplotlib.pyplot as plt
rc = matplotlib.rcParams
fig, ax = plt.subplots()
print("title", ax.set_title("a", fontweight="bold").get_fontweight(), ax.set_title("b").get_weight())
rc["axes.titleweight"] = "bold"
print("rc title", ax.set_title("c").get_weight(), ax.set_title("c", {"fontweight": "medium"}).get_weight(),
      ax.set_title("c", {"fontweight": "medium"}, weight=650).get_weight(), ax.set_title("c", weight=None).get_weight())
print("label", ax.set_xlabel("x", fontweight="bold").get_weight(), ax.set_xlabel("y").get_weight())
ax.cla()
print("cla", ax.set_xlabel("x").get_weight())
rc["axes.labelweight"] = "bold"
print("rc label, Axes made before", ax.set_xlabel("x").get_weight())
ax.cla()
print("then cleared", ax.set_xlabel("x").get_weight())
f2, a2 = plt.subplots()
print("rc label", a2.set_xlabel("x").get_weight(), a2.set_ylabel("x", weight=None).get_weight(),
      a2.set_xlabel("x", weight="normal").get_weight())
t = a2.text(0, 0, "s")
print("text", t.get_weight())
t.set_fontweight("heavy")
print(t.get_fontweight())
rc["font.weight"] = "bold"
print("rc text", a2.text(0, 0, "s").get_weight(), a2.annotate("s", (0, 0)).get_weight(),
      a2.text(0, 0, "s", weight="normal").get_weight())
rc["font.weight"] = "normal"
a2.plot([1], label="q")
for kw in ({}, {"prop": {"weight": "bold"}}, {"title_fontproperties": {"weight": "bold"}}):
    leg = a2.legend(title="T", **kw)
    print("legend", leg.get_texts()[0].get_weight(), leg.get_title().get_weight(), leg.get_texts()[0].get_fontsize())
leg.set_title("U", prop={"weight": 800, "size": 8})
print(leg.get_title().get_weight(), leg.get_title().get_fontsize())
s = f2.suptitle("S")
print("suptitle", s.get_text(), s.get_weight(), s.get_fontsize(), s.get_position())
print(plt.suptitle("S", fontweight="bold", fontsize=20).get_weight(), f2.suptitle("S").get_weight(), s.get_fontsize())
rc["figure.titleweight"] = "bold"
print(f2.suptitle("Q").get_weight(), f2.suptitle("Q", weight=None).get_weight())
for key, v in (("font.weight", "700"), ("axes.titleweight", "semibold")):
    rc[key] = v
    print(key, repr(rc[key]))
rc["font.weight"] = "normal"


def attempt(f):
    try:
        print("ok", f().get_weight())
    except Exception as e:
        print(type(e).__name__, e)


attempt(lambda: a2.set_title("k", weight="Bold"))
print(a2.get_title())
attempt(lambda: a2.text(0, 0, "s", weight=2000))
attempt(lambda: a2.text(0, 0, "s", weight=-1))
attempt(lambda: a2.text(0, 0, "s", weight="bold", fontweight="normal"))
attempt(lambda: a2.text(0, 0, "s", weight="700"))
attempt(lambda: a2.text(0, 0, "s", weight=650.5))
attempt(lambda: a2.text(0, 0, "s", fontproperties={"weight": "bold"}))
attempt(lambda: a2.text(0, 0, "s", fontproperties={"weight": "bold"}, weight="medium"))
attempt(lambda: a2.text(0, 0, "s", font={"weight": "bold"}))
for bad in ("Bold", None, [1]):
    try:
        rc["font.weight"] = bad
        print("ok", rc["font.weight"])
    except Exception as e:
        print(type(e).__name__, e)
