from fastapi import FastAPI

app = FastAPI(title="FaultLens Engine")


@app.get("/health")
def health_check():
    return {"status": "ok", "service": "faultlens-engine"}
