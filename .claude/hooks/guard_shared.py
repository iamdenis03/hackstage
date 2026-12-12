#!/usr/bin/env python3
"""PreToolUse: blochează scrierea în shared/ (și prin Bash) + instalarea madmom.
exit 2 = tool call blocat, stderr ajunge la agent ca motiv."""
import json, re, sys

try:
    data = json.load(sys.stdin)
except Exception:
    print("guard_shared: input ilizibil, blochez din prudență", file=sys.stderr); sys.exit(2)

tool = data.get("tool_name", "")
inp = data.get("tool_input", {}) or {}
MSG = ("BLOCAT: shared/ (contractul) e read-only pentru agenți. "
       "Dacă ai nevoie de un câmp nou, OPREȘTE-TE și spune-i omului ce câmp și de ce.")

if tool in ("Edit", "Write", "MultiEdit", "NotebookEdit"):
    path = (inp.get("file_path") or inp.get("notebook_path") or "").replace("\\", "/")
    if re.search(r"(^|/)shared/", path):
        print(MSG, file=sys.stderr); sys.exit(2)

if tool == "Bash":
    cmd = inp.get("command", "")
    if "madmom" in cmd:
        print("BLOCAT: madmom e interzis. Downbeat-urile se calculează euristic (backend/app/audio_analysis.py).", file=sys.stderr)
        sys.exit(2)
    if re.search(r"shared/", cmd) or "make_mocks" in cmd:
        writes = r"(>|\btee\b|\bsed\s+-i|\bmv\b|\bcp\b|\brm\b|\btouch\b|\bchmod\b|\bgit\s+(checkout|restore|apply|rm|mv)\b|\bperl\s+-i|open\(|write_text|make_mocks)"
        if re.search(writes, cmd):
            print(MSG, file=sys.stderr); sys.exit(2)

sys.exit(0)
