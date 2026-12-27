// Parts of the program loaded at their first use, so that a plain start neither reads nor keeps them: `late(load)` gives
// the part, loading it when it is first asked for.
//
// A load that stops half way must not leave a half-made part behind: in the CLI's one-file bundle such a part would stay,
// with values missing, and a later call would fail with an error of its own.  The one thing that can stop a load is a
// stack without room, in a program's deep recursion.  So the room is tried first: if it isn't there, the error (Python's
// RecursionError) is that of any other call there, and a later call loads the part.
//
// The largest part takes under 64 KB of stack to load (measured, Node 24).  A call with that many arguments needs exactly
// their room, whatever the engine has compiled so far, and is refused with the full stack's own error.
const ROOM = 96 * 1024;
const nothing = () => {};
const block: undefined[] = Array.from({ length: ROOM / 8 });
export function late<T>(load: () => T): () => T {
  let part: T | undefined;
  return () => {
    if (part === undefined) {
      Reflect.apply(nothing, undefined, block);
      part = load();
    }
    return part;
  };
}
