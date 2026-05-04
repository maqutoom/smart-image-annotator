import {
  Download,
  FileJson,
  Hand,
  ImagePlus,
  Maximize2,
  MousePointer2,
  Pencil,
  Plus,
  RefreshCcw,
  ScanSearch,
  Sparkles,
  Tags,
  Trash2,
  WandSparkles,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

const API_BASE = import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000";
const DEFAULT_LABELS = ["person", "car", "object", "product", "damage"];
const COLORS = ["#2dd4bf", "#fb7185", "#facc15", "#60a5fa", "#a3e635", "#f97316", "#c084fc"];
const MIN_BOX_SIZE = 8;

function App() {
  const [imageFile, setImageFile] = useState(null);
  const [imageUrl, setImageUrl] = useState("");
  const [imageInfo, setImageInfo] = useState(null);
  const [annotations, setAnnotations] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [labels, setLabels] = useState(DEFAULT_LABELS);
  const [newLabel, setNewLabel] = useState("object");
  const [labelDraft, setLabelDraft] = useState("");
  const [tool, setTool] = useState("select");
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 28, y: 28 });
  const [drag, setDrag] = useState(null);
  const [draftBox, setDraftBox] = useState(null);
  const [status, setStatus] = useState("Upload an image to begin.");
  const [detector, setDetector] = useState("none");
  const [isDetecting, setIsDetecting] = useState(false);

  const stageRef = useRef(null);
  const fileInputRef = useRef(null);

  const selected = annotations.find((item) => item.id === selectedId) || null;

  const labelColors = useMemo(() => {
    return labels.reduce((map, label, index) => {
      map[label] = COLORS[index % COLORS.length];
      return map;
    }, {});
  }, [labels]);

  useEffect(() => {
    return () => {
      if (imageUrl) URL.revokeObjectURL(imageUrl);
    };
  }, [imageUrl]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if ((event.key === "Delete" || event.key === "Backspace") && selectedId) {
        event.preventDefault();
        deleteAnnotation(selectedId);
      }
      if (event.key === "Escape") {
        setSelectedId(null);
        setDraftBox(null);
        setDrag(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedId]);

  const hasImage = Boolean(imageUrl && imageInfo);

  function handleFileChange(event) {
    const file = event.target.files?.[0];
    if (!file) return;

    const url = URL.createObjectURL(file);
    const preview = new Image();
    preview.onload = () => {
      if (imageUrl) URL.revokeObjectURL(imageUrl);
      setImageFile(file);
      setImageUrl(url);
      setImageInfo({ width: preview.naturalWidth, height: preview.naturalHeight });
      setAnnotations([]);
      setSelectedId(null);
      setDetector("none");
      setStatus(`${file.name} loaded. Draw boxes or run AI detection.`);
      setPan({ x: 28, y: 28 });
      setZoom(getInitialZoom(preview.naturalWidth, preview.naturalHeight));
    };
    preview.src = url;
  }

  async function runDetection() {
    if (!imageFile) {
      setStatus("Choose an image before running AI detection.");
      return;
    }

    setIsDetecting(true);
    setStatus("Running detector...");
    const body = new FormData();
    body.append("file", imageFile);

    try {
      const response = await fetch(`${API_BASE}/api/detect`, {
        method: "POST",
        body,
      });
      if (!response.ok) {
        const message = await response.text();
        throw new Error(message || "Detection failed.");
      }
      const data = await response.json();
      const nextAnnotations = data.annotations.map((item, index) => ({
        ...item,
        id: item.id || `ai-${Date.now()}-${index}`,
      }));
      const nextLabels = mergeLabels(labels, nextAnnotations.map((item) => item.label));
      setLabels(nextLabels);
      setAnnotations(nextAnnotations);
      setImageInfo(data.image);
      setSelectedId(nextAnnotations[0]?.id || null);
      setDetector(data.detector);
      setStatus(
        `${nextAnnotations.length} suggestion${nextAnnotations.length === 1 ? "" : "s"} from ${data.detector}.`,
      );
    } catch (error) {
      setStatus(`Could not reach detector at ${API_BASE}. You can still annotate manually.`);
    } finally {
      setIsDetecting(false);
    }
  }

  function getPoint(event) {
    if (!stageRef.current || !imageInfo) return { x: 0, y: 0 };
    const rect = stageRef.current.getBoundingClientRect();
    return {
      x: clamp((event.clientX - rect.left) / zoom, 0, imageInfo.width),
      y: clamp((event.clientY - rect.top) / zoom, 0, imageInfo.height),
    };
  }

  function handleCanvasPointerDown(event) {
    if (!hasImage) return;
    event.currentTarget.setPointerCapture(event.pointerId);

    if (tool === "pan") {
      setDrag({
        type: "pan",
        pointerId: event.pointerId,
        startClient: { x: event.clientX, y: event.clientY },
        originPan: pan,
      });
      return;
    }

    const point = getPoint(event);
    if (tool === "draw") {
      setDraftBox({ x: point.x, y: point.y, width: 0, height: 0 });
      setDrag({ type: "draw", pointerId: event.pointerId, start: point });
      return;
    }

    setSelectedId(null);
  }

  function handlePointerMove(event) {
    if (!drag || !hasImage) return;

    if (drag.type === "pan") {
      setPan({
        x: drag.originPan.x + event.clientX - drag.startClient.x,
        y: drag.originPan.y + event.clientY - drag.startClient.y,
      });
      return;
    }

    const point = getPoint(event);
    if (drag.type === "draw") {
      setDraftBox(normalizeBox(drag.start, point));
      return;
    }

    if (drag.type === "move") {
      const dx = point.x - drag.start.x;
      const dy = point.y - drag.start.y;
      setAnnotations((items) =>
        items.map((item) => {
          if (item.id !== drag.id) return item;
          return clampBox(
            {
              ...drag.originBox,
              x: drag.originBox.x + dx,
              y: drag.originBox.y + dy,
            },
            imageInfo,
          );
        }),
      );
      return;
    }

    if (drag.type === "resize") {
      setAnnotations((items) =>
        items.map((item) => {
          if (item.id !== drag.id) return item;
          return resizeBox(drag.originBox, drag.handle, point, imageInfo);
        }),
      );
    }
  }

  function handlePointerUp(event) {
    if (drag?.type === "draw" && draftBox) {
      if (draftBox.width >= MIN_BOX_SIZE && draftBox.height >= MIN_BOX_SIZE) {
        const annotation = {
          id: `manual-${Date.now()}`,
          label: newLabel || "object",
          confidence: 1,
          ...roundBox(draftBox),
        };
        setAnnotations((items) => [...items, annotation]);
        setSelectedId(annotation.id);
        setLabels((items) => mergeLabels(items, [annotation.label]));
        setStatus("Manual annotation added.");
      }
      setDraftBox(null);
    }

    if (drag && event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setDrag(null);
  }

  function startMove(event, annotation) {
    if (tool === "pan") return;
    event.stopPropagation();
    event.currentTarget.closest("svg")?.setPointerCapture(event.pointerId);
    setSelectedId(annotation.id);
    const point = getPoint(event);
    setDrag({
      type: "move",
      pointerId: event.pointerId,
      id: annotation.id,
      start: point,
      originBox: { ...annotation },
    });
  }

  function startResize(event, annotation, handle) {
    event.stopPropagation();
    event.currentTarget.closest("svg")?.setPointerCapture(event.pointerId);
    setSelectedId(annotation.id);
    setDrag({
      type: "resize",
      pointerId: event.pointerId,
      id: annotation.id,
      handle,
      originBox: { ...annotation },
    });
  }

  function updateSelected(patch) {
    if (!selectedId) return;
    setAnnotations((items) =>
      items.map((item) => {
        if (item.id !== selectedId) return item;
        const next = {
          ...item,
          ...patch,
        };
        if (imageInfo && ["x", "y", "width", "height"].some((key) => key in patch)) {
          return clampBox(next, imageInfo);
        }
        return next;
      }),
    );
    if (patch.label) {
      setLabels((items) => mergeLabels(items, [patch.label]));
    }
  }

  function deleteAnnotation(id) {
    setAnnotations((items) => items.filter((item) => item.id !== id));
    setSelectedId((current) => (current === id ? null : current));
    setStatus("Annotation deleted.");
  }

  function addLabel() {
    const value = labelDraft.trim();
    if (!value) return;
    setLabels((items) => mergeLabels(items, [value]));
    setNewLabel(value);
    setLabelDraft("");
  }

  function fitImage() {
    if (!imageInfo) return;
    setZoom(getInitialZoom(imageInfo.width, imageInfo.height));
    setPan({ x: 28, y: 28 });
  }

  function exportJson() {
    if (!imageInfo) return;
    downloadBlob(
      `${baseFilename(imageFile?.name)}.json`,
      JSON.stringify(buildPayload(imageFile, imageInfo, labels, annotations), null, 2),
      "application/json",
    );
    setStatus("JSON export downloaded.");
  }

  function exportYolo() {
    if (!imageInfo) return;
    const labelToId = labels.reduce((map, label, index) => {
      map[label] = index;
      return map;
    }, {});
    const rows = annotations.map((annotation) => {
      const cx = (annotation.x + annotation.width / 2) / imageInfo.width;
      const cy = (annotation.y + annotation.height / 2) / imageInfo.height;
      const width = annotation.width / imageInfo.width;
      const height = annotation.height / imageInfo.height;
      return `${labelToId[annotation.label] ?? 0} ${cx.toFixed(6)} ${cy.toFixed(6)} ${width.toFixed(6)} ${height.toFixed(6)}`;
    });
    downloadBlob(`${baseFilename(imageFile?.name)}.txt`, rows.join("\n"), "text/plain");
    setStatus("YOLO export downloaded.");
  }

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">
            <ScanSearch size={24} />
          </div>
          <div>
            <h1>Smart Image Annotator</h1>
            <p>AI assisted object labeling</p>
          </div>
        </div>

        <section className="panel">
          <div className="panel-title">
            <ImagePlus size={17} />
            <span>Image</span>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="visually-hidden"
            onChange={handleFileChange}
          />
          <button className="primary-action" type="button" onClick={() => fileInputRef.current?.click()}>
            <ImagePlus size={18} />
            Upload image
          </button>
          <button className="secondary-action" type="button" onClick={runDetection} disabled={!imageFile || isDetecting}>
            {isDetecting ? <RefreshCcw className="spin" size={18} /> : <WandSparkles size={18} />}
            Auto label
          </button>
          <div className="image-meta">
            <span>{imageFile?.name || "No image selected"}</span>
            <strong>{imageInfo ? `${imageInfo.width} x ${imageInfo.height}` : "Waiting"}</strong>
          </div>
        </section>

        <section className="panel">
          <div className="panel-title">
            <Tags size={17} />
            <span>Labels</span>
          </div>
          <label className="field-label" htmlFor="new-label">
            Active label
          </label>
          <select id="new-label" value={newLabel} onChange={(event) => setNewLabel(event.target.value)}>
            {labels.map((label) => (
              <option key={label} value={label}>
                {label}
              </option>
            ))}
          </select>
          <div className="inline-input">
            <input
              value={labelDraft}
              placeholder="Add category"
              onChange={(event) => setLabelDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") addLabel();
              }}
            />
            <button type="button" className="icon-button" title="Add label" onClick={addLabel}>
              <Plus size={16} />
            </button>
          </div>
          <div className="label-list">
            {labels.map((label) => (
              <button key={label} type="button" onClick={() => setNewLabel(label)}>
                <span style={{ background: labelColors[label] }} />
                {label}
              </button>
            ))}
          </div>
        </section>

        <section className="panel selected-panel">
          <div className="panel-title">
            <MousePointer2 size={17} />
            <span>Selected box</span>
          </div>
          {selected ? (
            <>
              <label className="field-label" htmlFor="selected-label">
                Label
              </label>
              <input
                id="selected-label"
                list="label-options"
                value={selected.label}
                onChange={(event) => updateSelected({ label: event.target.value })}
              />
              <datalist id="label-options">
                {labels.map((label) => (
                  <option key={label} value={label} />
                ))}
              </datalist>
              <div className="box-grid">
                {["x", "y", "width", "height"].map((key) => (
                  <label key={key}>
                    <span>{key}</span>
                    <input
                      type="number"
                      value={Math.round(selected[key])}
                      min={0}
                      onChange={(event) => updateSelected({ [key]: Number(event.target.value) })}
                    />
                  </label>
                ))}
              </div>
              <button className="danger-action" type="button" onClick={() => deleteAnnotation(selected.id)}>
                <Trash2 size={17} />
                Delete box
              </button>
            </>
          ) : (
            <p className="empty-copy">Select a box to edit its label and coordinates.</p>
          )}
        </section>

        <section className="panel">
          <div className="panel-title">
            <Download size={17} />
            <span>Export</span>
          </div>
          <button className="secondary-action" type="button" disabled={!hasImage} onClick={exportJson}>
            <FileJson size={18} />
            Export JSON
          </button>
          <button className="secondary-action" type="button" disabled={!hasImage} onClick={exportYolo}>
            <Download size={18} />
            Export YOLO
          </button>
        </section>
      </aside>

      <section className="workspace">
        <header className="topbar">
          <div className="tool-group" aria-label="Annotation tools">
            <ToolButton active={tool === "select"} title="Select" onClick={() => setTool("select")}>
              <MousePointer2 size={18} />
            </ToolButton>
            <ToolButton active={tool === "draw"} title="Draw box" onClick={() => setTool("draw")}>
              <Pencil size={18} />
            </ToolButton>
            <ToolButton active={tool === "pan"} title="Pan canvas" onClick={() => setTool("pan")}>
              <Hand size={18} />
            </ToolButton>
          </div>
          <div className="tool-group" aria-label="Zoom controls">
            <ToolButton title="Zoom out" onClick={() => setZoom((value) => Math.max(0.1, Number((value - 0.1).toFixed(2))))}>
              <ZoomOut size={18} />
            </ToolButton>
            <div className="zoom-readout">{Math.round(zoom * 100)}%</div>
            <ToolButton title="Zoom in" onClick={() => setZoom((value) => Math.min(4, Number((value + 0.1).toFixed(2))))}>
              <ZoomIn size={18} />
            </ToolButton>
            <ToolButton title="Fit image" onClick={fitImage}>
              <Maximize2 size={18} />
            </ToolButton>
          </div>
          <div className="status-pill">
            <Sparkles size={15} />
            <span>{status}</span>
          </div>
        </header>

        <div className={`canvas-viewport tool-${tool}`} onPointerMove={handlePointerMove} onPointerUp={handlePointerUp}>
          {!hasImage ? (
            <div className="empty-state">
              <div className="empty-icon">
                <ImagePlus size={42} />
              </div>
              <h2>Upload an image to start labeling</h2>
              <p>Run AI suggestions, draw your own boxes, adjust labels, then export the dataset.</p>
              <button className="primary-action" type="button" onClick={() => fileInputRef.current?.click()}>
                <ImagePlus size={18} />
                Choose image
              </button>
            </div>
          ) : (
            <div
              ref={stageRef}
              className="image-stage"
              style={{
                width: imageInfo.width,
                height: imageInfo.height,
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              }}
            >
              <img src={imageUrl} alt="Annotation target" draggable="false" />
              <svg
                className="annotation-layer"
                width={imageInfo.width}
                height={imageInfo.height}
                viewBox={`0 0 ${imageInfo.width} ${imageInfo.height}`}
                onPointerDown={handleCanvasPointerDown}
              >
                <rect className="hit-area" x="0" y="0" width={imageInfo.width} height={imageInfo.height} />
                {annotations.map((annotation) => (
                  <AnnotationBox
                    key={annotation.id}
                    annotation={annotation}
                    selected={annotation.id === selectedId}
                    color={labelColors[annotation.label] || COLORS[0]}
                    onMoveStart={startMove}
                    onResizeStart={startResize}
                    onSelect={setSelectedId}
                  />
                ))}
                {draftBox ? (
                  <rect
                    className="draft-box"
                    x={draftBox.x}
                    y={draftBox.y}
                    width={draftBox.width}
                    height={draftBox.height}
                  />
                ) : null}
              </svg>
            </div>
          )}
        </div>

        <footer className="annotation-strip">
          <div>
            <strong>{annotations.length}</strong>
            <span> boxes</span>
          </div>
          <div>
            <strong>{labels.length}</strong>
            <span> labels</span>
          </div>
          <div>
            <strong>{detector}</strong>
            <span> detector</span>
          </div>
        </footer>
      </section>
    </main>
  );
}

