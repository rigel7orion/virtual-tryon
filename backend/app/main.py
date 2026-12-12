
from io import BytesIO

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image, UnidentifiedImageError

app = FastAPI(title="Virtual Try-On API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
    "http://localhost:3000",
    "https://virtual-tryon-psi-amber.vercel.app",
],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

MAX_FILE_SIZE = 10 * 1024 * 1024


async def validate_image(upload: UploadFile):
    data = await upload.read(MAX_FILE_SIZE + 1)

    if not data:
        raise HTTPException(status_code=400, detail="Empty image.")

    if len(data) > MAX_FILE_SIZE:
        raise HTTPException(
            status_code=413,
            detail="Image exceeds 10 MB."
        )

    try:
        image = Image.open(BytesIO(data))
        image.verify()
        image = Image.open(BytesIO(data)).convert("RGB")

    except (UnidentifiedImageError, OSError):
        raise HTTPException(
            status_code=400,
            detail="Invalid image."
        )

    return {
        "filename": upload.filename,
        "width": image.width,
        "height": image.height,
        "size_bytes": len(data),
    }


@app.get("/health")
def health():
    return {
        "status": "online",
        "service": "virtual-tryon-api"
    }


@app.post("/api/tryon/preview")
async def preview(
    person_image: UploadFile = File(...),
    garment_image: UploadFile = File(...)
):
    person = await validate_image(person_image)
    garment = await validate_image(garment_image)

    return {
        "success": True,
        "status": "images_validated",
        "message": "Both images are ready for AI inference.",
        "person": person,
        "garment": garment
    }
from app.live_api import router as live_router

app.include_router(live_router)
