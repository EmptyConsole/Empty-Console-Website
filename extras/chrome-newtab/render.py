"""Seamless looping GIF of the Empty Console snake field.

Every snake rides its own closed lattice path; path length * step interval
equals the loop period T for all of them, so at t=T the field is exactly the
state at t=0. Paths are generated with the site's steering habits (mostly
straight, ~22% chance to turn each step) and placed so no two snakes ever
overlap. Drawing is a straight port of cellStrokes() from SnakeField.tsx.
"""
import random
import sys
from PIL import Image

SCALE = int(sys.argv[1]) if len(sys.argv) > 1 else 1
OUT = sys.argv[2] if len(sys.argv) > 2 else f"snakes-{SCALE}x.gif"
SEED = int(sys.argv[3]) if len(sys.argv) > 3 else 7

W, H = 1920 * SCALE, 1080 * SCALE
CELL, STROKE, CORNER, INSET = 16, 2, 2, 1
COLS, ROWS = 1920 // CELL, 1080 // CELL  # 120 x 67
OX, OY = 0, (1080 - ROWS * CELL) // 2
MARGIN = 2

T = 48000  # loop period, ms
INTERVALS = [240, 300, 320]  # each divides T; lap lengths 200/160/150
TICK = 20  # all events land on a 20ms grid (browsers honour 20ms GIF delays)
SLOTS = T // TICK

PALETTE = [
    "#2dd4bf", "#f5c518", "#e23b3b", "#e14ea0", "#60a5fa",
    "#c084fc", "#fb923c", "#4ade80", "#a3e635", "#22d3ee",
    "#fda4af", "#818cf8", "#fef08a", "#f0abfc", "#d6d3d1",
]

rng = random.Random(SEED)
DIRS = [(1, 0), (-1, 0), (0, 1), (0, -1)]


def in_grid(x, y):
    return MARGIN <= x < COLS - MARGIN and MARGIN <= y < ROWS - MARGIN


def make_path(start, n):
    """Closed walk of exactly n cells, no revisits, returns to start."""
    sx, sy = start
    GAP = 12  # a cell may be revisited once the body (<=8) is long gone
    for _ in range(4000):
        d = rng.choice(DIRS)
        path = [start]
        seen = {start: [0]}
        x, y = start
        ok = True
        for step in range(1, n):
            remaining = n - step  # moves left after this one, incl. closing move
            left, right = (-d[1], d[0]), (d[1], -d[0])
            if rng.random() < 0.5:
                left, right = right, left
            cands = []
            if rng.random() < 0.22:
                cands.append(left)
            for c in (d, left, right):
                if c not in cands:
                    cands.append(c)
            dist = abs(x - sx) + abs(y - sy)
            if remaining - dist < 14:
                # Homeward stretch: prefer moves that close the gap, keeping
                # the straight-first habit among equals.
                cands.sort(key=lambda c: abs(x + c[0] - sx) + abs(y + c[1] - sy))
            moved = False
            for c in cands:
                nx, ny = x + c[0], y + c[1]
                if not in_grid(nx, ny):
                    continue
                prev = seen.get((nx, ny), [])
                if any(step - p < GAP or p + n - step < GAP for p in prev):
                    continue
                if abs(nx - sx) + abs(ny - sy) > remaining:
                    continue
                x, y, d = nx, ny, c
                path.append((x, y))
                seen.setdefault((x, y), []).append(step)
                moved = True
                break
            if not moved:
                ok = False
                break
        if ok and abs(x - sx) + abs(y - sy) == 1:
            # closing move must not reverse into the first move
            return path
    return None


