import os
import io
import base64
import requests

from PIL import Image, ImageOps, UnidentifiedImageError
from fastapi import APIRouter, UploadFile, File, HTTPException
from pydantic import BaseModel, Field

router = APIRouter(prefix="/api/live", tags=["Live Try-On"])

API_URL = "https://tryiton.now/api/v1"


def get_headers():
    api_key = os.environ.get("TRYITON_API_KEY")

    if not api_key:
        raise HTTPException(
            status_code=500,
            detail="TRYITON_API_KEY is not configured on the backend."
        )

    return {"Authorization": f"Bearer {api_key}"}


@router.post("/prepare-garment")
def prepare_garment(file: UploadFile = File(...)):
    raw = file.file.read()

    if not raw or len(raw) > 15 * 1024 * 1024:
        raise HTTPException(
            status_code=400,
            detail="Image must be non-empty and under 15 MB."
        )

    try:
        image = Image.open(io.BytesIO(raw))
        image = ImageOps.exif_transpose(image).convert("RGB")
        image.thumbnail((1280, 1280))

        buffer = io.BytesIO()
        image.save(buffer, format="JPEG", quality=88, optimize=True)

    except (UnidentifiedImageError, OSError, ValueError):
        raise HTTPException(
            status_code=400,
            detail="Please upload a valid image."
        )

    encoded = base64.b64encode(buffer.getvalue()).decode("ascii")
    data_uri = f"data:image/jpeg;base64,{encoded}"

    payload = {
        "garment_image": data_uri,
        "category": "clothing",
        "subcategory": "tops"
    }

    try:
        response = requests.post(
            f"{API_URL}/live/garments",
            headers=get_headers(),
            json=payload,
            timeout=60
        )
    except requests.RequestException:
        raise HTTPException(
            status_code=502,
            detail="Could not contact the TryItOn API."
        )

    if not response.ok:
        try:
            error = response.json()
        except ValueError:
            error = response.text[:500]

        raise HTTPException(
            status_code=response.status_code,
            detail=error
        )

    data = response.json()

    return {
        "ok": True,
        "garment": data["garment"]
    }


class LiveSessionRequest(BaseModel):
    garment_id: str = Field(min_length=1, max_length=100)


@router.post("/start-session")
def start_live_session(request: LiveSessionRequest):
    payload = {
        "garment_id": request.garment_id,
        "max_seconds": 10,
        "end_user_id": "local-demo-user",
        "providers": ["vidu", "ikawn"]
    }

    try:
        response = requests.post(
            f"{API_URL}/live/sessions",
            headers=get_headers(),
            json=payload,
            timeout=45
        )
    except requests.RequestException:
        raise HTTPException(
            status_code=502,
            detail="Could not start the live session."
        )

    if not response.ok:
        try:
            error = response.json()
        except ValueError:
            error = response.text[:500]

        raise HTTPException(
            status_code=response.status_code,
            detail=error
        )

    return response.json()