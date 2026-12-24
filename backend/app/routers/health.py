"""Router /health: verificación de estado de la API."""

from fastapi import APIRouter

from app.config import settings

router = APIRouter(tags=["system"])


@router.get("/health")
def health() -> dict:
    return {"status": "ok", "project": settings.PROJECT_NAME}
