# One JSON string per request. Only the labelled protocol goes to the pipe.
import sys
sys.tracebacklimit = 0
import contextlib
import io
import json
import signal

# The statement wrapper catches Exception. A timeout must end the entire request.
class ProgramTimeout(BaseException):
    pass

def expired(*args):
    raise ProgramTimeout()

signal.signal(signal.SIGALRM, expired)
pristine = globals().copy()
print("pin | " + version() + " | " + sys.version.replace("\n", " "), flush=True)
for request in sys.stdin:
    try:
        with contextlib.redirect_stdout(io.StringIO()) as buf:
            signal.alarm(int(20))
            exec(preparse(json.loads(request)), pristine.copy())
        for row in buf.getvalue().splitlines():
            label = row.partition(" | ")[int(0)]
            if label.startswith("v") and label[int(1):].isdigit():
                print(row)
    except BaseException as error:
        print("server | ERR " + type(error).__name__)
    finally:
        signal.alarm(int(0))
        print("end | None | None", flush=True)
