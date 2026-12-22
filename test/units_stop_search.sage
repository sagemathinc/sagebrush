# Stop during the searches for general fundamental units and class group relations
# (test/sage-units-stop.test.ts): a totally real sextic whose units the bounded search
# refuses after several seconds, then the class group relations of a quartic. "begun" is
# printed before each search; each must end in KeyboardInterrupt with the session usable.
import json, sys
x = polygen(QQ)
which = sys.argv[-1]
if which == "units":
    K.<a> = NumberField(x^6 - x^5 - 27*x^4 + 25*x^3 + 194*x^2 - 144*x - 290)
    K.regulator()
    run = lambda: K.units()
else:
    K.<a> = NumberField(x^4 - 17*x^3 + 9*x^2 - 27*x - 5)
    C = K.class_group()
    run = lambda: C.gens()
print("begun", flush=True)
try:
    run()
    outcome = "finished"
except KeyboardInterrupt:
    outcome = "KeyboardInterrupt"
except NotImplementedError:
    outcome = "refused"
print(json.dumps({"outcome": outcome, "again": str(NumberField(x^3 - 3*x + 1, 'b').units())}), flush=True)