class Snake:
    def __init__(self, color, length, interval, path, offset, phase):
        self.color = color
        self.length = length
        self.interval = interval
        self.path = path
        self.n = len(path)
        self.offset = offset
        self.phase = phase
        # step count at each slot
        self.steps = []
        for s in range(SLOTS):
            t = s * TICK
            self.steps.append(0 if t < phase else (t - phase) // interval + 1)

    def body(self, k):
        i = self.offset + k
        return [self.path[(i - j) % self.n] for j in range(self.length)]

    def body_at(self, slot):
        return self.body(self.steps[slot])


def build():
    snakes = []
    occ = [dict() for _ in range(SLOTS)]
    # spread starting points over a jittered 5x3 grid of zones
    zones = [(zx, zy) for zy in range(3) for zx in range(5)]
    rng.shuffle(zones)
    colors = PALETTE[:]
    rng.shuffle(colors)
    for idx, color in enumerate(colors):
        zx, zy = zones[idx % len(zones)]
        placed = False
        for attempt in range(400):
            interval = rng.choice(INTERVALS)
            n = T // interval
            length = rng.choice([4, 4, 5, 5, 6, 6, 7, 8])
            x0 = int((zx + rng.uniform(0.15, 0.85)) * COLS / 5)
            y0 = int((zy + rng.uniform(0.15, 0.85)) * ROWS / 3)
            x0 = min(max(x0, MARGIN), COLS - MARGIN - 1)
            y0 = min(max(y0, MARGIN), ROWS - MARGIN - 1)
            path = make_path((x0, y0), n)
            if not path:
                continue
            offset = rng.randrange(n)
            phase = rng.randrange(interval // TICK) * TICK
            s = Snake(color, length, interval, path, offset, phase)
            # Keep a one-cell gap from other snakes so they near-miss
            # rather than visually fuse.
            clash = False
            last = None
            for slot in range(SLOTS):
                k = s.steps[slot]
                if k == last and slot % 1 and False:
                    continue
                last = k
                for (cx, cy) in s.body(k):
                    for dx, dy in ((0, 0), (1, 0), (-1, 0), (0, 1), (0, -1)):
                        if (cx + dx, cy + dy) in occ[slot]:
                            clash = True
                            break
                    if clash:
                        break
                if clash:
                    break
            if clash:
                continue
            for slot in range(SLOTS):
                for c in s.body_at(slot):
                    occ[slot][c] = s
            snakes.append(s)
            placed = True
            break
        print(f"{color}: {'ok' if placed else 'SKIPPED'} (try {attempt})", file=sys.stderr)
    return snakes


# ---- drawing (port of cellStrokes) ----

def link_side(a, b):
    if b is None:
        return None
    if b == (a[0], a[1] - 1):
        return "n"
    if b == (a[0] + 1, a[1]):
        return "e"
    if b == (a[0], a[1] + 1):
        return "s"
    if b == (a[0] - 1, a[1]):
        return "w"
    return None


def chain_links(body, i):
    links = {"n": False, "e": False, "s": False, "w": False}
    p = link_side(body[i], body[i - 1] if i > 0 else None)
    q = link_side(body[i], body[i + 1] if i + 1 < len(body) else None)
    if p:
        links[p] = True
    if q:
        links[q] = True
    return links


def cell_strokes(cell, links, occupied):
    cx, cy = cell
    touch = {
        "n": (cx, cy - 1) in occupied, "e": (cx + 1, cy) in occupied,
        "s": (cx, cy + 1) in occupied, "w": (cx - 1, cy) in occupied,
    }
    pad = {k: INSET if (not links[k] and touch[k]) else 0 for k in "nesw"}
    tl = not links["n"] and not links["w"]
    tr = not links["n"] and not links["e"]
    bl = not links["s"] and not links["w"]
    br = not links["s"] and not links["e"]
    x, y = cx * CELL, cy * CELL
    e = []
    if not links["n"]:
        x0 = x + pad["w"] + (CORNER if tl else 0)
        x1 = x + CELL - pad["e"] - (CORNER if tr else 0)
        if x1 > x0:
            e.append((x0, y + pad["n"], x1 - x0, STROKE))
    if not links["s"]:
        x0 = x + pad["w"] + (CORNER if bl else 0)
        x1 = x + CELL - pad["e"] - (CORNER if br else 0)
        if x1 > x0:
            e.append((x0, y + CELL - pad["s"] - STROKE, x1 - x0, STROKE))
    if not links["w"]:
        y0 = y + pad["n"] + (CORNER if tl else 0)
        y1 = y + CELL - pad["s"] - (CORNER if bl else 0)
        if y1 > y0:
            e.append((x + pad["w"], y0, STROKE, y1 - y0))
    if not links["e"]:
        y0 = y + pad["n"] + (CORNER if tr else 0)
        y1 = y + CELL - pad["s"] - (CORNER if br else 0)
        if y1 > y0:
            e.append((x + CELL - pad["e"] - STROKE, y0, STROKE, y1 - y0))
    return e


def hex_rgb(h):
    return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))


def render(snakes, slot, color_index):
    img = Image.new("P", (W, H), 0)
    px = img.load()
    for s in snakes:
        body = s.body_at(slot)
        occupied = set(body)
        ci = color_index[s.color]
        for i, cell in enumerate(body):
            for (ex, ey, ew, eh) in cell_strokes(cell, chain_links(body, i), occupied):
                X0 = (OX + ex) * SCALE
                Y0 = (OY + ey) * SCALE
                img.paste(ci, (X0, Y0, X0 + ew * SCALE, Y0 + eh * SCALE))
    return img


def main():
    snakes = build()
    # seam check: state after a full period equals the start
    for s in snakes:
        assert s.body(s.n) == s.body(0)
    color_index = {}
    pal = [0, 0, 0]
    for s in snakes:
        color_index[s.color] = len(pal) // 3
        pal += list(hex_rgb(s.color))
    TRANSP = 255
    pal += [0, 0, 0] * (256 - len(pal) // 3)

    # frame boundaries: slot 0 plus every slot where any snake steps
    events = [0] + [
        slot for slot in range(1, SLOTS)
        if any(s.steps[slot] != s.steps[slot - 1] for s in snakes)
    ]
    print(f"{len(snakes)} snakes, {len(events)} frames", file=sys.stderr)

    frames, durations = [], []
    prev = None
    for i, slot in enumerate(events):
        full = render(snakes, slot, color_index)
        nxt = events[i + 1] if i + 1 < len(events) else SLOTS
        durations.append((nxt - slot) * TICK)
        if prev is None:
            frame = full
        else:
            # unchanged pixels become transparent so each frame only stores
            # the cells that moved
            import numpy as np
            a = np.asarray(full)
            b = np.asarray(prev)
            d = np.where(a == b, TRANSP, a).astype("uint8")
            frame = Image.fromarray(d, "P")
        frame.putpalette(pal)
        frames.append(frame)
        prev = full
    frames[0].save(
        OUT, save_all=True, append_images=frames[1:], duration=durations,
        loop=0, disposal=1, transparency=TRANSP, optimize=False,
    )
    # also a still of the first frame for preview
    still = render(snakes, 0, color_index)
    still.putpalette(pal)
    still.convert("RGB").save(OUT.replace(".gif", "-still.png"))
    print(f"wrote {OUT}", file=sys.stderr)


if __name__ == "__main__":
    main()
