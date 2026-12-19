# Stop during units() of a real quadratic field (test/sage-units-stop.test.ts): the continued-fraction loop for the
# fundamental unit of QQ(sqrt(10^12 + 39)), whose regulator is about 631893, runs for tens of seconds; the regulator
# itself comes from the engine in a fraction of a second. "begun" is printed just before units() is called; the
# traceback of the KeyboardInterrupt says where in units() it was raised (the test wants: inside the loop).
import json, traceback
K = QuadraticField(10^12 + 39, 'a')
K.regulator()
print("begun", flush=True)
where = ""
try:
    K.units()
    outcome = "finished"
except KeyboardInterrupt:
    outcome = "KeyboardInterrupt"
    where = traceback.format_exc()
# (after the interrupt the session goes on: a small field's units are computed as before)
print(json.dumps({"outcome": outcome, "where": where, "again": str(QuadraticField(2, 'b').units())}), flush=True)
