// IPython 9.19.1 and Sage 10.10 (#2818). A display contributes its text and a newline,
// even when the preceding print left its line open.
export const displayOrder = [
  { id: "whole", code: "print('before')\ndisplay(3)\nprint('after')", text: "before\n3\nafter" },
  { id: "partial", code: "print('left', end='')\ndisplay(3)\nprint('right')", text: "left3\nright" },
  { id: "loop", code: "for i in range(2):\n    print('before', i)\n    display(i)\n    print('after', i)", text: "before 0\n0\nafter 0\nbefore 1\n1\nafter 1" },
];

export const displayReport = displayOrder.map(({ id, text }, i) =>
  `  ${i + 1}  OK       ("${id}")\n${text.split("\n").map((s) => "       " + s).join("\n")}\n`
).join("");
