"""An artist's zorder as matplotlib's Artist has it: its attribute zorder, get_zorder() and set_zorder(level), all three the
one its Axes draws it by (_graphics._z_order)."""
from _graphics import NoZorder, _z_of


class _Zorder:
    """the attribute zorder: an artist's own, or read off a class (Line2D.zorder) that class's"""

    def __get__(self, artist, cls=None):
        return cls._class_zorder if artist is None else artist._zorder_get()

    def __set__(self, artist, z):
        # (None assigned stays None, and the drawing refuses it, as matplotlib's; set_zorder(None) is the class's own)
        artist._zorder_put(NoZorder if z is None else z)


class Zordered:
    """an artist drawn by the zorder of its primitive, _prim (of its class's kind until one is set)"""

    _class_zorder = 0  # (the class's own, matplotlib's: what set_zorder(None) sets)
    zorder = _Zorder()

    def _zorder_prims(self):
        return [self._prim]

    def _zorder_get(self):
        return _z_of(self._zorder_prims()[0])

    def _zorder_put(self, z):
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

    def _zorder_kept(self):
        return self._class_zorder if self._zorder is None else self._zorder

    def _zorder_set(self):
        # (what it is drawn as, if it is, there too)
        prim = self.__dict__.get("_prim")
        if prim is not None:
            prim.options["zorder"] = self._zorder_kept()

    def _zorder_get(self):
        z = self._zorder_kept()
        return None if z is NoZorder else z

    def _zorder_put(self, z):
        self._zorder = z
        self._zorder_set()
