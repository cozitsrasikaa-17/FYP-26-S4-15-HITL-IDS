from fastapi import FastAPI

app = FastAPI(title="HITL IDS API")

@app.get("/api/health")
def health():
    return {"status": "ok"}