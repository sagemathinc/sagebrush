// A Magma session's bindings after an input ran (src/magma.ts MagmaSession, #3496).  The translator binds a name
// when it reads its assignment or definition, but what the session holds afterwards is what ran: a statement after
// an error that stopped a cell, in an if whose condition was false, or one Magma rejected when it ran, bound nothing,
// and a name deleted is gone.  So each name the input touched is checked against the session's namespace: one no
// longer there is forgotten (and a session's map holds only what is assigned), and a function definition that
// didn't run leaves the name a variable, whose calls are located as before.
import type { MagmaSession } from "./magma";
import { getattr, typeName } from "./runtime/object";

/** After `session`'s last input ran in the module `main` (its namespace: the names are its attributes). */
export function magmaSessionRan(session: MagmaSession, main: any): void {
  const b = session.bindings;
  for (const name of session.touched) {
    if (!Object.prototype.hasOwnProperty.call(main, name)) b.delete(name);
    else if (b.get(name) !== "var") {
      // (a function or procedure this session defined: a function of main's, not an intrinsic or a map)
      const v = main[name];
      if (typeName(v) !== "function" || getattr(v, "__module__", null) !== main.__name__) b.set(name, "var");
    }
  }
  // (a forward that is resolved or gone is none any more)
  for (const name of session.forwards)
    if (!Object.prototype.hasOwnProperty.call(main, name) || typeName(main[name]) !== "_Cell") session.forwards.delete(name);
  session.touched = [];
}
