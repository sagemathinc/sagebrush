// The board format's JSON Schema (web/board-format.schema.json), as a module
// for the command line: written by scripts/board-format-schema.mjs; edit
// web/board/doc.ts, not this.
export const BOARD_SCHEMA = {
 "$schema": "https://json-schema.org/draft/2020-12/schema",
 "$id": "https://sagebrush.space/board-format.schema.json",
 "title": "Sagebrush board",
 "type": "object",
 "description": "A board: one page (its own `nodes`, `edges` and `steps`), or several (`pages`). Written from web/board/doc.ts by scripts/board-format-schema.mjs; the format is described at https://sagebrush.space/board-format.md.",
 "properties": {
  "format": {
   "const": "sagebrush-board",
   "description": "`\"sagebrush-board\"`: write it first"
  },
  "version": {
   "type": "integer",
   "minimum": 1,
   "maximum": 1,
   "description": "`1`: write it second"
  },
  "title": {
   "type": "string",
   "description": "the board's title (plain text)"
  },
  "mode": {
   "enum": [
    "python",
    "sage",
    "magma",
    "matlab",
    "cpython",
    "gnur"
   ],
   "description": "the default language of its code items (default `python`). On the website `cpython` runs Python (CPython) through Pyodide and `gnur` runs R (GNU R) through webR"
  },
  "engine": {
   "const": "latest",
   "description": "`\"latest\"`, in a downloaded file: run with the newest engine when online (written by Sagebrush)"
  },
  "seed": {
   "type": "string",
   "pattern": "^[0-9a-f]{64}$",
   "description": "64 hex digits: the seed of its code's random numbers; without it a fixed default is used, so a board's random numbers are always repeatable"
  },
  "tools": {
   "type": "array",
   "items": {
    "type": "string"
   },
   "description": "the toolbar's tools in Edit mode, in order (written by Sagebrush)"
  },
  "images": {
   "type": "object",
   "additionalProperties": {
    "$ref": "#/$defs/ImageInfo"
   },
   "description": "pictures by name: `{w, h, src}` (pixels; `src` a `data:` or `https:` URL). A name is letters, digits, `_` and `-`, at most 100 characters (`plot-1`, not `plot 1` or `figure.png`): a picture by another name is left out, and so is a note's or a background's use of it",
   "propertyNames": {
    "pattern": "^[\\w-]{1,100}$"
   }
  },
  "pages": {
   "type": "array",
   "items": {
    "$ref": "#/$defs/BoardPage"
   },
   "description": "several pages; a document with pages has no `nodes`, `edges` or `steps` of its own"
  },
  "intro": {
   "type": "string",
   "description": "Markdown shown before the tour starts (with pages: on the first page, if it has no `intro` of its own)"
  },
  "refBase": {
   "type": "string",
   "description": "the base URL for `ref` links that are paths (e.g. a repository's blob URL)"
  },
  "layout": {
   "enum": [
    "row",
    "column",
    "grid",
    "graph",
    "spring"
   ],
   "description": "how the top-level items are laid out (default `graph`)"
  },
  "columns": {
   "type": "integer",
   "minimum": 1,
   "maximum": 1.7976931348623157e+308,
   "description": "as for a group"
  },
  "direction": {
   "enum": [
    "TB",
    "LR"
   ],
   "description": "as for a group"
  },
  "slide": {
   "$ref": "#/$defs/SlideRect",
   "description": "as for a page"
  },
  "background": {
   "$ref": "#/$defs/PageBackground",
   "description": "as for a page"
  },
  "nodes": {
   "type": "array",
   "items": {
    "anyOf": [
     {
      "$ref": "#/$defs/DocNote"
     },
     {
      "$ref": "#/$defs/DocGroup"
     },
     {
      "$ref": "#/$defs/DocInk"
     },
     {
      "$ref": "#/$defs/DocSticker"
     },
     {
      "$ref": "#/$defs/DocAsk"
     }
    ]
   },
   "description": "the items of a one-page board"
  },
  "edges": {
   "type": "array",
   "items": {
    "$ref": "#/$defs/DocEdge"
   },
   "description": "the edges among them"
  },
  "steps": {
   "type": "array",
   "items": {
    "$ref": "#/$defs/DocStep"
   },
   "description": "its tour"
  }
 },
 "additionalProperties": false,
 "anyOf": [
  {
   "required": [
    "nodes"
   ],
   "not": {
    "required": [
     "pages"
    ]
   },
   "description": "one page: its `nodes` (and `edges`, `steps`), and no `pages`"
  },
  {
   "required": [
    "pages"
   ],
   "not": {
    "anyOf": [
     {
      "required": [
       "nodes"
      ]
     },
     {
      "required": [
       "edges"
      ]
     },
     {
      "required": [
       "steps"
      ]
     }
    ]
   },
   "description": "several: `pages`, each with its own `nodes`, and no `nodes`, `edges` or `steps` of the document's own"
  }
 ],
 "$defs": {
  "BoardPage": {
   "type": "object",
   "description": "A page of a board: its own items, edges and tour.",
   "properties": {
    "id": {
     "type": "string",
     "description": "needed by templates; unique among the pages"
    },
    "title": {
     "type": "string",
     "description": "the page's title (plain text)"
    },
    "intro": {
     "type": "string",
     "description": "Markdown shown before the page's tour (without it, the page's title is shown; on the first page, the document's `intro`)"
    },
    "layout": {
     "enum": [
      "row",
      "column",
      "grid",
      "graph",
      "spring"
     ],
     "description": "how the page's items are laid out (default `graph`)"
    },
    "columns": {
     "type": "integer",
     "minimum": 1,
     "maximum": 1.7976931348623157e+308,
     "description": "as for a group"
    },
    "direction": {
     "enum": [
      "TB",
      "LR"
     ],
     "description": "as for a group"
    },
    "slide": {
     "$ref": "#/$defs/SlideRect",
     "description": "the card the page is arranged on, a slide, which Present shows"
    },
    "background": {
     "$ref": "#/$defs/PageBackground",
     "description": "the page's background"
    },
    "template": {
     "type": "boolean",
     "description": "`true`: other pages can be made from it (it needs an `id`)"
    },
    "uses": {
     "type": "string",
     "description": "a template page's id: its card, background and items appear under this page's own"
    },
    "nodes": {
     "type": "array",
     "items": {
      "anyOf": [
       {
        "$ref": "#/$defs/DocNote"
       },
       {
        "$ref": "#/$defs/DocGroup"
       },
       {
        "$ref": "#/$defs/DocInk"
       },
       {
        "$ref": "#/$defs/DocSticker"
       },
       {
        "$ref": "#/$defs/DocAsk"
       }
      ]
     },
     "description": "required: the page's items"
    },
    "edges": {
     "type": "array",
     "items": {
      "$ref": "#/$defs/DocEdge"
     },
     "description": "the edges among them"
    },
    "steps": {
     "type": "array",
     "items": {
      "$ref": "#/$defs/DocStep"
     },
     "description": "its tour"
    }
   },
   "required": [
    "nodes"
   ],
   "additionalProperties": false
  },
  "DocNote": {
   "type": "object",
   "description": "A note: the default item. Every part is optional; a note with `code` is a code item.",
   "properties": {
    "id": {
     "type": "string",
     "description": "required: unique on its page (an edge names it)"
    },
    "kind": {
     "const": "note",
     "description": "`\"note\"`, or left out"
    },
    "title": {
     "type": "string",
     "description": "a heading (plain text, math allowed)"
    },
    "image": {
     "type": "string",
     "pattern": "^[\\w-]{1,100}$",
     "description": "a picture: its name in the document's `images` (letters, digits, `_` and `-`, at most 100 characters)"
    },
    "text": {
     "type": "string",
     "description": "Markdown with math (`$...$`), shown at every zoom"
    },
    "code": {
     "type": "string",
     "description": "code in the board's language (`mode`), run in the reader's browser, its output under it; it makes the note a code item"
    },
    "hideCode": {
     "type": "boolean",
     "description": "`true`: show only the code's output, not the code"
    },
    "mode": {
     "enum": [
      "python",
      "sage",
      "magma",
      "matlab",
      "cpython",
      "gnur"
     ],
     "description": "a code item's language, when it is not the board's (`\"python\"`, `\"sage\"`, `\"magma\"`, `\"matlab\"`, or on the website `\"cpython\"` (Pyodide) or `\"gnur\"` (webR). Default: the board's `mode`). Each language runs in its own interpreter: languages share no values, so copy data from one to another as literals"
    },
    "preview": {
     "type": "object",
     "description": "a slow code item's output, kept to show before it runs (written by Sagebrush)"
    },
    "detail": {
     "type": "string",
     "description": "Markdown shown only when zoomed in"
    },
    "ref": {
     "type": "string",
     "description": "a link: a URL, a paper, or a path (`src/file.py#L10`) resolved against `refBase`; or a place on the board: `#p2` (page 2), `#p2-3` (its step 3), `#3` (this page's step 3), `#id` (the page with that id, or the item), `#page-id/item-id` (an item on a page); in Markdown text too, as `[see Boards](#boards)`"
    },
    "color": {
     "type": "string",
     "pattern": "^\\s*(?:(#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,20}|([rR][gG][bB][aA]?|[hH][sS][lL][aA]?)\\(\\s*[-\\d.]+%?([dD][eE][gG])?\\s*(,\\s*[-\\d.]+%?\\s*){2,3}\\)))\\s*$",
     "description": "a color (`#e8f0fb`, a CSS color name, `rgb(...)`, `hsl(...)`)"
    },
    "shape": {
     "enum": [
      "rect",
      "round",
      "stadium",
      "circle",
      "diamond",
      "hexagon",
      "cylinder",
      "subroutine",
      "lean-right",
      "lean-left",
      "trapezoid",
      "inv-trapezoid",
      "flag"
     ],
     "description": "its outline (a flowchart's); its text is then centered. `diamond` (a decision) is pointed at its left and right and flat at its top and bottom, so that its text fits a note's width, not a true rhombus (which would need twice its text's width and height); `hexagon` is the same, less pointed"
    },
    "fit": {
     "type": "boolean",
     "description": "`true`: as wide as its text needs, up to `w`"
    },
    "x": {
     "type": "number",
     "minimum": -1.7976931348623157e+308,
     "maximum": 1.7976931348623157e+308,
     "description": "its position, kept once a person moves it: leave it out, and the board places it"
    },
    "y": {
     "type": "number",
     "minimum": -1.7976931348623157e+308,
     "maximum": 1.7976931348623157e+308,
     "description": "as `x`"
    },
    "w": {
     "type": "number",
     "minimum": -1.7976931348623157e+308,
     "maximum": 1.7976931348623157e+308,
     "description": "its width (default 260; 440 for a code item; for a note with only a picture, the picture's width, up to 480, its height then from the picture's shape)"
    },
    "h": {
     "type": "number",
     "minimum": -1.7976931348623157e+308,
     "maximum": 1.7976931348623157e+308,
     "description": "its height (default: as tall as what it shows)"
    }
   },
   "required": [
    "id"
   ],
   "additionalProperties": false,
   "dependentRequired": {
    "hideCode": [
     "code"
    ],
    "preview": [
     "code"
    ]
   }
  },
  "DocGroup": {
   "type": "object",
   "description": "A group: items laid out together, under a title. Groups nest; an edge may join any two items on a page, in any groups.",
   "properties": {
    "id": {
     "type": "string",
     "description": "required: unique on its page"
    },
    "kind": {
     "const": "group",
     "description": "required: `\"group\"`"
    },
    "title": {
     "type": "string",
     "description": "a heading (plain text, math allowed)"
    },
    "text": {
     "type": "string",
     "description": "Markdown with math, under the title"
    },
    "layout": {
     "enum": [
      "row",
      "column",
      "grid",
      "graph",
      "spring"
     ],
     "description": "how its items are laid out (default `graph`: in layers along the edges among them; `spring`: pulled together along the edges, pushed apart elsewhere)"
    },
    "columns": {
     "type": "integer",
     "minimum": 1,
     "maximum": 1.7976931348623157e+308,
     "description": "`grid` layout: how many columns (default: as square as can be)"
    },
    "direction": {
     "enum": [
      "TB",
      "LR"
     ],
     "description": "`graph` layout: layers top to bottom (`TB`, the default) or left to right (`LR`)"
    },
    "children": {
     "type": "array",
     "items": {
      "anyOf": [
       {
        "$ref": "#/$defs/DocNote"
       },
       {
        "$ref": "#/$defs/DocGroup"
       },
       {
        "$ref": "#/$defs/DocInk"
       },
       {
        "$ref": "#/$defs/DocSticker"
       },
       {
        "$ref": "#/$defs/DocAsk"
       }
      ]
     },
     "description": "required: its items (notes, groups, stickers)"
    },
    "color": {
     "type": "string",
     "pattern": "^\\s*(?:(#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,20}|([rR][gG][bB][aA]?|[hH][sS][lL][aA]?)\\(\\s*[-\\d.]+%?([dD][eE][gG])?\\s*(,\\s*[-\\d.]+%?\\s*){2,3}\\)))\\s*$",
     "description": "a color"
    },
    "x": {
     "type": "number",
     "minimum": -1.7976931348623157e+308,
     "maximum": 1.7976931348623157e+308,
     "description": "its position, kept once a person moves it: leave it out"
    },
    "y": {
     "type": "number",
     "minimum": -1.7976931348623157e+308,
     "maximum": 1.7976931348623157e+308,
     "description": "as `x`"
    },
    "w": {
     "type": "number",
     "minimum": -1.7976931348623157e+308,
     "maximum": 1.7976931348623157e+308,
     "description": "its width at least, as a person made it by its corner (it is as wide as this, or as its items need, whichever is more)"
    },
    "h": {
     "type": "number",
     "minimum": -1.7976931348623157e+308,
     "maximum": 1.7976931348623157e+308,
     "description": "its height at least, as `w`"
    }
   },
   "required": [
    "id",
    "kind",
    "children"
   ],
   "additionalProperties": false
  },
  "DocInk": {
   "type": "object",
   "description": "A pen stroke, drawn by a person. Don't write these.",
   "properties": {
    "id": {
     "type": "string",
     "description": "required: unique on its page"
    },
    "kind": {
     "const": "ink",
     "description": "required: `\"ink\"`"
    },
    "points": {
     "type": "array",
     "items": {
      "type": "number",
      "minimum": -1.7976931348623157e+308,
      "maximum": 1.7976931348623157e+308
     },
     "minItems": 3,
     "description": "required: x, y and pressure (0 to 1) of each point, from the corner (`x`, `y`)"
    },
    "size": {
     "type": "number",
     "maximum": 200,
     "exclusiveMinimum": 0,
     "description": "the pen's width"
    },
    "color": {
     "type": "string",
     "pattern": "^\\s*(?:(#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,20}|([rR][gG][bB][aA]?|[hH][sS][lL][aA]?)\\(\\s*[-\\d.]+%?([dD][eE][gG])?\\s*(,\\s*[-\\d.]+%?\\s*){2,3}\\)))\\s*$",
     "description": "its color"
    },
    "opacity": {
     "type": "number",
     "exclusiveMinimum": 0,
     "exclusiveMaximum": 1,
     "description": "below 1: a highlighter's, which what is under it shows through"
    },
    "x": {
     "type": "number",
     "minimum": -1.7976931348623157e+308,
     "maximum": 1.7976931348623157e+308,
     "description": "required: the corner of its box"
    },
    "y": {
     "type": "number",
     "minimum": -1.7976931348623157e+308,
     "maximum": 1.7976931348623157e+308,
     "description": "required: as `x`"
    }
   },
   "required": [
    "id",
    "kind",
    "points",
    "x",
    "y"
   ],
   "additionalProperties": false
  },
  "DocSticker": {
   "type": "object",
   "description": "A sticker: one emoji, or one of CoCalc's icons, shown without a frame. It needs `emoji` or `icon`.",
   "properties": {
    "id": {
     "type": "string",
     "description": "required: unique on its page"
    },
    "kind": {
     "const": "sticker",
     "description": "required: `\"sticker\"`"
    },
    "emoji": {
     "type": "string",
     "pattern": "^[^A-Za-z\\p{Cc}]*[^A-Za-z\\p{Cc}\\s][^A-Za-z\\p{Cc}]*$",
     "description": "one emoji"
    },
    "icon": {
     "type": "string",
     "pattern": "^[a-z0-9][a-z0-9-]{0,63}$",
     "description": "one of CoCalc's icons, by name (a converted CoCalc board), with `color`"
    },
    "color": {
     "type": "string",
     "pattern": "^\\s*(?:(#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,20}|([rR][gG][bB][aA]?|[hH][sS][lL][aA]?)\\(\\s*[-\\d.]+%?([dD][eE][gG])?\\s*(,\\s*[-\\d.]+%?\\s*){2,3}\\)))\\s*$",
     "description": "an icon's color"
    },
    "x": {
     "type": "number",
     "minimum": -1.7976931348623157e+308,
     "maximum": 1.7976931348623157e+308,
     "description": "its position: leave it out, and the board places it"
    },
    "y": {
     "type": "number",
     "minimum": -1.7976931348623157e+308,
     "maximum": 1.7976931348623157e+308,
     "description": "as `x`"
    },
    "w": {
     "type": "number",
     "minimum": 8,
     "maximum": 4000,
     "description": "its width (default 64)"
    }
   },
   "required": [
    "id",
    "kind"
   ],
   "additionalProperties": false,
   "anyOf": [
    {
     "required": [
      "emoji"
     ]
    },
    {
     "required": [
      "icon"
     ]
    }
   ]
  },
  "DocAsk": {
   "type": "object",
   "description": "A question for the person reading the board: checkboxes, radio buttons, a list to choose from, a text, a number or a scale. Its answer is kept in it, as `answer`: given on the board with its controls, or written by a host's submission or `sagebrush board answers --apply`.",
   "properties": {
    "id": {
     "type": "string",
     "description": "required: unique on its page (an answer names it)"
    },
    "kind": {
     "const": "ask",
     "description": "required: `\"ask\"`"
    },
    "title": {
     "type": "string",
     "description": "a heading (plain text, math allowed)"
    },
    "text": {
     "type": "string",
     "description": "the question: Markdown with math (`$...$`)"
    },
    "input": {
     "enum": [
      "check",
      "radio",
      "choice",
      "text",
      "number",
      "scale"
     ],
     "description": "required: how it is answered: `check` (any of `options`, or without them one yes/no box), `radio` (one of `options`), `choice` (one of `options`, from a list: for many), `text`, `number` or `scale` (a whole number from `min` to `max`)"
    },
    "options": {
     "type": "array",
     "items": {
      "anyOf": [
       {
        "type": "string"
       },
       {
        "$ref": "#/$defs/AskChoice"
       }
      ]
     },
     "description": "`check`, `radio` and `choice`: what may be chosen; each a text, or `{ \"value\": ..., \"label\": ... }` to keep its answers when its words change"
    },
    "required": {
     "type": "boolean",
     "description": "`true`: it must be answered before the answers are sent"
    },
    "min": {
     "type": "number",
     "minimum": -1.7976931348623157e+308,
     "maximum": 1.7976931348623157e+308,
     "description": "`number`: the least it takes; `scale`: its first value (default 1)"
    },
    "max": {
     "type": "number",
     "minimum": -1.7976931348623157e+308,
     "maximum": 1.7976931348623157e+308,
     "description": "`number`: the most it takes; `scale`: its last value (default 5)"
    },
    "step": {
     "type": "number",
     "minimum": -1.7976931348623157e+308,
     "maximum": 1.7976931348623157e+308,
     "description": "`number`: the step between the values it takes"
    },
    "low": {
     "type": "string",
     "description": "`scale`: the words at its low end (\"disagree\")"
    },
    "high": {
     "type": "string",
     "description": "`scale`: the words at its high end (\"agree\")"
    },
    "lines": {
     "type": "number",
     "minimum": -1.7976931348623157e+308,
     "maximum": 1.7976931348623157e+308,
     "description": "`text`: how many lines its field shows (default 1)"
    },
    "note": {
     "type": "string",
     "description": "the reader's answer in their own words (plain text, English or any language): beside the answer, or in place of it. A question with a note that is not only spaces counts as answered"
    },
    "answer": {
     "anyOf": [
      {
       "type": "string"
      },
      {
       "type": "number",
       "minimum": -1.7976931348623157e+308,
       "maximum": 1.7976931348623157e+308
      },
      {
       "type": "boolean"
      },
      {
       "type": "array",
       "items": {
        "type": "string"
       }
      }
     ],
     "description": "the answer given: for `check` the values chosen (a list; `true` or `false` without options), for `radio` and `choice` the value chosen, for `text` a string, for `number` and `scale` a number"
    },
    "check": {
     "type": "string",
     "description": "code in the board's language that decides whether an answer is right (Python and Sage boards): the answer is bound to `answer`, in a scope of its own that sees the board's names (the board's code runs again after it, so what it changes doesn't last); the value of its last expression is the verdict: `True` (right), `False` (wrong), or a string (wrong, and the string, Markdown with math, is shown). Run when the reader presses Check, within `checkMs`"
    },
    "checkMs": {
     "type": "integer",
     "minimum": 1,
     "maximum": 10000,
     "description": "the most milliseconds its check, or a computed hint, may run (a whole number, 1 to 10000; default 2000)"
    },
    "hints": {
     "type": "array",
     "items": {
      "anyOf": [
       {
        "type": "string"
       },
       {
        "$ref": "#/$defs/AskHintCode"
       }
      ]
     },
     "description": "hints, one more shown after each wrong attempt: Markdown, or `{ \"code\": ... }`, run as the check is, its value a string (Markdown)"
    },
    "next": {
     "$ref": "#/$defs/AskNext",
     "description": "where to go after an attempt: the id of a note on this page, for `right` and for `wrong`"
    },
    "decide": {
     "type": "array",
     "items": {
      "$ref": "#/$defs/AskDecide"
     },
     "description": "what the reader's own words (`note`) may show, for the host to decide among (at most 32): each a self-describing name, such as a misconception, and where to go if it is the one (web/board-host-protocol.md, \"Deciding\")"
    },
    "example": {
     "anyOf": [
      {
       "type": "string"
      },
      {
       "type": "number",
       "minimum": -1.7976931348623157e+308,
       "maximum": 1.7976931348623157e+308
      },
      {
       "type": "boolean"
      },
      {
       "type": "array",
       "items": {
        "type": "string"
       }
      }
     ],
     "description": "an answer to try its check with (`sagebrush board try` runs it)"
    },
    "attempts": {
     "type": "integer",
     "minimum": 0,
     "maximum": 1.7976931348623157e+308,
     "description": "how many times its answer was checked (written by Sagebrush)"
    },
    "wrongAttempts": {
     "type": "integer",
     "minimum": 0,
     "maximum": 1.7976931348623157e+308,
     "description": "how many of those were wrong: one more hint is shown after each (written by Sagebrush)"
    },
    "result": {
     "enum": [
      "right",
      "wrong",
      "error"
     ],
     "description": "the last check's verdict: `right`, `wrong` or `error` (written by Sagebrush)"
    },
    "detail": {
     "type": "string",
     "description": "Markdown shown only when zoomed in"
    },
    "color": {
     "type": "string",
     "pattern": "^\\s*(?:(#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,20}|([rR][gG][bB][aA]?|[hH][sS][lL][aA]?)\\(\\s*[-\\d.]+%?([dD][eE][gG])?\\s*(,\\s*[-\\d.]+%?\\s*){2,3}\\)))\\s*$",
     "description": "a color"
    },
    "x": {
     "type": "number",
     "minimum": -1.7976931348623157e+308,
     "maximum": 1.7976931348623157e+308,
     "description": "its position: leave it out, and the board places it"
    },
    "y": {
     "type": "number",
     "minimum": -1.7976931348623157e+308,
     "maximum": 1.7976931348623157e+308,
     "description": "as `x`"
    },
    "w": {
     "type": "number",
     "minimum": -1.7976931348623157e+308,
     "maximum": 1.7976931348623157e+308,
     "description": "its width (default 320)"
    },
    "h": {
     "type": "number",
     "minimum": -1.7976931348623157e+308,
     "maximum": 1.7976931348623157e+308,
     "description": "its height (default: as tall as what it shows)"
    }
   },
   "required": [
    "id",
    "kind",
    "input"
   ],
   "additionalProperties": false
  },
  "AskChoice": {
   "type": "object",
   "description": "One of a question's options, whose `value` its answer names: its `label` (default: the value) is what the reader sees.",
   "properties": {
    "value": {
     "type": "string",
     "description": "required: what an answer says when this is chosen"
    },
    "label": {
     "type": "string",
     "description": "what the reader sees (Markdown with math; default: `value`)"
    }
   },
   "required": [
    "value"
   ],
   "additionalProperties": false
  },
  "AskHintCode": {
   "type": "object",
   "description": "A hint computed from the reader's answer.",
   "properties": {
    "code": {
     "type": "string",
     "description": "required: code run as the question's check is, `answer` bound; its value, a string, is the hint (Markdown)"
    }
   },
   "required": [
    "code"
   ],
   "additionalProperties": false
  },
  "AskNext": {
   "type": "object",
   "description": "Where a question leads after an attempt: notes on its page, by id.",
   "properties": {
    "right": {
     "type": "string",
     "description": "the note to go to after a right answer"
    },
    "wrong": {
     "type": "string",
     "description": "the note to go to after a wrong one"
    }
   },
   "additionalProperties": false
  },
  "AskDecide": {
   "type": "object",
   "description": "One of the things a reader's own words may show, which the host decides among.",
   "properties": {
    "name": {
     "type": "string",
     "description": "required: what it is, in words joined by hyphens, at least three (`confuses-transitive-with-2-transitive`): the name says what it means"
    },
    "about": {
     "type": "string",
     "description": "Markdown that makes the name clearer (a rubric), if it needs that"
    },
    "next": {
     "type": "string",
     "description": "the id of an item on this page to go to when it is the one"
    }
   },
   "required": [
    "name"
   ],
   "additionalProperties": false
  },
  "DocEdge": {
   "type": "object",
   "description": "An edge between two items on a page, drawn as an arrow from `from` to `to`.",
   "properties": {
    "from": {
     "type": "string",
     "description": "required: an item's id"
    },
    "to": {
     "type": "string",
     "description": "required: an item's id"
    },
    "label": {
     "type": "string",
     "description": "a label on it (plain text)"
    },
    "hidden": {
     "type": "boolean",
     "description": "`true`: not drawn, only used to lay out (to place one box below another)"
    },
    "arrow": {
     "enum": [
      "none",
      "both"
     ],
     "description": "arrowheads: at the end (when left out), `none`, or `both` ends"
    },
    "line": {
     "enum": [
      "dotted",
      "thick"
     ],
     "description": "`dotted` or `thick` (default: a thin line)"
    }
   },
   "required": [
    "from",
    "to"
   ],
   "additionalProperties": false
  },
  "DocStep": {
   "type": "object",
   "description": "A step of a tour: the camera shows these items while the caption explains them.",
   "properties": {
    "focus": {
     "anyOf": [
      {
       "type": "string"
      },
      {
       "type": "array",
       "items": {
        "type": "string"
       }
      }
     ],
     "description": "required: an item's id, or several"
    },
    "say": {
     "type": "string",
     "description": "the caption (Markdown with math)"
    }
   },
   "required": [
    "focus"
   ],
   "additionalProperties": false
  },
  "SlideRect": {
   "type": "object",
   "description": "A slide's card on its page, in board coordinates.",
   "properties": {
    "x": {
     "type": "number",
     "minimum": -1.7976931348623157e+308,
     "maximum": 1.7976931348623157e+308,
     "description": "required: its left edge"
    },
    "y": {
     "type": "number",
     "minimum": -1.7976931348623157e+308,
     "maximum": 1.7976931348623157e+308,
     "description": "required: its top edge"
    },
    "w": {
     "type": "number",
     "maximum": 1.7976931348623157e+308,
     "exclusiveMinimum": 0,
     "description": "required: its width"
    },
    "h": {
     "type": "number",
     "maximum": 1.7976931348623157e+308,
     "exclusiveMinimum": 0,
     "description": "required: its height (16:9 with `w`, say)"
    }
   },
   "required": [
    "x",
    "y",
    "w",
    "h"
   ],
   "additionalProperties": false
  },
  "PageBackground": {
   "type": "object",
   "description": "A page's background.",
   "properties": {
    "color": {
     "type": "string",
     "pattern": "^\\s*(?:(#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,20}|([rR][gG][bB][aA]?|[hH][sS][lL][aA]?)\\(\\s*[-\\d.]+%?([dD][eE][gG])?\\s*(,\\s*[-\\d.]+%?\\s*){2,3}\\)))\\s*$",
     "description": "a color: on a slide's card, or behind the whole board"
    },
    "image": {
     "type": "string",
     "pattern": "^[\\w-]{1,100}$",
     "description": "a picture's name in `images` (letters, digits, `_` and `-`, at most 100 characters), on a slide's card"
    }
   },
   "additionalProperties": false
  },
  "ImageInfo": {
   "type": "object",
   "description": "A picture a note shows, by its name in the document's `images`.",
   "properties": {
    "w": {
     "type": "number",
     "maximum": 1.7976931348623157e+308,
     "exclusiveMinimum": 0,
     "description": "required: its width in pixels"
    },
    "h": {
     "type": "number",
     "maximum": 1.7976931348623157e+308,
     "exclusiveMinimum": 0,
     "description": "required: its height in pixels"
    },
    "src": {
     "type": "string",
     "anyOf": [
      {
       "pattern": "^https:\\/\\/[^\\s\"'<>\\\\]+$",
       "description": "an https: address"
      },
      {
       "pattern": "^[dD][aA][tT][aA]:[iI][mM][aA][gG][eE]\\/([pP][nN][gG]|[jJ][pP][eE]?[gG]|[wW][eE][bB][pP]|[gG][iI][fF]);[bB][aA][sS][eE]64,([A-Za-z0-9+/=\\s]*)$",
       "description": "a data: URL of a PNG, JPEG, GIF or WebP picture (base64)"
      },
      {
       "pattern": "^[dD][aA][tT][aA]:[iI][mM][aA][gG][eE]\\/[sS][vV][gG]\\+[xX][mM][lL](?:;[cC][hH][aA][rR][sS][eE][tT]=[uU][tT][fF]-8)?(;[bB][aA][sS][eE]64)?,([\\s\\S]*)$",
       "description": "a data: URL of an SVG picture (base64, or its text percent-encoded; kept as base64), shown only as a picture: nothing in it runs or loads"
      }
     ],
     "description": "its bytes, which a file needs to show the picture: a `data:` URL (PNG, JPEG, GIF, WebP or SVG), or an `https:` address"
    }
   },
   "required": [
    "w",
    "h"
   ],
   "additionalProperties": false
  },
  "DocNode": {
   "description": "An item: a note, a group, ink, a sticker or a question, as its `kind` says (a note's `kind` is `\"note\"`, or left out).",
   "anyOf": [
    {
     "$ref": "#/$defs/DocNote"
    },
    {
     "$ref": "#/$defs/DocGroup"
    },
    {
     "$ref": "#/$defs/DocInk"
    },
    {
     "$ref": "#/$defs/DocSticker"
    },
    {
     "$ref": "#/$defs/DocAsk"
    }
   ]
  }
 }
};
