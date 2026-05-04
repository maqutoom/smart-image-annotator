from __future__ import annotations

import io
import math
import os
from dataclasses import asdict, dataclass
from functools import lru_cache
from typing import Any

from PIL import Image


@dataclass
class Detection:
    id: str
    label: str
    confidence: float
    x: float
    y: float
    width: float
    height: float

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@lru_cache(maxsize=1)
def _load_yolo_model() -> Any | None:
    """Load YOLO lazily so the API still starts without model dependencies."""
    if os.getenv("DISABLE_YOLO", "").lower() in {"1", "true", "yes"}:
        return None

    try:
        from ultralytics import YOLO
    except Exception:
        return None

    model_name = os.getenv("YOLO_MODEL", "yolov8n.pt")
    try:
        return YOLO(model_name)
    except Exception:
        return None


def detect_objects(image_bytes: bytes) -> tuple[dict[str, int], list[dict[str, Any]], str]:
    image = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    image_size = {"width": image.width, "height": image.height}

    yolo_detections = _detect_with_yolo(image)
    if yolo_detections:
        return image_size, [item.to_dict() for item in yolo_detections], "yolo"

    fallback = _detect_with_opencv(image) or _demo_detections(image)
    return image_size, [item.to_dict() for item in fallback], "fallback"


def _detect_with_yolo(image: Image.Image) -> list[Detection]:
    model = _load_yolo_model()
    if model is None:
        return []

    try:
        confidence = float(os.getenv("YOLO_CONFIDENCE", "0.25"))
        image_size = int(os.getenv("YOLO_IMAGE_SIZE", "960"))
        results = model.predict(
            source=image,
            conf=confidence,
            imgsz=image_size,
            verbose=False,
        )
    except Exception:
        return []

    detections: list[Detection] = []
    for result_index, result in enumerate(results):
        boxes = getattr(result, "boxes", None)
        names = getattr(result, "names", {}) or getattr(model, "names", {})
        if boxes is None:
            continue

        for box_index, box in enumerate(boxes):
            xyxy = box.xyxy[0].tolist()
            x1, y1, x2, y2 = [float(value) for value in xyxy]
            class_id = int(box.cls[0]) if getattr(box, "cls", None) is not None else -1
            label = str(names.get(class_id, f"class_{class_id}"))
            score = float(box.conf[0]) if getattr(box, "conf", None) is not None else 0.0
            detections.append(
                Detection(
                    id=f"ai-{result_index}-{box_index}",
                    label=label,
                    confidence=round(score, 4),
                    x=max(0.0, x1),
                    y=max(0.0, y1),
                    width=max(1.0, x2 - x1),
                    height=max(1.0, y2 - y1),
                )
            )

    return detections


def _detect_with_opencv(image: Image.Image) -> list[Detection]:
    try:
        import cv2
        import numpy as np
    except Exception:
        return []

    source = np.array(image)
    gray = cv2.cvtColor(source, cv2.COLOR_RGB2GRAY)
    blurred = cv2.GaussianBlur(gray, (7, 7), 0)
    edges = cv2.Canny(blurred, 40, 120)
    contours, _ = cv2.findContours(edges, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

    image_area = image.width * image.height
    min_area = max(350, image_area * 0.006)
    max_area = image_area * 0.75
    candidates: list[tuple[float, int, int, int, int]] = []

    for contour in contours:
        x, y, width, height = cv2.boundingRect(contour)
        area = width * height
        if area < min_area or area > max_area:
            continue
        if width < 20 or height < 20:
            continue
        aspect = width / max(height, 1)
        if aspect < 0.08 or aspect > 12:
            continue
        candidates.append((float(area), x, y, width, height))

    candidates.sort(reverse=True)
    detections: list[Detection] = []
    for index, (_, x, y, width, height) in enumerate(candidates[:8]):
        confidence = min(0.76, 0.42 + math.sqrt((width * height) / image_area))
        detections.append(
            Detection(
                id=f"cv-{index}",
                label="object",
                confidence=round(confidence, 4),
                x=float(x),
                y=float(y),
                width=float(width),
                height=float(height),
            )
        )

    return detections


def _demo_detections(image: Image.Image) -> list[Detection]:
    width, height = image.width, image.height
    return [
        Detection(
            id="demo-0",
            label="object",
            confidence=0.5,
            x=width * 0.16,
            y=height * 0.18,
            width=width * 0.34,
            height=height * 0.42,
        ),
        Detection(
            id="demo-1",
            label="target",
            confidence=0.38,
            x=width * 0.56,
            y=height * 0.34,
            width=width * 0.28,
            height=height * 0.32,
        ),
    ]
