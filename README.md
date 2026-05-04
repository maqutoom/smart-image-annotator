# Smart Image Annotator

A full-stack AI-assisted image labeling tool for object detection datasets. Upload an image, run YOLO suggestions from the Python API, manually refine bounding boxes in the React workspace, then export annotations as JSON or YOLO text.

## Features

- Image upload with local preview
- FastAPI detection endpoint with YOLOv8 support through `ultralytics`
- OpenCV/demo fallback so the API still responds without YOLO installed
- Manual bounding box drawing, moving, resizing, deleting, and relabeling
- Zoom and pan workspace controls
- Multiple label categories
- Client-side JSON and YOLO export
- Dark, portfolio-ready UI

## Project Structure

```txt
.
├── backend/
│   ├── detector.py
│   ├── main.py
│   └── requirements.txt
└── frontend/
    ├── index.html
    ├── package.json
    ├── vite.config.js
    └── src/
        ├── App.jsx
        ├── main.jsx
        └── styles.css
```

## Requirements

- Node.js 20 or newer
- Python 3.11 or newer

## Run The Backend

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

To enable YOLOv8 suggestions:

```powershell
pip install -r requirements-ai.txt
```

The first YOLO run may download `yolov8n.pt`. To force the lightweight fallback detector:

```powershell
$env:DISABLE_YOLO="1"
uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

## Run The Frontend

```powershell
cd frontend
npm install
npm run dev
```

Open `http://127.0.0.1:5173`.

## Export Formats

JSON export contains image metadata, labels, and bounding boxes in pixel coordinates.

YOLO export writes one row per box:

```txt
class_id center_x center_y width height
```

The YOLO values are normalized between `0` and `1`.
