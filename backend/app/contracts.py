"""Validare pe schemele din shared/contracts (sursa unică de adevăr)."""
from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

from jsonschema import Draft202012Validator
from referencing import Registry, Resource

CONTRACTS = Path(__file__).resolve().parents[2] / "shared" / "contracts"


def _load(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


@lru_cache
def _registry() -> Registry:
    # $ref-urile relative (ex. "show-cues.schema.json") se rezolvă față de $id-ul schemei care le conține.
    reg = Registry()
    for f in CONTRACTS.glob("*.schema.json"):
        schema = _load(f)
        reg = reg.with_resource(schema["$id"], Resource.from_contents(schema))
    return reg


@lru_cache
def validator(name: str) -> Draft202012Validator:
    """name = 'scene-config', 'show-cues', 'show-plan', 'generate-show.request', 'generate-show.response'"""
    schema = _load(CONTRACTS / f"{name}.schema.json")
    Draft202012Validator.check_schema(schema)
    return Draft202012Validator(schema, registry=_registry())


def errors(name: str, doc) -> list[str]:
    """Max 10 erori scurte „cale: mesaj”, gata de pus într-un 422 sau în promptul de retry."""
    errs = sorted(validator(name).iter_errors(doc), key=lambda e: [str(p) for p in e.absolute_path])
    return [f"{'/'.join(map(str, e.absolute_path)) or '<root>'}: {e.message[:160]}" for e in errs][:10]
