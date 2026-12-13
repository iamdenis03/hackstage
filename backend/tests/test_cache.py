"""D8: tot ce e în backend/cache (cache-ul REAL de demo, nu tmp) trece pe contract și e coerent.

Rulează înainte de demo-ul offline: un fișier stricat din cache ar ajunge direct în scenă.
Fiecare test strânge toate problemele și le afișează la final (cache gol → trece, nu „skipped”).
Folderul: HS_CACHE_DIR dacă e setat, altfel backend/cache.
"""
import hashlib
import json
import os
import re
from pathlib import Path

from app import contracts
from app.main import rules_show

CACHE = Path(os.environ.get("HS_CACHE_DIR", Path(__file__).resolve().parents[1] / "cache"))
SLUG = re.compile(r"[a-z0-9-]{1,64}")


def _read(path: Path, problems: list[str]):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as err:
        problems.append(f"{path.relative_to(CACHE)}: JSON ilizibil ({err})")
        return None


def _schema(name: str, doc, where: str, problems: list[str]) -> bool:
    errs = contracts.errors(name, doc)
    problems.extend(f"{where}: {name}: {e}" for e in errs)
    return not errs


def _fail(problems: list[str]):
    assert not problems, f"{len(problems)} probleme în {CACHE}:\n" + "\n".join(problems)


def _analyses() -> list[Path]:
    return sorted(CACHE.glob("*/analysis.json")) if CACHE.exists() else []


def test_analyses_build_valid_rules_show():
    problems: list[str] = []
    for path in _analyses():
        where = str(path.relative_to(CACHE))
        analysis = _read(path, problems)
        if analysis is None:
            continue
        folder = path.parent.name
        if analysis.get("trackId") != folder:
            problems.append(f"{where}: trackId {analysis.get('trackId')!r} ≠ folderul {folder!r}")
        if not SLUG.fullmatch(folder):
            problems.append(f"{where}: folderul nu e un trackId valid (a-z0-9-)")
        try:
            show = rules_show(analysis)
        except Exception as err:  # noqa: BLE001 — orice excepție aici = demo stricat
            problems.append(f"{where}: rules_show a aruncat {type(err).__name__}: {err}")
            continue
        _schema("show-cues", show, f"{where} → rules_show", problems)
    _fail(problems)


def test_generated_shows_valid_and_match_analysis():
    problems: list[str] = []
    for path in sorted(CACHE.glob("*/generate-show.response.*.json")) if CACHE.exists() else []:
        where = str(path.relative_to(CACHE))
        doc = _read(path, problems)
        if doc is None or not _schema("generate-show.response", doc, where, problems):
            continue
        show, folder = doc["showCues"], path.parent.name
        if show["trackId"] != folder:
            problems.append(f"{where}: showCues.trackId {show['trackId']!r} ≠ folderul {folder!r}")
        if doc["meta"].get("generator") != "llm" or show["generator"].get("kind") != "llm":
            problems.append(f"{where}: în cache intră doar rezultate llm (meta={doc['meta'].get('generator')}, "
                            f"showCues={show['generator'].get('kind')})")
        # numele fișierului = cheia cu care îl caută main.cache_path; altfel butonul din panou nu-l găsește
        prompt = show["generator"].get("prompt") or ""
        key = hashlib.sha1((folder + prompt.strip().lower()).encode("utf-8")).hexdigest()
        if path.name != f"generate-show.response.{key}.json":
            problems.append(f"{where}: numele nu corespunde promptului salvat (aștept …{key[:8]}…)")
        # show-ul trebuie făcut pe analiza actuală: altfel luminile nu mai cad pe beat-urile melodiei
        analysis_path = path.parent / "analysis.json"
        if not analysis_path.exists():
            problems.append(f"{where}: lipsește {folder}/analysis.json (generate-show ar da 404)")
            continue
        analysis = _read(analysis_path, problems)
        if analysis is None:
            continue
        if show["beats"] != analysis["beats"] or show["durationSec"] != analysis["durationSec"]:
            problems.append(f"{where}: beats/durationSec diferă de analysis.json (show vechi: regenerează-l)")
        if [(s["id"], s["start"], s["end"]) for s in show["sections"]] != \
                [(s["id"], s["start"], s["end"]) for s in analysis["sections"]]:
            problems.append(f"{where}: secțiunile diferă de analysis.json (show vechi: regenerează-l)")
    _fail(problems)


def test_scenes_valid():
    problems: list[str] = []
    scenes = CACHE / "scenes"
    for path in sorted(scenes.glob("scene-config.*.json")) if scenes.exists() else []:
        where = str(path.relative_to(CACHE))
        doc = _read(path, problems)
        if doc is None or not _schema("scene-config", doc, where, problems):
            continue
        scene_id = path.name[len("scene-config."):-len(".json")]
        if doc["sceneId"] != scene_id:
            problems.append(f"{where}: sceneId {doc['sceneId']!r} ≠ numele fișierului {scene_id!r}")
    _fail(problems)


def test_geometry_scenes_valid():
    """Modul geometrie: sceneConfig + geometry valide, sceneId = numele fișierului, suprapunerile există."""
    scenes = CACHE / "scenes"
    bad = []
    for path in sorted(scenes.glob("scene-geometry.*.json")) if scenes.exists() else []:
        scene_id = path.name[len("scene-geometry."):-len(".json")]
        doc = json.loads(path.read_text(encoding="utf-8"))
        errs = contracts.errors("scene-config", doc["sceneConfig"]) + contracts.errors("stage-geometry", doc["geometry"])
        if errs or doc["sceneConfig"]["sceneId"] != scene_id or not (scenes / scene_id / "overlay-0.png").exists():
            bad.append((path.name, errs[:3]))
    assert bad == []


def test_llm_budget_readable():
    path = CACHE / "llm-budget.json"
    if not path.exists():
        return
    problems: list[str] = []
    doc = _read(path, problems)
    if doc is not None and not (isinstance(doc.get("date"), str) and isinstance(doc.get("calls"), int)
                                and doc["calls"] >= 0):
        problems.append(f"llm-budget.json: aștept {{date: str, calls: int ≥ 0}}, am {doc}")
    _fail(problems)
