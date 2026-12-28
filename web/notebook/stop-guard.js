// A cell's ▶ is its Stop (■) while the cell is queued or running.  On a
// remote kernel the cell shows that it is queued a round trip or more after
// the Run, so a second click meant as Run (a double click, an impatient one)
// could land on Stop.  A bounded UI guard, not a promise about any network:
// a click on Stop within STOP_GUARD_MS of the button turning into Stop, or
// the second click of a double click, is ignored.  The toolbar's Stop and
// the interrupt keys are never guarded.

export const STOP_GUARD_MS = 400;

/** Stop's words where it can't interrupt the program (a kernel's `stopRestarts`), said before it is pressed. */
export const STOP_RESTARTS = "Stop the running program: Python restarts and its variables will be gone (this browser can't interrupt it)";
/** …and on the button itself, where nothing shows a title (a phone). */
export const STOP_NOTE = "Python restarts, variables gone";
/** A toolbar's Stop says which it is for `kernel`; where Stop interrupts, the button stays as the page made it. */
export function stopWords(button, kernel) {
  const note = button.querySelector("small"), on = !!kernel?.stopRestarts;
  if (on === !!note) return;
  if (on) {
    button.dataset.title = button.title;
    button.title = STOP_RESTARTS;
    button.append(Object.assign(document.createElement("small"), { textContent: STOP_NOTE }));
  } else {
    button.title = button.dataset.title;
    delete button.dataset.title;
    note.remove();
  }
}

/** The button turns into Stop: the time is kept only on the actual change from Run (a repeated queued or running update keeps it). */
export function armStop(cell, now = performance.now(), kernel = null) {
  if (cell.runb.textContent !== "■") cell.stopArmedAt = now;
  cell.runb.textContent = "■";
  if (kernel?.stopRestarts && cell.runTitle == null) {
    cell.runTitle = cell.runb.title;
    cell.runb.title = STOP_RESTARTS;
  }
}

/** The button is Run again (the cell settled): no guard is held. */
export function disarmStop(cell) {
  cell.stopArmedAt = null;
  cell.runb.textContent = "▶";
  if (cell.runTitle != null) cell.runb.title = cell.runTitle;
  cell.runTitle = null;
}

/** Whether a click on Stop is ignored: `detail` is the click's count (the event's detail; 0 from the keyboard). */
export function stopIgnored(armedAt, now, detail) {
  return detail > 1 || (armedAt != null && now - armedAt < STOP_GUARD_MS);
}

// The Run button and Ctrl+Enter share this guard, even before a cell shows
// Stop. Capture consent synchronously, once per distinct text in flight.
export function requestRemoteRun(cell, start) {
  const text = cell.ta.value;
  const asked = (cell.runsAsked ??= new Set());
  if (asked.has(text)) return Promise.resolve();
  asked.add(text);
  return start().finally(() => asked.delete(text));
}
