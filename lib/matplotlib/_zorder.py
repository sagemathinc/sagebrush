"""An artist's zorder as matplotlib's Artist has it: its attribute zorder, get_zorder() and set_zorder(level), all three the
one its Axes draws it by (_graphics._z_order)."""


class Zordered:
    """an artist drawn by the zorder of its primitive, _prim (of its class's kind until one is set)"""

    _class_zorder = 0  # (the class's own, matplotlib's: what set_zorder(None) sets)

    def _zorder_prims(self):
        return [self._prim]

    @property
    def zorder(self):
        from _graphics import _z_of
        return _z_of(self._zorder_prims()[0])

    @zorder.setter
    def zorder(self, z):
        for p in self._zorder_prims():
            p.options["zorder"] = z

    def get_zorder(self):
        return self.zorder

    def set_zorder(self, level):
        """Its place among what the Axes draws, the higher over the lower, as matplotlib's (None: the class's own)."""
        self.zorder = self._class_zorder if level is None else level


class OwnZorder(Zordered):
    """an artist that keeps its zorder itself, _zorder (None: its class's), added to an Axes or not"""

    _zorder = None

    def _zorder_set(self):
        # (what it is drawn as, if it is, there too)
        prim = self.__dict__.get("_prim")
        if prim is not None:
            prim.options["zorder"] = self.zorder

    @property
    def zorder(self):
        return self._class_zorder if self._zorder is None else self._zorder

    @zorder.setter
    def zorder(self, z):
        self._zorder = z
        self._zorder_set()
