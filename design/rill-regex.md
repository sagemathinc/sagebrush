# Rill: which patterns have one match (lib/_rill/rxsame.py)

`always_longest`: is the first match always the longest?  `two_ways`: can the pattern take one text in two ways?
What the module's comments call proofs 1 to 4 is here.

## Design
Spots: the character places of the tree with {m,n} written out as copies. For each spot, and for the beginning, one
list: what can come next, in order of preference, each entry (spot or DONE, the place conditions passed on the way).
Both questions are then a search for a counterexample text. A letter stands for many characters.

## Proof 1: the lists are the ways (build, opened, once)
Claim: if `then` lists, in order, the continuations from the place after node, build(node, then) lists in order the
continuations from the place before it: the first character taken next (or DONE) and the conditions passed until there.
By the definition of the ways, on the tree:
- set: only its own spot; after its character comes `then`. group: its node.
- cat: ordered by the first part's way, then the rest's: so the rest's list is what follows the first part. From the
  right. Where a part takes nothing, its place in the order is taken by the whole list of the rest.
- alt: the branches' lists one after another. at: `then`, each entry with one condition more (nothing was taken, so all
  conditions between two characters are about the same place).
- rep {m,n}: x{0,k} is "a turn, then x{0,k-1}" before "stop" (lazy: the reverse), so k lists built from the inside; the
  m turns that must be are a cat before it.
- rep without end: let L be the list after a turn: L = build(x, L) + then (lazy: reversed). L is named by a number while x
  is built and put in afterwards. A list inside x can name L or loops around it, L itself (its own name can't be in it,
  see below) only loops around it, whose numbers are lower: opening them in rising order leaves no names. x{m,} is
  m - 1 copies of x and then x with L after it; x{0,} is L.
- L's own name in build(x, L): x can take nothing. The entry is dropped, so the building stops; always_longest then says
  False (unsure) and two_ways True (such turns are two ways that take nothing).
once(): two entries with the same spot and the same conditions are open at the same texts and have the same
continuations. For each match of the later there is one of the earlier with the same end, and preferred. So dropping the
later changes neither the first match's end nor the greatest end. (two_ways asks first whether anything was dropped.)
Depth: build recurses once for each level of the tree; copies are loops. The parser allows 50 groups, about 200 levels.

## Proof 2: letters
Let c and d be in the same sets of the tree, and both or neither word characters if it has a word condition. Exchange c
and d at any places of a text. Every "set" step and every condition looks only at such a membership or at the ends of
the text, so every way of one text is a way of the other, with the same end, in the same order. So one of each kind is
enough. The kinds: as c grows, membership changes only at an interval's lo and at its hi + 1; the intervals of a set are
disjoint, so each of these is one change from out to in or back (two at one point, for neighbours, cancel). One look
after each such point, 0 included and past 0x10FFFF excluded, sees every kind.

## Proof 3: always_longest
Fix a text and a beginning. After reading up to a place e, take all beginnings of ways that have taken the text up to e,
in order. Say w is the most preferred way that has matched at or before e (if any). Kept: `better`, the spots of those
preferred to w (all, if there is no w), in order; `worse`, those of the rest; `behind`: w isn't the longest match so far.
At the next place, with the conditions there known from the characters before and after it:
- entries are opened in order. The first DONE among `better`'s is a match preferred to w, or the first: it is the new w,
  and ends at this place, further than all before: behind = False. The entries before it stay better, those after it are
  worse, and so are all of `worse`.
- if there is none and one of `worse` has DONE, that match ends further than w: behind = True.
- a spot met again is dropped: like proof 1, its first copy has the same continuations, is preferred, and is in the same
  group or a better one. Any match of the copy at a later place comes with one of the first copy at that place, so w and
  behind are the same. (If the first copy's list is split by a new w, both parts are still kept.)
After the text's end no more matches come, so w is the first match, and behind says that a longer one exists. So the
text is a counterexample exactly if behind is true at its end. Only (better, worse, behind, the kind of the character
before) matters for the rest of the text, so each such state is looked at once, from all four kinds of beginning
(start, right after a match, after a word character, after another). There are finitely many: if none ends behind, the
answer True is proved; if the steps run out it is False.
Shortcut: if behind is true and some next letter leaves nothing in `better`, w stays, and that text is a counterexample.

## Proof 4: two_ways
Conditions are true. Suppose a text leads by two different ways to the same thing (a spot whose character is the last
taken, or DONE after the last). Write down the spots of each.
- The same spots: then somewhere between two neighbours the ways took nothing differently, so a list has an entry twice:
  `twice`.
- Not the same: let i be the first index where they differ. Before it they have the same spot, so the two different spots
  at i are in one list and take the same character: a first pair. From i on they are at pairs of spots that take the same
  character, each next pair from the two lists of the one before, until, at the latest at the end, they come to one
  thing: in both lists of the last pair. All such pairs are gone through, and this is looked for in each.
Conversely each of these gives two ways, if the spots can be reached (each can, except behind a set of nothing: there the
answer may be a needless True). Pairs are finitely many; when the steps run out the answer is True.

## Limits for a call with many patterns
Each limit is divided by share. BUILD and LETTERS have floors, chosen so that none of 21 ordinary patterns of up to 100
characters runs out (measured: they need up to 3,487 and 1,000). Units: an entry of a list 1, a node visited 12,
a spot 18 more, an entry with a condition added 2 more; an interval or a new letter 4, a letter in a set 1.
Running out changes no proof: in the building it raises _Costly as before; in _letters it gives None, and then
always_longest says False and two_ways True, their unsure answers. The STEPS limits have no floor: ordinary patterns can
get the unsure answer there too (at share 2,000: 50 different "x?", a choice of 50 letters, 25 different "[^x]").
Slowest calls found, both questions: 0.53 s for 300 patterns, 2.1 s for 2,000 (measured: made ones, and mixtures
changed while they got slower; random ones were faster).
A set's intervals are hashed once, not once for each copy; `used` comes from the unions made, not from every spot's list; the conditions of each kind of place are worked out once.

`strsplit()` refuses a call with more than 25 different patterns (`lib/_rill/textfns.py`).  Raising that needs these
limits measured anew.
