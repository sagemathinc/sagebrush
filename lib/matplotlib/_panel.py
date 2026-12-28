"""matplotlib._panel: how pyplot's figures draw their axes: _graphics.Panel with what only they have, ticks that are turned,
restyled (tick_params), minor or of several lines, axis labels beside them, axes above and colorbars."""
import math

from _graphics import (_BOLD, _esc, _fill, _fmt, _mathdefault_svg, _mpl_log_format, _rich, _strip_tags, _tick_angle,
                       _ytick_turned, _anchor, _inside, _z_of, _none_ordered, Panel as _Panel)


class Panel(_Panel):
    """A panel as pyplot's Axes draw it."""

    @staticmethod
    def _label_width(s, ts, bold=False):
        """a tick label's width in pixels: as matplotlib's renderer measures DejaVu Sans (its metrics, where pyplot's
        are loaded), else 0.6 em a character"""
        t = _strip_tags(s)
        try:
            from matplotlib._tight_layout import text_metrics
            return max(text_metrics(line, ts * 0.72, 100, bold)[0] for line in t.split("\n"))
        except Exception:
            return 0.6 * ts * len(t)

    def _places(self, P, given):
        """What isn't an artist added, by its zorder among those that are, as matplotlib's Axes draws all it holds: the
        frame 2.5, the axes (the ticks, their labels, the axis labels) at axisbelow's level, the titles 3, the legend 5, each
        after what else is at the same one: {part: zorder}, in the order of those at the same one, without the frame and the
        axes where nothing of another zorder meets them; None where all of it is right as it was added (given: it isn't,
        something has a zorder of its own)"""
        o, prims = self.options, self.primitives
        if o.get("as_added"):  # (a figure of MATLAB's)
            return {} if given else None
        level, shown = o.get("grid_level") or 0.5, o.get("axes", True)
        titles = (o.get("title_z") or [3]) if o.get("title") else []
        legend = [o.get("legend_z", 5)] if o.get("legend") is not False else []
        if None in titles or None in legend or given and any(_z_of(p) is None for p in prims):
            _none_ordered()
        labels = [a for a in "xy" if shown and o.get(a + "label")]
        # (a frame wider than usual shows what is drawn over its inner half; ticks or their labels inside the plot area)
        wide = o.get("frame_width", 0.8) > 1.2
        # (an x tick label's place, (ha, va, rotation_mode): beyond the axis's edge unless va or the mode moves it)
        inside = any(g[2] != "out" or g[3] < 0 for g in (o.get("tick_geo") or {}).values()) \
            or any(q[1] is not None or q[2] != "default" for q in (o.get("xtick_place"), o.get("xminor_place")) if q)
        if not given:
            def turn(k):
                q = prims[k].options
                return 0 if q.get("under") else 3 if q.get("clip") is False else 2
            # (as added: what is under the rest, the grid unless it is above, the clipped, the unclipped, the titles, the legend)
            drawn = [(_z_of(prims[k]), k) for k in sorted(range(len(prims)), key=turn)]
            if o.get("grid"):
                drawn.insert(len(drawn) if o.get("grid_above") else sum(1 for p in prims if p.options.get("under")), (level, -1))
            drawn += [(z, len(prims)) for z in titles + legend]
            # (an axis label moved in, or a text beside the plot area, where the labels are)
            if not any(a > b for a, b in zip(drawn, drawn[1:])) and not (shown and (wide or inside)) \
                    and not any(o.get(a + "label_pad", 0) < -4 for a in labels) \
                    and not (labels and any(self._reaches_out(p, P) for p in prims)):
                return None
        # (the lowest of what isn't cut at the Axes' edges)
        low = min((_z_of(p) for p in prims if p.options.get("clip") is False or p.options.get("under")), default=math.inf)
        parts = {}
        if shown and (wide or low <= 2.5):
            parts["frame"] = 2.5
        if shown and (inside or low <= level):
            parts["axes"] = level
        if labels:
            parts["labels"] = level
        parts.update({("title", k): z for k, z in enumerate(titles)})
        if legend:
            parts["legend"] = legend[0]
        return parts

    @staticmethod
    def _reaches_out(p, P):
        # (whether p is a text placed beside the plot area, where the axis labels are)
        if p.kind != "text" or p.options.get("clip") is not False or p.x is None or p.y is None:
            return False
        P = P.of(p)
        return not _inside(P, _anchor(P, p.x, p.y, p.options))

    def _font(self, a, what):
        # (the minor tick labels' size: their own, else the major ones')
        own = self.options.get(a + "minor_size") if what == "minor" else None
        return float(own) if own is not None else _Panel._font(self, a, "tick" if what == "minor" else what)

    def _placed(self, s, ts, rot, bold, place, below):
        """(dx, dy): how far right of its tick, and farther from the plot area than its anchor, an x tick label's middle is
        with matplotlib's place, (ha, va, rotation_mode): the turned box aligned there, or ('anchor') the upright one, then
        turned about the anchor; va None: the usual, the box beyond the anchor"""
        ha, va, mode = place
        c, n = math.cos(math.radians(rot)), math.sin(math.radians(rot))
        w, h = self._drawn_width(s, ts, bold), 1.05 * ts + self._more_lines(s, ts, bold)
        out = -1 if below else 1  # (beyond the anchor, up the page)
        up = {None: out, "top": -1, "bottom": 1, "baseline": 1}.get(va, 0) / 2
        side = {"left": 0.5, "right": -0.5}.get(ha, 0.0)
        low = 0.24 * ts if va == "baseline" else 0.0  # (the baseline, above the box's bottom)
        high = self._tick_height(s, ts, rot, bold)
        if va == "center_baseline":
            # (the anchor below the box's top, the turned one's too, by half of what is above the last line's baseline)
            h = self._tick_height(s, ts, 0, bold) - (0.05 * ts if rot else 0)
            low = ((h if mode == "anchor" else high) - (h - 0.24 * ts)) / 2
        if mode == "anchor":
            x, y = side * w, up * h - low
            x, y = x * c - y * n, x * n + y * c
        else:
            x, y = side * (w * abs(c) + h * abs(n)), up * high - low
        return x, y * out

    @staticmethod
    def _letters(place, ts, rot):
        # (a turned label's text is drawn by the middle of its letters ("central"), 0.086 of its size below the middle of
        # matplotlib's box: how far right and down the page to draw one of va='center_baseline' for it to be there)
        d, t = 0.086 * ts if rot and place[1] == "center_baseline" else 0.0, math.radians(rot)
        return -d * math.sin(t), -d * math.cos(t)

    def _x_label_svg(self, s, x, y, ts, rot, bold, kind, more=""):
        """an x tick label below its anchor (x, y), as its place (_placed) has it"""
        place = self.options["x%s_place" % kind]
        (dx, dy), (lx, ly) = self._placed(s, ts, rot, bold, place, True), self._letters(place, ts, rot)
        return self._tick_text(s, x + dx + lx, y + dy + ly + (0 if rot else 0.8 * ts - self._tick_height(s, ts, 0, bold) / 2), ts, rot, bold, more)

    def _tick_reach(self, a, kind="major"):
        # (tick_geo, matplotlib's tick_params length, width, direction and pad: how far out of the plot area axis a's
        # ticks end, and their labels begin, in points; None: as usual)
        g = (self.options.get("tick_geo") or {}).get((a, kind))
        if g is None:
            return None
        out = g[0] * {"in": 0.0, "inout": 0.5, "out": 1.0}[g[2]]
        return out, out + g[3]

    def _tick_shift(self, a, kind="major"):
        # (how much farther from the plot area than usual (matplotlib's 7 points) its tick labels are, px)
        g = self._tick_reach(a, kind)
        return 0.0 if g is None else (g[1] - 7.0) * 100 / 72

    def _ytick_gap(self, kind="major"):
        # (the px between the plot area and the y tick labels: 6 usually, matplotlib's own distance with tick_geo)
        g = self._tick_reach("y", kind)
        return 6 if g is None else g[1] * 100 / 72

    def _xtick_base(self, ts, kind="major"):
        # (how far below the plot area the baseline of the x tick labels is, px, likewise)
        g = self._tick_reach("x", kind)
        return ts * 1.43 if g is None else g[1] * 100 / 72 + 0.76 * ts

    def _xtick_top(self, ts, kind="major"):
        # (how far above the plot area the x tick labels drawn above it begin, px)
        g = self._tick_reach("x", kind)
        return 0.7 * ts if g is None else g[1] * 100 / 72

    def _minors_drawn(self, a, view):
        # (the minor ticks on axis a with their labels, [(value, label)]: with view, (lo, hi, log, major ticks' values), only
        # those in it and not at a major tick)
        given = self.options.get(a + "minor") or ()
        if view is None or not given:
            seq = self.options.get(a + "minor_seq")
            return [(v, s) for v, s in given] if seq is None else [(v, any(seq)) for v, _ in given]
        lo, hi, log, majors = view
        kept = self._minor_labels(a, getattr(self, "_majors", {}).get(a) or majors, lo, hi, log)
        return [(v, s) for v, s in kept if min(lo, hi) <= v <= max(lo, hi)]

    def _marks_reach(self, a, ticks, view=None):
        # (how far out of the plot area axis a's marks end, px; ticks: whether it has any major one; view: _minors_drawn's)
        o, out = self.options, 0.0
        if ticks and o.get(a + "tick_marks") is not False:
            out = self._tick_reach(a)[0]
        if o.get(a + "minor_marks") is not False and self._minors_drawn(a, view):
            out = max(out, self._tick_reach(a, "minor")[0])
        return out * 100 / 72

    def _x_label_boxes(self, xt, view):
        # ([(start, height)] of the x tick labels drawn on the axis's own side, major (xt) and minor, those in the view, (lo,
        # hi, log): how far out of the plot area each one's box starts and how high it is, px, as matplotlib measures it)
        o, out = self.options, []
        lo, hi, log = view
        ends = sorted((lo, hi))
        slack = 1e-9 * (ends[1] - ends[0])
        above = o.get("xaxis_side") == "top"
        for kind in ("tick", "minor"):
            rot, on = _tick_angle(o.get("x%s_rotation" % kind)), o.get("x%s_labels" % kind)
            if above and o.get("x%s_label2" % kind) is not None:
                on = bool(o["x%s_label2" % kind])
            if rot is None or on is False:
                continue
            g, bold = self._tick_reach("x", "major" if kind == "tick" else kind), o.get("x%s_weight" % kind) == "bold"
            ts, place = self._font("x", kind), o.get("x%s_place" % kind)
            labs = xt if kind == "tick" else self._minors_drawn("x", view + ([v for v, _ in xt],))
            for v, s in labs:
                if ends[0] - slack <= v <= ends[1] + slack:
                    start, high = 0.7 * ts if g is None else g[1] * 100 / 72, self._tick_height(s, ts, rot, bold) if s else 0.0
                    if place and s:
                        start += self._placed(s, ts, rot, bold, place, not above)[1] - high / 2
                    out.append((start, high))
        return out

    def _x_room(self, xt, view):
        # (the room beside the x axis its label starts beyond: what its ticks and their labels take; the usual where all are
        # upright, of one line, with matplotlib's usual ticks; hidden ones take none)
        o, ts = self.options, self._font("x", "tick")
        geo = self._tick_reach("x") is not None
        boxes = self._x_label_boxes(xt, view)
        if not geo and not self._x_unusual(xt) and (any(h for _, h in boxes) if xt else not o.get("xminor")):
            return ts * 1.75 if xt else 4
        marks = self._marks_reach("x", bool(xt), view + ([v for v, _ in xt],)) if geo else \
            3.5 * 100 / 72 if xt and o.get("xtick_marks") is not False else 0.0
        return max([marks] + [a + h for a, h in boxes])

    def _x_unusual(self, xt):
        # (whether an x tick label is turned, or has more lines than one)
        o = self.options
        return bool(_tick_angle(o.get("xtick_rotation")) or _tick_angle(o.get("xminor_rotation")) or o.get("xtick_place")
                    or o.get("xminor_place") or o.get("xminor") and self._font("x", "minor") != self._font("x", "tick")
                    or any("\n" in s for _, s in xt) or any("\n" in s for _, s in o.get("xminor") or () if s))

    def _tick_height(self, s, ts, rot, bold=False):
        # (how high an x tick label's box is, turned or upright, px)
        return self._turned_height(s, ts, rot, bold) if rot else 1.05 * ts + self._more_lines(s, ts, bold)

    def _more_lines(self, s, ts, bold=False):
        # (how much higher than one line a label of several is, px)
        return self._text_extent(s, ts, bold)[2] - self._text_extent("0", ts, bold)[2] if "\n" in s else 0.0

    def _tick_text(self, s, x, y, ts, rot, bold=False, more=""):
        """an x tick label s (SVG) centered at x: upright, its (first) baseline at y; turned rot degrees, its middle at y; its
        lines each a text"""
        lines = s.split("\n")
        if any(line.count("<tspan") != line.count("</tspan>") for line in lines):
            lines = [s.replace("\n", " ")]  # (markup over the end of a line)
        step = self._more_lines(s, ts, bold) / (len(lines) - 1) if len(lines) > 1 else 0.0
        c, n = math.cos(math.radians(rot)), math.sin(math.radians(rot))
        out = []
        for i, line in enumerate(lines):
            d = (i - (len(lines) - 1) / 2) * step if rot else i * step
            px, py = (_fmt(x + d * n), _fmt(y + d * c)) if rot else (_fmt(x), _fmt(y + d))
            turn = ' dominant-baseline="central" transform="rotate(%s %s %s)"' % (_fmt(-rot), px, py) if rot else ""
            out.append('<text x="%s" y="%s" text-anchor="middle"%s%s>%s</text>' % (px, py, turn, more, line))
        return "".join(out)

    def _turned_height(self, s, ts, rot, bold=False):
        t = math.radians(rot)
        return self._drawn_width(s, ts, bold) * abs(math.sin(t)) + (ts + self._more_lines(s, ts, bold)) * abs(math.cos(t))

    def _top_label_svg(self, s, x, P, ts, rot, kind="major", more=""):
        """an x tick label above the plot area, as matplotlib's label2: its box from 7 points (0.7 tick sizes) above
        the axes, turned by rot as a bottom label is, the turned box's bottom there"""
        far = self._xtick_top(ts, kind)
        place = self.options.get("xtick_place" if kind == "major" else "xminor_place")
        if place:
            bold = self.options.get("xtick_weight" if kind == "major" else "xminor_weight") == "bold"
            (dx, dy), (lx, ly) = self._placed(s, ts, rot, bold, place, False), self._letters(place, ts, rot)
            y = P.top - far - dy + ly
            return self._tick_text(s, x + dx + lx, y if rot else y + 0.8 * ts - self._tick_height(s, ts, 0, bold) / 2, ts, rot, bold, more)
        if rot:
            t = math.radians(rot)
            bold = self.options.get("xtick_weight" if kind == "major" else "xminor_weight") == "bold"
            H = self._label_width(s, ts, bold) * abs(math.sin(t)) + (1.03 * ts + self._more_lines(s, ts, bold)) * abs(math.cos(t))
            cy = P.top - far - H / 2
            return self._tick_text(s, x, cy, ts, rot, bold, more)
        return self._tick_text(s, x, P.top - far - 0.24 * ts - self._more_lines(s, ts), ts, 0, False, more)

    def _top_labels_room(self, xt, minor=(), upright=False, real=False):
        """the height above the plot area x tick labels drawn above it take (labeltop, major and minor), as drawn, or as if
        upright: 0 for none; real: of those of va='center_baseline', which reach into it, what is above it"""
        o = self.options
        room = 0
        for on, labs, rot, heavy, far, ts, place in (
                (o.get("xtick_labels_top"), [s for _, s in xt], o.get("xtick_rotation"), o.get("xtick_weight") == "bold", self._xtick_top(self._font("x", "tick")),
                 self._font("x", "tick"), o.get("xtick_place")),
                (o.get("xminor_labels_top"), [s for _, s in minor if s], o.get("xminor_rotation"), o.get("xminor_weight") == "bold",
                 self._xtick_top(self._font("x", "minor"), "minor"), self._font("x", "minor"), o.get("xminor_place"))):
            rot = float(rot or 0) % 360
            if not on or not labs or not math.isfinite(rot):
                continue
            if real and place and place[1:] == ("center_baseline", "default"):
                room = max(room, max(far + self._placed(s, ts, rot, heavy, place, False)[1] + self._tick_height(s, ts, rot, heavy) / 2 for s in labs))
                continue
            t = math.radians(0 if upright else rot)
            w, more = max(self._label_width(s, ts, heavy) for s in labs), max(self._more_lines(s, ts, heavy) for s in labs)
            room = max(room, far + w * abs(math.sin(t)) + (1.03 * ts + more) * abs(math.cos(t)))
        return room

    def _ylabel_lost(self, yt, lo, hi, log):
        # Whether the y label is drawn nowhere and takes no room: matplotlib places it from its tick labels' boxes, nan
        # when a shown one (major or minor, in the view) is turned a non-finite angle, and leaves it out
        o = self.options
        if not o.get("ylabel"):
            return False
        if any(s for _, s in yt) and self._ylabels_shown(False) and _tick_angle(o.get("ytick_rotation")) is None:
            return True
        if o.get("yminor") and o.get("yminor_labels") is not False and _tick_angle(o.get("yminor_rotation")) is None:
            majors = getattr(self, "_majors", {}).get("y") or [v for v, _ in yt]
            return any(lab and min(lo, hi) <= v <= max(lo, hi) for v, lab in self._minor_labels("y", majors, lo, hi, log))
        return False

    def _yroom(self, yt, lo, hi, log):
        # The room a y axis's tick labels take beside it, their pad included, as (labels, upright): labels, the drawn
        # ones' (major, and minor ones turned, each turned its own angle; 4 for none), upright, the major ones' as if
        # upright (left hidden ones take that, as before rotation counted)
        o = self.options
        ts = self._font("y", "tick")
        # (each label's room: its distance from the plot area, its width and 4 units)
        gap, near = self._ytick_gap() + 4, self._ytick_gap("minor") + 4
        up = max([len(_strip_tags(s)) for _, s in yt] + [1]) * ts * 0.61 + gap if yt else 4
        rot = _tick_angle(o.get("ytick_rotation"))
        rooms = [4]
        if yt and self._ylabels_shown():
            rooms += [up] if not rot else [self._turned_room(s, ts, rot) + gap for _, s in yt]
        mrot = _tick_angle(o.get("yminor_rotation"))
        if o.get("yminor") and o.get("yminor_labels") is not False and (mrot or (mrot == 0 and o.get("frame_hidden"))):
            # (minor labels set (set_yticks(minor=True)) and turned, those in the view: their turned room; upright ones
            # none, as before rotation counted, but on a frameless pie's Axes (frame_hidden), with no other room, their
            # upright room, so that they stay on the canvas)
            majors = getattr(self, "_majors", {}).get("y") or [v for v, _ in yt]
            ts = self._font("y", "minor")
            rooms += [(self._turned_room(lab, ts, mrot) if mrot else len(_strip_tags(lab)) * ts * 0.61) + near
                      for v, lab in self._minor_labels("y", majors, lo, hi, log) if lab and min(lo, hi) <= v <= max(lo, hi)]
        if self._tick_reach("y") is not None:
            # (the ticks' own room; of hidden labels only that)
            out = self._marks_reach("y", bool(yt))
            return max(rooms + [out]), max(up if self._ylabels_shown() else 4, out)
        return max(rooms), up

    def _ytick_turned(self, s, ts, rot, x, y, right, bold=None):
        return _ytick_turned(s, rot, x, y, right, self._text_extent(s, ts, bold))

    def _turned_room(self, s, ts, rot):
        # (a label's box turned rot degrees, as matplotlib measures a turned Text: its width)
        w, _, h = self._text_extent(s, ts)
        t = math.radians(rot)
        return w * abs(math.cos(t)) + h * abs(math.sin(t))

    def _ylabel_measured(self, yt):
        # (a colorbar's; beside ticks that are changed, or whose labels are hidden or empty)
        return bool(self.options.get("colorbar") or self._tick_reach("y")
                    or yt and not (self._ylabels_shown() and any(s for _, s in yt)))

    def _ylabel_start(self, P, yt):
        # (how far from its bar a vertical colorbar's label starts, or pyplot's y label from the plot area, as matplotlib
        # places it: 4 points beyond the widest tick label drawn, major (7 points out: a tick's 3.5 and its pad's 3.5) or
        # minor (5.4), or the ticks where none is, measured, turned or not)
        o, pt = self.options, 100 / 72
        (reach, far), (_, near) = (self._tick_reach("y", k) or d for k, d in (("major", (3.5, 7.0)), ("minor", (2.0, 5.4))))
        end = self._marks_reach("y", bool(yt), (P.ylo, P.yhi, P.ylog, [v for v, _ in yt])) if self._tick_reach("y") else \
            reach * pt if yt and o.get("ytick_marks") is not False else 0.0
        sets = [(yt, "ytick", far)] if self._ylabels_shown() else []
        if o.get("yminor") and o.get("yminor_labels") is not False:
            majors = getattr(self, "_majors", {}).get("y") or [v for v, _ in yt]
            sets.append((self._minor_labels("y", majors, P.ylo, P.yhi, P.ylog), "yminor", near))
        lo, hi = sorted((P.ylo, P.yhi))
        slack = 1e-9 * (hi - lo)
        for labs, kind, out in sets:
            t, ts = _tick_angle(o.get(kind + "_rotation")), self._font("y", kind[1:])
            if t is None:
                continue
            c, n = abs(math.cos(math.radians(t))), abs(math.sin(math.radians(t)))
            for v, s in labs:
                if not s:  # (no label: from where it would start, as matplotlib's)
                    end = max(end, out * pt if lo - slack <= v <= hi + slack else 0.0)
                elif lo - slack <= v <= hi + slack:
                    bold = o.get(kind + "_weight") == "bold"
                    w, h = self._drawn_width(s, ts, bold), self._text_extent(s, ts, bold)[2]
                    end = max(end, out * pt + w * c + h * n)
        return end + 4 * pt

    def _drawn_width(self, s, ts, bold):
        # (the width of a tick label s (SVG) as drawn: math's sub- and superscripts at their own size, the zero-width
        # spaces that end them taking none)
        if "\n" in s:
            return max(self._drawn_width(line, ts, bold) for line in s.split("\n"))
        if "<" not in s:
            return self._text_extent(s, ts, bold)[0]
        import re
        w, sizes = 0.0, [1.0]
        for run in re.split(r"(<[^>]*>)", s.replace("\u200b", "")):
            if run.startswith("</"):
                sizes = sizes[:-1] or [1.0]
            elif run.startswith("<"):
                k = re.search(r'font-size="([\d.]+)%"', run)
                sizes.append(sizes[-1] * (float(k.group(1)) / 100 if k else 1.0))
            elif run:
                w += self._text_extent(run, ts * sizes[-1], bold)[0]
        return w

    def _minor_labels(self, a, majors, lo, hi, log):
        # The minor ticks set on axis a with their labels as drawn (SVG), [(value, label)]: none where a major tick is
        # (majors, those beyond the view too), within 1e-5 of the view (lo, hi) on the scale
        o = self.options
        ts = self._font(a, "minor")
        mrk = o.get("markup")
        bold = o.get(a + "minor_weight") == "bold"
        mrich = (lambda t: mrk.svg(t, ts)) if mrk else (lambda t: _rich(t, bold))
        tr = (lambda v: math.log10(v) if v > 0 else -math.inf) if log else (lambda v: v)
        tol = abs(tr(hi) - tr(lo)) * 1e-5
        kept = [(v, lab) for v, lab in o.get(a + "minor") or () if not (log and v <= 0) and not any(abs(tr(v) - tr(m)) <= tol for m in majors)]
        seq = o.get(a + "minor_seq")
        if seq is not None:  # (labels by position among the minor ticks left)
            kept = [(v, seq[i] if i < len(seq) else "") for i, (v, _) in enumerate(kept)]
        # (each label as drawn: the default formatter's none on a linear axis, the LogFormatter's on a log one)
        dflt = _mpl_log_format([v for v, _ in kept], lo, hi) if log else [""] * len(kept)
        return [(v, (_mathdefault_svg(d) if d else "") if lab is None else (mrich(lab) if lab else ""))
                for (v, lab), d in zip(kept, dflt)]

    def _mark(self, a, kind, sign, usual):
        # (a tick's mark from the axis's edge, outwards sign's way along the page: usual px long, or tick_geo's)
        g, go = (self.options.get("tick_geo") or {}).get((a, kind)), "v" if a == "x" else "h"
        if g is None or g[0::2][:2] == ((3.5, "out") if kind == "major" else (2.0, "out")):
            return go + _fmt(sign * usual)
        n = sign * g[0] * 100 / 72
        if g[2] == "inout":
            return ("m0 %s" if a == "x" else "m%s 0") % _fmt(-n / 2) + go + _fmt(n)
        return go + _fmt(-n if g[2] == "in" else n)

    def _tick_color(self, a, *part):
        # (tick_colors: the marks' and the labels' colors where given (matplotlib's tick_params), else the axis's)
        o = self.options
        return (o.get("tick_colors") or {}).get((a,) + part) or (
            None if part[-1] == "mark" else o.get(a + "tick_label_color")) or o.get(a + "tick_color")

    def _own(self, a, key, *part):
        # (the attributes of a minor tick's label or an offset text whose weight or color is not the major labels', which
        # their group has)
        o = self.options
        bold, c = o.get(key) == "bold", self._tick_color(a, *part)
        size = self._font(a, "minor") if part[0] == "minor" else None
        return ("" if size in (None, self._font(a, "tick")) else ' font-size="%s"' % _fmt(size)) + \
            ("" if bold == (o.get(a + "tick_weight") == "bold") else _BOLD if bold else ' font-weight="normal"') + \
            ("" if c == self._tick_color(a, "major", "label") else _fill(c or "currentColor"))

    def _title_lift(self, P, xt):
        # (how much higher the title is over x tick labels above the plot, major and minor, px)
        o, minor = self.options, []
        if o.get("xminor_labels_top") and o.get("xminor"):
            majors = getattr(self, "_majors", {}).get("x") or [v for v, _ in xt]
            minor = self._minor_labels("x", majors, P.xlo, P.xhi, P.xlog)
        room = self._top_labels_room(xt, minor, real=True)
        return room - 0.3 * self._font("x", "tick") if room else 0

    def _turned_margins(self, guess, base, top, bottom, w, h):
        o = self.options
        if o.get("xaxis_side") != "top" or o.get("xtick_labels_top") or o.get("xminor_labels_top"):
            # (turned x tick labels, or of several lines: room for them, and for the axis label below them; labels above the
            # plot (labeltop) have theirs there. The plot keeps half the height it has with upright ones; what is left over
            # reaches out of the box, as matplotlib's)
            xt = self.ticks(guess[0], guess[1], guess[4], o.get("xticks"), o.get("xticklabels"), 5)
            view = (guess[0], guess[1], guess[4])
            extra = max(0.0, self._x_room(xt, view) - base) if o.get("xaxis_side") != "top" else 0.0
            above, more = 0.0, 0.0
            if o.get("xtick_labels_top") or o.get("xminor_labels_top"):
                minor = self._minor_labels("x", [v for v, _ in xt], *view) if o.get("xminor_labels_top") and o.get("xminor") else []
                above = self._top_labels_room(xt, minor, True)
                full, real = self._top_labels_room(xt, minor), self._top_labels_room(xt, minor, real=True)
                if real < full:  # (what is above the plot, or more, up to matplotlib's margin there, 0.12 of the figure)
                    full = max(real, min(full, 0.12 * self._fig[1] - top))
                    above = min(above, full)
                more = max(0.0, full - above)
            most = max(0.0, (h - top - above - bottom) / 2)
            part = min(1.0, most / (extra + more)) if extra + more > 0 else 1.0
            self._top_room = above + more * part
            if extra > 0:
                bottom += extra * part
                guess = self.ranges(max(w - 70, 50), max(h - top - bottom, 50))
        return bottom, guess

    def _x_inside(self):
        # (whether x tick labels may reach into the plot area, by va= or rotation_mode=: drawn at the ticks' zorder then)
        o = self.options
        return any(q and (q[1] is not None or q[2] != "default") for q in (o.get("xtick_place"), o.get("xminor_place")))

    def _more_ticks(self, P, xt, yt, frame, ax_x, ax_y, out, tick, ytick, labels, ylabels):
        o = self.options
        ts, ys = self._font("x", "tick"), self._font("y", "tick")
        xs, yn = self._font("x", "minor"), self._font("y", "minor")
        right_y, yrot = o.get("yaxis_side") == "right", _tick_angle(o.get("ytick_rotation"))
        ygap, ynear = self._ytick_gap(), self._ytick_gap("minor")
        geo = o.get("tick_geo") or {}
        apart = o.get("tick_colors") or geo or o.get("xtick_label_color") or o.get("ytick_label_color")
        top_x = o.get("xaxis_side") == "top"
        # (the marks on the side that isn't the x axis's own)
        xfar = "bottom" if top_x else "top"
        xat = {"top": (P.top, -1), "bottom": (P.top + P.h, 1)}
        if o.get("xtick_" + xfar):
            for v, _ in xt:
                p = P.map(v, P.ylo, clamp=False)
                if p is not None:
                    tick.append("M%s %s%s" % (_fmt(p[0]), _fmt(xat[xfar][0]), self._mark("x", "major", xat[xfar][1], 4)))
        sides = [o.get(k) for k in ("ytick_left", "ytick_right", "ytick_labels_left", "ytick_labels_right")]
        if any(sides):
            # (tick_params(right=, labelright=), or a twin's or a colorbar's on the left: the side that isn't the axis's own)
            for v, s in yt:
                p = P.map(P.xlo, v, clamp=False)
                if p is None:
                    continue
                if sides[0]:
                    ytick.append("M%s %s%s" % (_fmt(P.left), _fmt(p[1]), self._mark("y", "major", -1, 4)))
                if sides[1]:
                    ytick.append("M%s %s%s" % (_fmt(P.left + P.w), _fmt(p[1]), self._mark("y", "major", 1, 4)))
                for on, x, right in ((sides[2], P.left - ygap, False), (sides[3], P.left + P.w + ygap, True)):
                    if on and yrot is not None:
                        ylabels.append(self._ytick_turned(s, ys, yrot, x, p[1], right) if yrot else
                                       '<text x="%s" y="%s" text-anchor="%s" dominant-baseline="middle">%s</text>' % (
                                           _fmt(x), _fmt(p[1]), "start" if right else "end", s))
        # (minor ticks set: shorter marks, 2 points to the major ticks' 3.5, as matplotlib's, with their labels; none
        # where a major tick is, within 1e-5 of the view on the scale)
        majors_all = getattr(self, "_majors", {})
        minors = {"x": tick, "y": ytick}
        if apart:  # (a path of their own: their color may be another)
            minors = {"x": [], "y": []}
        for a, majors in (("x", majors_all.get("x") or [v for v, _ in xt]), ("y", majors_all.get("y") or [v for v, _ in yt])):
            if not o.get(a + "minor"):
                continue
            lo_, hi_ = (P.xlo, P.xhi) if a == "x" else (P.ylo, P.yhi)
            kept = self._minor_labels(a, majors, lo_, hi_, P.xlog if a == "x" else P.ylog)
            mrot = float(o.get(a + "minor_rotation") or 0)
            mangle = _tick_angle(mrot)  # (None: non-finite, the labels drawn nowhere)
            mw, mt = self._own(a, a + "minor_weight", "minor", "label"), minors[a]
            heavy = o.get(a + "minor_weight") == "bold"
            for v, lab in kept:
                p = P.map(v, P.ylo, clamp=False) if a == "x" else P.map(P.xlo, v, clamp=False)
                if p is None or not (min(lo_, hi_) <= v <= max(lo_, hi_)):
                    continue
                for side, x, way in (("left", P.left, -1), ("right", P.left + P.w, 1)) if a == "y" else ():
                    if o.get("yminor_" + side):
                        mt.append("M%s %s%s" % (_fmt(x), _fmt(p[1]), self._mark("y", "minor", way, 2.3)))
                    if lab and o.get("yminor_labels_" + side) and mangle is not None:
                        ylabels.append(self._ytick_turned(lab, yn, mangle, x + way * ynear, p[1], way > 0, heavy).replace("<text", "<text" + mw, 1) if mangle else
                                       '<text x="%s" y="%s" text-anchor="%s" dominant-baseline="middle"%s>%s</text>' % (
                                           _fmt(x + way * ynear), _fmt(p[1]), "start" if way > 0 else "end", mw, lab))
                if a == "x":
                    if o.get("xminor_" + xfar):
                        mt.append("M%s %s%s" % (_fmt(p[0]), _fmt(xat[xfar][0]), self._mark("x", "minor", xat[xfar][1], 2.3)))
                    if o.get("xminor_marks") is not False:
                        mt.append("M%s %s%s" % (_fmt(p[0]), _fmt(P.top), self._mark("x", "minor", -1, 2.3)) if top_x else
                                  "M%s %s%s" % (_fmt(p[0]), _fmt(ax_y), self._mark("x", "minor", 1, 2.3 if frame else 1.7)))
                    shown, below = o.get("xminor_labels") is not False, o.get("xminor_labels") is not False
                    if top_x:
                        # (as the major ones there: above unless turned off, below for labelbottom=True)
                        shown = shown if o.get("xminor_label2") is None else o["xminor_label2"]
                        below = o.get("xminor_labels") is True
                    if lab and (shown if top_x else o.get("xminor_labels_top")) and mangle is not None:
                        # (labeltop for the minor ticks: their labels above the panel too, as matplotlib's label2)
                        labels.append(self._top_label_svg(lab, p[0], P, xs, mrot if mangle else 0, "minor", mw))
                    if lab and below and mangle is not None:
                        ly = (P.top + P.h if frame else min(max(ax_y, P.top), P.top + P.h)) + self._xtick_base(xs, "minor")
                        if o.get("xminor_place"):
                            labels.append(self._x_label_svg(lab, p[0], ly - xs * 0.8, xs, mangle, heavy, "minor", mw))
                            continue
                        if mangle:  # (turned as the major ones are)
                            ly += self._turned_height(lab, xs, mangle, heavy) / 2 - xs * 0.8
                        labels.append(self._tick_text(lab, p[0], ly, xs, mrot if mangle else 0, heavy, mw))
                elif right_y:
                    if o.get("yminor_marks") is not False:
                        mt.append("M%s %s%s" % (_fmt(P.left + P.w), _fmt(p[1]), self._mark("y", "minor", 1, 2.3)))
                    if lab and o.get("yminor_labels") is not False and mangle is not None:
                        ylabels.append(self._ytick_turned(lab, yn, mangle, P.left + P.w + ynear, p[1], True, heavy).replace("<text", "<text" + mw, 1) if mangle else
                                       '<text x="%s" y="%s" text-anchor="start" dominant-baseline="middle"%s>%s</text>' % (
                                           _fmt(P.left + P.w + ynear), _fmt(p[1]), mw, lab))
                else:
                    if o.get("yminor_marks") is not False:
                        mt.append("M%s %s%s" % (_fmt(ax_x), _fmt(p[1]), self._mark("y", "minor", -1, 2.3 if frame else 1.7)))
                    if lab and o.get("yminor_labels") is not False and mangle is not None:
                        lx = (P.left if frame else min(max(ax_x, P.left), P.left + P.w)) - ynear
                        ylabels.append(self._ytick_turned(lab, yn, mangle, lx, p[1], False, heavy).replace("<text", "<text" + mw, 1) if mangle else
                                       '<text x="%s" y="%s" text-anchor="end" dominant-baseline="middle"%s>%s</text>' % (
                                           _fmt(lx), _fmt(p[1]), mw, lab))
        # (matplotlib's offset texts: x at the right end below the tick labels, or above them when the x axis
        # is on top, as a top colorbar's; y above the axis's top)
        offs = getattr(self, "_offset_text", {})
        if offs.get("x") and (o.get("xtick_labels") is not False or o.get("xtick_labels_top")):
            # (beyond the labels on its side, or just beyond the axis where none are (labeltop only), as matplotlib's)
            far = max([a + h for a, h in self._x_label_boxes(xt, (P.xlo, P.xhi, P.xlog)) if h], default=None)
            if o.get("xaxis_side") == "top":
                oy = P.top - (0.0 if far is None else far) - ts * (0.15 if self._tick_reach("x") is None else 0.49)
            else:
                oy = P.top + P.h + (ts * 1.06 if far is None else far + ts * 1.15)
            labels.append('<text x="%s" y="%s" text-anchor="end"%s>%s</text>' % (
                _fmt(P.left + P.w), _fmt(oy), self._own("x", "offset_weight", "offset"), offs["x"]))
        # (ticks on the right, as a colorbar's: the y one above the axis's top right, right-aligned there, as
        # matplotlib's offset text position 'right')
        if offs.get("y") and (o.get("ytick_labels") is not False or sides[2] or sides[3]):
            ylabels.append('<text x="%s" y="%s" text-anchor="%s"%s>%s</text>' % (
                _fmt(P.left + P.w if right_y else P.left), _fmt(P.top - ys * 0.4), "end" if right_y else "start",
                self._own("y", "offset_weight", "offset"), offs["y"]))
        if not apart and getattr(self, "_marks_over", None) is None:
            return False
        to = out if getattr(self, "_marks_over", None) is None else self._marks_over
        for a, tk in (("x", tick), ("y", ytick)):
            for kind, d in (("major", tk), ("minor", minors[a])):
                if d:
                    g, usual = geo.get((a, kind)), 0.8 if kind == "major" else 0.6
                    to.append('<path d="%s" stroke="%s" stroke-width="%s"/>' % (
                        "".join(d), _esc(self._tick_color(a, kind, "mark") or "currentColor"),
                        "0.8" if g is None or g[1] == usual else _fmt(g[1] * 100 / 72)))
        for a, lb, size in (("x", labels, ts), ("y", ylabels, ys)):
            (to if a == "x" and self._x_inside() else out).append('<g font-size="%s"%s%s>%s</g>' % (_fmt(size), _BOLD if o.get(a + "tick_weight") == "bold" else "", _fill(self._tick_color(a, "major", "label")), "".join(lb)))
        return True
