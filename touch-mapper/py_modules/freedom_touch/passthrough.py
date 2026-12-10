"""Pure translation of unowned touch points into real-touchscreen MT events.

The engine (``engine.TouchEngine``) reports touch points that hit no control
as ``kind == "unowned"``.  This module turns them into a Linux multi-touch
protocol-B event stream that a caller can write straight into a uinput
touchscreen device.

It is deliberately hardware-free: no ``evdev``, no ``gi``, no file handles.
The output is a list of ``(type, code, value)`` tuples following the kernel
input event layout, so the daemon can iterate and emit them in order.

Only ``ABS_MT_SLOT`` / ``ABS_MT_TRACKING_ID`` / ``ABS_MT_POSITION_X`` /
``ABS_MT_POSITION_Y`` plus ``BTN_TOUCH`` are used, which is the minimum a
type-B multi-touch device needs.
"""

EV_ABS = 3
ABS_MT_SLOT = 47
ABS_MT_TRACKING_ID = 57
ABS_MT_POSITION_X = 53
ABS_MT_POSITION_Y = 54
BTN_TOUCH = 330
EV_KEY = 1
_SLOT_MIN = 0
_SLOT_MAX = 9


def _clamp(value, low, high):
    if value < low:
        return low
    if value > high:
        return high
    return value


def rotate_xy(x, y, x_max, y_max, rotation):
    """Map a point in the native screen frame to the touchscreen frame.

    ``rotation`` is one of 0/90/180/270.  ``x``/``y`` are clamped into the
    native frame first, and every branch clamps its result back into
    ``[0, x_max] x [0, y_max]`` so the emitted ABS values can never leave the
    device range.
    """

    x = _clamp(x, 0, x_max)
    y = _clamp(y, 0, y_max)

    if rotation == 0:
        return (x, y)
    if rotation == 180:
        return (_clamp(x_max - x, 0, x_max), _clamp(y_max - y, 0, y_max))
    if rotation == 90:
        return (y, x_max - x)
    if rotation == 270:
        return (y_max - y, x)
    raise ValueError("rotation must be one of 0, 90, 180, 270")


def _coord(value):
    """Device coordinates are integers; accept ints or floats."""

    return int(round(float(value)))


class PassthroughTracker:
    """Map engine pointers onto slots and tracking IDs of one touchscreen."""

    def __init__(self, x_max=19040, y_max=30400, rotation=0):
        self.x_max = x_max
        self.y_max = y_max
        self.rotation = rotation
        self._slot_of = {}
        self._tracking = {}
        self._next_tid = 1
        self._active = set()
        self._down = False

    # -- internals -------------------------------------------------------------

    def _free_slot(self):
        used = set(self._slot_of.values())
        for slot in range(_SLOT_MIN, _SLOT_MAX + 1):
            if slot not in used:
                return slot
        return None

    def _positions(self, x, y):
        return rotate_xy(
            _coord(x), _coord(y), self.x_max, self.y_max, self.rotation
        )

    # -- protocol --------------------------------------------------------------

    def begin(self, pointer, x, y):
        """Press a new finger down.  Returns [] when all 10 slots are used."""

        if pointer in self._slot_of:
            return []

        slot = self._free_slot()
        if slot is None:
            return []

        tid = self._next_tid
        self._next_tid += 1
        self._slot_of[pointer] = slot
        self._tracking[pointer] = tid
        self._active.add(pointer)

        px, py = self._positions(x, y)
        events = [
            (EV_ABS, ABS_MT_SLOT, slot),
            (EV_ABS, ABS_MT_TRACKING_ID, tid),
            (EV_ABS, ABS_MT_POSITION_X, px),
            (EV_ABS, ABS_MT_POSITION_Y, py),
        ]
        if not self._down:
            self._down = True
            events.append((EV_KEY, BTN_TOUCH, 1))
        return events

    def move(self, pointer, x, y):
        """Move a known finger.  Unknown pointers emit nothing."""

        slot = self._slot_of.get(pointer)
        if slot is None:
            return []

        px, py = self._positions(x, y)
        return [
            (EV_ABS, ABS_MT_SLOT, slot),
            (EV_ABS, ABS_MT_POSITION_X, px),
            (EV_ABS, ABS_MT_POSITION_Y, py),
        ]

    def end(self, pointer):
        """Lift a finger, freeing its slot and tracking ID."""

        slot = self._slot_of.pop(pointer, None)
        if slot is None:
            return []

        self._tracking.pop(pointer, None)
        self._active.discard(pointer)

        events = [
            (EV_ABS, ABS_MT_SLOT, slot),
            (EV_ABS, ABS_MT_TRACKING_ID, -1),
        ]
        if not self._active and self._down:
            self._down = False
            events.append((EV_KEY, BTN_TOUCH, 0))
        return events

    def reset(self):
        """Lift every active finger and return the whole event sequence."""

        events = []
        for pointer in list(self._slot_of):
            events.extend(self.end(pointer))
        if self._down:
            self._down = False
            events.append((EV_KEY, BTN_TOUCH, 0))
        return events
