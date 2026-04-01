from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from models import FamRequest
from solver import solve_fam

app = FastAPI(title="FAM Backend")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.get("/api/health")
def health():
    return {"ok": True}

@app.post("/api/solve")
def solve(payload: FamRequest):
    return solve_fam(payload)