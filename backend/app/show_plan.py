"""ShowPlan → ShowCues. D1: doar cue sheet-ul CSV; rules_plan/expand vin în D2."""
from __future__ import annotations

import csv
import io


def _timecode(t: float) -> str:
    """mm:ss.ff la 30 fps."""
    frames = int(round(t * 30))
    m, rest = divmod(frames, 60 * 30)
    s, f = divmod(rest, 30)
    return f"{m:02d}:{s:02d}.{f:02d}"


def cue_sheet_csv(show: dict) -> str:
    types = {s["id"]: s["type"] for s in show["sections"]}
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\n")
    w.writerow(["timecode_in", "timecode_out", "section", "group", "effect", "sync", "color", "intensity", "params"])
    for c in sorted(show["cues"], key=lambda c: (c["start"], c["group"])):
        w.writerow([_timecode(c["start"]), _timecode(c["end"]), types.get(c["sectionId"], ""), c["group"],
                    c["effect"], c["sync"], c["color"], f'{c["intensity"]:.2f}',
                    ";".join(f"{k}={v}" for k, v in c["params"].items())])
    return buf.getvalue()