function AnnotationBox({ annotation, selected, color, onMoveStart, onResizeStart, onSelect }) {
  const handles = [
    ["nw", annotation.x, annotation.y],
    ["ne", annotation.x + annotation.width, annotation.y],
    ["se", annotation.x + annotation.width, annotation.y + annotation.height],
    ["sw", annotation.x, annotation.y + annotation.height],
  ];

  return (
    <g className={`annotation-box ${selected ? "is-selected" : ""}`}>
      <rect
        x={annotation.x}
        y={annotation.y}
        width={annotation.width}
        height={annotation.height}
        fill={`${color}22`}
        stroke={color}
        onPointerDown={(event) => onMoveStart(event, annotation)}
        onClick={() => onSelect(annotation.id)}
      />
      <foreignObject x={annotation.x} y={Math.max(0, annotation.y - 28)} width={Math.max(annotation.width, 90)} height="26">
        <div className="box-label" style={{ background: color }}>
          {annotation.label}
          <span>{Math.round((annotation.confidence || 1) * 100)}%</span>
        </div>
      </foreignObject>
      {selected
        ? handles.map(([handle, x, y]) => (
            <rect
              key={handle}
              className="resize-handle"
              x={x - 5}
              y={y - 5}
              width="10"
              height="10"
              fill="#ffffff"
              stroke={color}
              onPointerDown={(event) => onResizeStart(event, annotation, handle)}
            />
          ))
        : null}
    </g>
  );
}

