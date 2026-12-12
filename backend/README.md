Ce face: API FastAPI (`app/main.py`). D1: toate endpoint-urile întorc mock-urile din shared/mocks; logica reală vine în D2–D4.
Intrări/ieșiri: GET /api/health · POST /api/analyze-track (multipart file, bpm_hint) → ShowCues · POST /api/scene-from-photo (multipart file) → {sceneConfig, meta} · POST /api/generate-show (JSON) → GenerateShowResponse, 422 + {errors} dacă body-ul nu trece schema · GET /api/tracks/{id}/cuesheet.csv · static /media/.
Capcane: CORS doar pentru http://localhost:5173. Fără mock-uri în shared/mocks → 503 (sau setezi HS_MOCKS_DIR spre alt folder). requirements.txt are doar ce trebuie pentru D1; librosa/anthropic se adaugă în D2–D4.
Instalare: cd backend; python -m venv .venv; .venv\Scripts\pip install -r requirements.txt   ·   Server: .venv\Scripts\python -m uvicorn app.main:app --port 8000
Test: cd backend; .venv\Scripts\python -m pytest -q tests   (testele se sar dacă lipsesc mock-urile)
