from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response

from detector import detect_objects


app = FastAPI(title="Smart Image Annotator API", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:5174",
        "http://127.0.0.1:5174",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/api/detect")
async def detect(file: UploadFile = File(...)) -> dict[str, Any]:
    if not file.content_type or not file.content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="Upload must be an image file.")

    image_bytes = await file.read()
    if not image_bytes:
        raise HTTPException(status_code=400, detail="Uploaded image is empty.")

    try:
        image_size, annotations, detector = detect_objects(image_bytes)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Detection failed: {exc}") from exc

    return {
        "filename": file.filename or "image",
        "image": image_size,
        "detector": detector,
        "annotations": annotations,
    }


@app.post("/api/export/json")
async def export_json(payload: dict[str, Any]) -> Response:
    body = json.dumps(payload, indent=2)
    filename = _safe_filename(payload.get("filename", "annotations"), "json")
    return Response(
        content=body,
        media_type="application/json",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@app.post("/api/export/yolo")
async def export_yolo(payload: dict[str, Any]) -> Response:
    image = payload.get("image") or {}
    annotations = payload.get("annotations") or []
    labels = payload.get("labels") or []

    image_width = float(image.get("width") or 1)
    image_height = float(image.get("height") or 1)
    label_to_id = {label: index for index, label in enumerate(labels)}

    lines: list[str] = []
    for annotation in annotations:
        label = str(annotation.get("label", "object"))
        class_id = label_to_id.setdefault(label, len(label_to_id))
        x = float(annotation.get("x", 0))
        y = float(annotation.get("y", 0))
        width = float(annotation.get("width", 0))
        height = float(annotation.get("height", 0))
        center_x = (x + width / 2) / image_width
        center_y = (y + height / 2) / image_height
        normalized_width = width / image_width
        normalized_height = height / image_height
        lines.append(
            f"{class_id} {center_x:.6f} {center_y:.6f} "
            f"{normalized_width:.6f} {normalized_height:.6f}"
        )

    filename = _safe_filename(payload.get("filename", "annotations"), "txt")
    return Response(
        content="\n".join(lines) + ("\n" if lines else ""),
        media_type="text/plain",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


def _safe_filename(value: Any, extension: str) -> str:
    stem = Path(str(value or "annotations")).stem
    cleaned = "".join(character for character in stem if character.isalnum() or character in {"-", "_"})
    return f"{cleaned or 'annotations'}.{extension}"