function ToolButton({ active = false, title, onClick, children }) {
  return (
    <button type="button" className={`icon-button ${active ? "active" : ""}`} title={title} aria-label={title} onClick={onClick}>
      {children}
    </button>
  );
}

function getInitialZoom(width, height) {
  const scale = Math.min(1, 980 / Math.max(width, 1), 680 / Math.max(height, 1));
  return Math.max(0.18, Number(scale.toFixed(2)));
}

function normalizeBox(start, end) {
  return {
    x: Math.min(start.x, end.x),
    y: Math.min(start.y, end.y),
    width: Math.abs(end.x - start.x),
    height: Math.abs(end.y - start.y),
  };
}

function resizeBox(origin, handle, point, bounds) {
  let x1 = origin.x;
  let y1 = origin.y;
  let x2 = origin.x + origin.width;
  let y2 = origin.y + origin.height;

  if (handle.includes("w")) x1 = point.x;
  if (handle.includes("e")) x2 = point.x;
  if (handle.includes("n")) y1 = point.y;
  if (handle.includes("s")) y2 = point.y;

  if (x2 - x1 < MIN_BOX_SIZE) {
    handle.includes("w") ? (x1 = x2 - MIN_BOX_SIZE) : (x2 = x1 + MIN_BOX_SIZE);
  }
  if (y2 - y1 < MIN_BOX_SIZE) {
    handle.includes("n") ? (y1 = y2 - MIN_BOX_SIZE) : (y2 = y1 + MIN_BOX_SIZE);
  }

  return clampBox(
    {
      ...origin,
      x: x1,
      y: y1,
      width: x2 - x1,
      height: y2 - y1,
    },
    bounds,
  );
}

function clampBox(box, bounds) {
  const width = Math.min(Math.max(MIN_BOX_SIZE, box.width), bounds.width);
  const height = Math.min(Math.max(MIN_BOX_SIZE, box.height), bounds.height);
  return {
    ...box,
    x: clamp(box.x, 0, bounds.width - width),
    y: clamp(box.y, 0, bounds.height - height),
    width,
    height,
  };
}

function roundBox(box) {
  return {
    x: Math.round(box.x),
    y: Math.round(box.y),
    width: Math.round(box.width),
    height: Math.round(box.height),
  };
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function mergeLabels(current, incoming) {
  return Array.from(new Set([...current, ...incoming.filter(Boolean).map((item) => String(item).trim())])).filter(Boolean);
}

function buildPayload(file, image, labels, annotations) {
  return {
    filename: file?.name || "image",
    image,
    labels,
    annotations: annotations.map((annotation) => ({
      ...annotation,
      ...roundBox(annotation),
      confidence: Number(annotation.confidence ?? 1),
    })),
  };
}

function baseFilename(value) {
  return (value || "annotations").replace(/\.[^/.]+$/, "") || "annotations";
}

function downloadBlob(filename, content, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export default App;
