# Stop during units() of a real quadratic field (test/sage-units-stop.test.ts): the continued-fraction loop for the
# fundamental unit of QQ(sqrt(10^12 + 39)), whose regulator is about 631893, runs for tens of seconds; the regulator
# itself comes from the engine in a fraction of a second. "begun" is printed just before the loop starts.
import json
K = QuadraticField(10^12 + 39, 'a')
K.regulator()
print("begun", flush=True)
try:
    K.units()
    outcome = "finished"
except KeyboardInterrupt:
    outcome = "KeyboardInterrupt"
# (after the interrupt the session goes on: a small field's units are computed as before)
print(json.dumps({"outcome": outcome, "again": str(QuadraticField(2, 'b').units())}), flush=True)
