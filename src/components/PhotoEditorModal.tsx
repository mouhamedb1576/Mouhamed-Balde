import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  Check,
  Crop,
  FlipHorizontal2,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Trash2,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import {
  drawStrokesAndTextOnContext,
  renderEditedPhotoDataUrl,
  type PhotoEditParams,
  type PhotoStroke,
  type PhotoTextOverlay,
} from '../utils/media';

export type PhotoEditorMode = 'profile' | 'listing';

type EditorTool = 'crop' | 'draw' | 'text' | 'adjust';
type AspectPresetId = '1:1' | '4:3' | '16:9' | 'free';

interface AspectOption {
  id: AspectPresetId;
  label: string;
  ratio: number | null;
}

const LISTING_ASPECT_OPTIONS: AspectOption[] = [
  { id: '4:3', label: '4:3', ratio: 4 / 3 },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
  { id: 'free', label: 'Libre', ratio: null },
];

interface FilterPreset {
  id: string;
  label: string;
  brightness: number;
  contrast: number;
  saturate: number;
}

const FILTER_PRESETS: FilterPreset[] = [
  { id: 'original', label: 'Original', brightness: 100, contrast: 100, saturate: 100 },
  { id: 'bright', label: 'Lumineux', brightness: 112, contrast: 106, saturate: 108 },
  { id: 'warm', label: 'Chaleureux', brightness: 106, contrast: 108, saturate: 124 },
  { id: 'crisp', label: 'Net', brightness: 102, contrast: 118, saturate: 110 },
  { id: 'bw', label: 'N&B', brightness: 104, contrast: 115, saturate: 0 },
];

const INK_COLORS = [
  { id: 'white', label: 'Blanc', value: '#FFFFFF' },
  { id: 'gold', label: 'Or', value: '#FDE68A' },
  { id: 'emerald', label: 'Vert', value: '#10B981' },
  { id: 'red', label: 'Rouge', value: '#EF4444' },
  { id: 'sky', label: 'Bleu', value: '#38BDF8' },
  { id: 'dark', label: 'Noir', value: '#111827' },
];

const BRUSH_SIZES = [
  { id: 'thin', label: 'Fin', sizeFrac: 0.007 },
  { id: 'med', label: 'Moyen', sizeFrac: 0.014 },
  { id: 'thick', label: 'Épais', sizeFrac: 0.026 },
];

type DragHandle = 'move' | 'nw' | 'ne' | 'sw' | 'se';

interface CropBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface PhotoEditorModalProps {
  source: File | string | null;
  mode: PhotoEditorMode;
  title?: string;
  queueBadge?: string;
  onConfirm: (editedDataUrl: string) => void;
  onCancel: () => void;
}

const MIN_CROP_FRAC = 0.14;

function computeDefaultCropBox(
  imgW: number,
  imgH: number,
  targetRatio: number | null
): CropBox {
  if (!targetRatio || imgW <= 0 || imgH <= 0) {
    return { x: 0.04, y: 0.04, w: 0.92, h: 0.92 };
  }
  const imgRatio = imgW / imgH;
  let w = 0.92;
  let h = 0.92;
  if (imgRatio > targetRatio) {
    h = 0.92;
    w = (h * targetRatio) / imgRatio;
  } else {
    w = 0.92;
    h = (w * imgRatio) / targetRatio;
  }
  w = Math.min(1, Math.max(MIN_CROP_FRAC, w));
  h = Math.min(1, Math.max(MIN_CROP_FRAC, h));
  return {
    x: (1 - w) / 2,
    y: (1 - h) / 2,
    w,
    h,
  };
}

export function PhotoEditorModal({
  source,
  mode,
  title,
  queueBadge,
  onConfirm,
  onCancel,
}: PhotoEditorModalProps) {
  const [loadedImg, setLoadedImg] = useState<HTMLImageElement | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [activeTool, setActiveTool] = useState<EditorTool>('crop');
  const [aspectId, setAspectId] = useState<AspectPresetId>(
    mode === 'profile' ? '1:1' : '4:3'
  );
  const [rotationDeg, setRotationDeg] = useState<0 | 90 | 180 | 270>(0);
  const [flipX, setFlipX] = useState(false);
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [saturate, setSaturate] = useState(100);
  const [cropBox, setCropBox] = useState<CropBox>({ x: 0.05, y: 0.05, w: 0.9, h: 0.9 });

  // Drawing state
  const [strokes, setStrokes] = useState<PhotoStroke[]>([]);
  const [activeStroke, setActiveStroke] = useState<PhotoStroke | null>(null);
  const [inkColor, setInkColor] = useState<string>('#FDE68A');
  const [brushSizeFrac, setBrushSizeFrac] = useState<number>(BRUSH_SIZES[1].sizeFrac);

  // Text overlay state
  const [textOverlays, setTextOverlays] = useState<PhotoTextOverlay[]>([]);
  const [textDraft, setTextDraft] = useState('');
  const [textBackdrop, setTextBackdrop] = useState(true);
  const [selectedTextId, setSelectedTextId] = useState<string | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const cropDragRef = useRef<{
    handle: DragHandle;
    startClientX: number;
    startClientY: number;
    startBox: CropBox;
    stageW: number;
    stageH: number;
  } | null>(null);

  const textDragRef = useRef<{
    id: string;
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
    stageW: number;
    stageH: number;
  } | null>(null);

  const targetRatio = useMemo(() => {
    if (mode === 'profile') return 1;
    const found = LISTING_ASPECT_OPTIONS.find((opt) => opt.id === aspectId);
    return found ? found.ratio : 4 / 3;
  }, [mode, aspectId]);

  const orientedDimensions = useMemo(() => {
    if (!loadedImg) return { w: 400, h: 300 };
    const natW = Math.max(1, loadedImg.naturalWidth || loadedImg.width);
    const natH = Math.max(1, loadedImg.naturalHeight || loadedImg.height);
    const swap = rotationDeg === 90 || rotationDeg === 270;
    return { w: swap ? natH : natW, h: swap ? natW : natH };
  }, [loadedImg, rotationDeg]);

  // Load File or string URL cleanly
  useEffect(() => {
    if (!source) {
      setLoadedImg(null);
      setLoadError(null);
      return;
    }

    let cancelled = false;
    let objectUrl: string | null = null;
    setLoadedImg(null);
    setLoadError(null);
    setSaving(false);
    setActiveTool('crop');
    setRotationDeg(0);
    setFlipX(false);
    setBrightness(100);
    setContrast(100);
    setSaturate(100);
    setStrokes([]);
    setActiveStroke(null);
    setTextOverlays([]);
    setTextDraft('');
    setSelectedTextId(null);
    setAspectId(mode === 'profile' ? '1:1' : '4:3');

    const img = new Image();
    if (typeof source === 'string' && !source.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      if (cancelled) return;
      setLoadedImg(img);
      const initRatio = mode === 'profile' ? 1 : 4 / 3;
      setCropBox(
        computeDefaultCropBox(
          img.naturalWidth || img.width,
          img.naturalHeight || img.height,
          initRatio
        )
      );
    };
    img.onerror = () => {
      if (cancelled) return;
      setLoadError(
        "Impossible de charger cette photo pour la retouche. Importez-la depuis votre téléphone."
      );
    };

    if (typeof source === 'string') {
      img.src = source;
    } else {
      objectUrl = URL.createObjectURL(source);
      img.src = objectUrl;
    }

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [source, mode]);

  const refitCropBox = useCallback(
    (nextW: number, nextH: number, nextRatio: number | null) => {
      setCropBox(computeDefaultCropBox(nextW, nextH, nextRatio));
    },
    []
  );

  // Draw live transformed preview (photo + strokes + text overlays) onto stage canvas
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !loadedImg) return;

    const maxPreviewSide = 780;
    const scale = Math.min(
      1,
      maxPreviewSide / Math.max(orientedDimensions.w, orientedDimensions.h)
    );
    const drawW = Math.max(1, Math.round(orientedDimensions.w * scale));
    const drawH = Math.max(1, Math.round(orientedDimensions.h * scale));

    canvas.width = drawW;
    canvas.height = drawH;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, drawW, drawH);
    const natW = Math.max(1, loadedImg.naturalWidth || loadedImg.width);
    const natH = Math.max(1, loadedImg.naturalHeight || loadedImg.height);

    ctx.save();
    if (typeof ctx.filter === 'string') {
      ctx.filter = `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturate}%)`;
    }
    ctx.translate(drawW / 2, drawH / 2);
    ctx.rotate((rotationDeg * Math.PI) / 180);
    if (flipX) ctx.scale(-1, 1);
    ctx.drawImage(
      loadedImg,
      (-natW * scale) / 2,
      (-natH * scale) / 2,
      natW * scale,
      natH * scale
    );
    ctx.restore();

    const combinedStrokes = activeStroke ? [...strokes, activeStroke] : strokes;
    drawStrokesAndTextOnContext(ctx, drawW, drawH, combinedStrokes, textOverlays);
  }, [
    loadedImg,
    orientedDimensions,
    rotationDeg,
    flipX,
    brightness,
    contrast,
    saturate,
    strokes,
    activeStroke,
    textOverlays,
  ]);

  const toStageNormalizedPoint = (clientX: number, clientY: number) => {
    const stage = stageRef.current;
    if (!stage) return null;
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)),
    };
  };

  // Crop dragging
  const handleStartCropDrag = (
    e: ReactPointerEvent<HTMLElement>,
    handle: DragHandle
  ) => {
    if (activeTool !== 'crop') return;
    e.preventDefault();
    e.stopPropagation();
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    cropDragRef.current = {
      handle,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startBox: { ...cropBox },
      stageW: rect.width,
      stageH: rect.height,
    };
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
  };

  // Freehand draw + crop + text stage pointer handlers
  const handleStagePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (activeTool !== 'draw') return;
    e.preventDefault();
    const pt = toStageNormalizedPoint(e.clientX, e.clientY);
    if (!pt) return;
    setActiveStroke({
      color: inkColor,
      sizeFrac: brushSizeFrac,
      points: [pt],
    });
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
  };

  const handleStagePointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    // 1. Freehand draw
    if (activeTool === 'draw' && activeStroke) {
      e.preventDefault();
      const pt = toStageNormalizedPoint(e.clientX, e.clientY);
      if (!pt) return;
      setActiveStroke((prev) =>
        prev ? { ...prev, points: [...prev.points, pt] } : null
      );
      return;
    }

    // 2. Text drag
    const td = textDragRef.current;
    if (td) {
      e.preventDefault();
      const dx = (e.clientX - td.startClientX) / td.stageW;
      const dy = (e.clientY - td.startClientY) / td.stageH;
      const nx = Math.max(0.08, Math.min(0.92, td.startX + dx));
      const ny = Math.max(0.08, Math.min(0.92, td.startY + dy));
      setTextOverlays((prev) =>
        prev.map((item) => (item.id === td.id ? { ...item, x: nx, y: ny } : item))
      );
      return;
    }

    // 3. Crop resize / move
    const d = cropDragRef.current;
    if (!d) return;
    e.preventDefault();

    const dx = (e.clientX - d.startClientX) / d.stageW;
    const dy = (e.clientY - d.startClientY) / d.stageH;
    const s = d.startBox;

    if (d.handle === 'move') {
      const nextX = Math.max(0, Math.min(1 - s.w, s.x + dx));
      const nextY = Math.max(0, Math.min(1 - s.h, s.y + dy));
      setCropBox({ ...s, x: nextX, y: nextY });
      return;
    }

    const stageRatio = d.stageW / d.stageH;
    const normRatio = targetRatio ? targetRatio / stageRatio : null;

    let left = s.x;
    let top = s.y;
    let right = s.x + s.w;
    let bottom = s.y + s.h;

    if (d.handle === 'nw' || d.handle === 'sw') {
      left = Math.max(0, Math.min(right - MIN_CROP_FRAC, s.x + dx));
    }
    if (d.handle === 'ne' || d.handle === 'se') {
      right = Math.min(1, Math.max(left + MIN_CROP_FRAC, s.x + s.w + dx));
    }
    if (d.handle === 'nw' || d.handle === 'ne') {
      top = Math.max(0, Math.min(bottom - MIN_CROP_FRAC, s.y + dy));
    }
    if (d.handle === 'sw' || d.handle === 'se') {
      bottom = Math.min(1, Math.max(top + MIN_CROP_FRAC, s.y + s.h + dy));
    }

    if (normRatio) {
      let w = right - left;
      let h = w / normRatio;

      if (d.handle === 'nw' || d.handle === 'ne') {
        if (bottom - h < 0) {
          h = bottom;
          w = h * normRatio;
        }
        if (d.handle === 'nw') {
          if (right - w < 0) {
            w = right;
            h = w / normRatio;
          }
          left = right - w;
        } else {
          if (left + w > 1) {
            w = 1 - left;
            h = w / normRatio;
          }
          right = left + w;
        }
        top = bottom - h;
      } else {
        if (top + h > 1) {
          h = 1 - top;
          w = h * normRatio;
        }
        if (d.handle === 'sw') {
          if (right - w < 0) {
            w = right;
            h = w / normRatio;
          }
          left = right - w;
        } else {
          if (left + w > 1) {
            w = 1 - left;
            h = w / normRatio;
          }
          right = left + w;
        }
        bottom = top + h;
      }
    }

    const finalW = Math.max(MIN_CROP_FRAC, right - left);
    const finalH = Math.max(MIN_CROP_FRAC, bottom - top);
    setCropBox({
      x: Math.max(0, Math.min(1 - finalW, left)),
      y: Math.max(0, Math.min(1 - finalH, top)),
      w: finalW,
      h: finalH,
    });
  };

  const handleStagePointerUp = () => {
    if (activeStroke) {
      setStrokes((prev) => [...prev, activeStroke]);
      setActiveStroke(null);
    }
    cropDragRef.current = null;
    textDragRef.current = null;
  };

  const handleRotate = () => {
    const nextRot = ((rotationDeg + 90) % 360) as 0 | 90 | 180 | 270;
    setRotationDeg(nextRot);
    // Keep existing strokes & text pinned to rotated photo coordinates: (x, y) -> (1 - y, x)
    setStrokes((prev) =>
      prev.map((st) => ({
        ...st,
        points: st.points.map((p) => ({ x: 1 - p.y, y: p.x })),
      }))
    );
    setTextOverlays((prev) =>
      prev.map((item) => ({ ...item, x: 1 - item.y, y: item.x }))
    );

    if (loadedImg) {
      const natW = Math.max(1, loadedImg.naturalWidth || loadedImg.width);
      const natH = Math.max(1, loadedImg.naturalHeight || loadedImg.height);
      const swap = nextRot === 90 || nextRot === 270;
      refitCropBox(swap ? natH : natW, swap ? natW : natH, targetRatio);
    }
  };

  const handleFlipX = () => {
    setFlipX((prev) => !prev);
    // Keep existing strokes & text pinned to mirrored coordinates: (x, y) -> (1 - x, y)
    setStrokes((prev) =>
      prev.map((st) => ({
        ...st,
        points: st.points.map((p) => ({ x: 1 - p.x, y: p.y })),
      }))
    );
    setTextOverlays((prev) =>
      prev.map((item) => ({ ...item, x: 1 - item.x }))
    );
    setCropBox((prev) => ({ ...prev, x: Math.max(0, 1 - prev.x - prev.w) }));
  };

  const handleSelectAspect = (nextId: AspectPresetId) => {
    setAspectId(nextId);
    const opt = LISTING_ASPECT_OPTIONS.find((o) => o.id === nextId);
    refitCropBox(orientedDimensions.w, orientedDimensions.h, opt ? opt.ratio : null);
  };

  const handleAddTextOverlay = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = textDraft.trim().slice(0, 48);
    if (!trimmed) return;
    const id = `txt_${Date.now()}`;
    setTextOverlays((prev) => [
      ...prev,
      {
        id,
        text: trimmed,
        color: inkColor,
        withBackdrop: textBackdrop,
        x: cropBox.x + cropBox.w / 2,
        y: cropBox.y + cropBox.h / 2,
      },
    ]);
    setSelectedTextId(id);
    setTextDraft('');
  };

  const handleStartTextDrag = (
    e: ReactPointerEvent<HTMLDivElement>,
    item: PhotoTextOverlay
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    setSelectedTextId(item.id);
    textDragRef.current = {
      id: item.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startX: item.x,
      startY: item.y,
      stageW: rect.width,
      stageH: rect.height,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
  };

  const handleUndoStroke = () => {
    setStrokes((prev) => prev.slice(0, -1));
  };

  const handleResetAll = () => {
    const defaultAspect: AspectPresetId = mode === 'profile' ? '1:1' : '4:3';
    setRotationDeg(0);
    setFlipX(false);
    setBrightness(100);
    setContrast(100);
    setSaturate(100);
    setStrokes([]);
    setActiveStroke(null);
    setTextOverlays([]);
    setSelectedTextId(null);
    setAspectId(defaultAspect);
    if (loadedImg) {
      const natW = Math.max(1, loadedImg.naturalWidth || loadedImg.width);
      const natH = Math.max(1, loadedImg.naturalHeight || loadedImg.height);
      refitCropBox(natW, natH, mode === 'profile' ? 1 : 4 / 3);
    }
  };

  const handleApply = () => {
    if (!loadedImg || saving) return;
    setSaving(true);
    setLoadError(null);

    try {
      const params: PhotoEditParams = {
        cropX: cropBox.x,
        cropY: cropBox.y,
        cropW: cropBox.w,
        cropH: cropBox.h,
        rotationDeg,
        flipX,
        brightness,
        contrast,
        saturate,
        strokes,
        textOverlays,
      };
      const maxDim = mode === 'profile' ? 450 : 760;
      const maxBytes = mode === 'profile' ? 140000 : 82000;
      const dataUrl = renderEditedPhotoDataUrl(loadedImg, params, maxDim, maxBytes);
      onConfirm(dataUrl);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : "Impossible d'enregistrer la retouche."
      );
      setSaving(false);
    }
  };

  if (!source) return null;

  const hasEdits =
    rotationDeg !== 0 ||
    flipX ||
    brightness !== 100 ||
    contrast !== 100 ||
    saturate !== 100 ||
    strokes.length > 0 ||
    textOverlays.length > 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title || 'Studio photo'}
      className="fixed inset-0 z-[130] bg-[#06130E] text-white flex flex-col select-none"
    >
      {/* Top Messenger-Style Floating Action Header */}
      <div className="px-3 sm:px-5 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2.5 flex items-center justify-between gap-2 bg-black/45 border-b border-white/10 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onCancel}
            aria-label="Fermer"
            title="Annuler"
            className="w-10 h-10 rounded-full flex items-center justify-center bg-white/10 hover:bg-white/20 text-white transition cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
          <div className="min-w-0 hidden sm:block">
            <div className="text-xs font-semibold text-white truncate">
              {title || (mode === 'profile' ? 'Photo de profil' : 'Photo du logement')}
            </div>
            {queueBadge && (
              <div className="text-[11px] font-mono text-[#FDE68A]">{queueBadge}</div>
            )}
          </div>
          {queueBadge && (
            <span className="sm:hidden text-xs font-mono font-semibold text-[#FDE68A]">
              {queueBadge}
            </span>
          )}
        </div>

        {/* WhatsApp-Inspired Top Right Tool Icons */}
        <div className="flex items-center gap-1.5">
          {activeTool === 'draw' && strokes.length > 0 && (
            <button
              type="button"
              onClick={handleUndoStroke}
              aria-label="Annuler le dernier tracé"
              title="Annuler le dernier tracé"
              className="w-10 h-10 rounded-full flex items-center justify-center bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
            >
              <Undo2 className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
          {hasEdits && (
            <button
              type="button"
              onClick={handleResetAll}
              aria-label="Tout réinitialiser"
              title="Réinitialiser"
              className="w-10 h-10 rounded-full flex items-center justify-center bg-white/10 hover:bg-white/20 text-white/85 transition cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setActiveTool('crop')}
            aria-label="Rogner et pivoter"
            title="Rogner & Pivoter"
            className={`w-10 h-10 rounded-full flex items-center justify-center transition cursor-pointer ${
              activeTool === 'crop'
                ? 'bg-[#FDE68A] text-[#082B20]'
                : 'bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <Crop className="w-4 h-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setActiveTool('draw')}
            aria-label="Dessiner sur la photo"
            title="Dessiner"
            className={`w-10 h-10 rounded-full flex items-center justify-center transition cursor-pointer ${
              activeTool === 'draw'
                ? 'bg-[#FDE68A] text-[#082B20]'
                : 'bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <Pencil className="w-4 h-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setActiveTool('text')}
            aria-label="Ajouter un texte"
            title="Texte"
            className={`w-10 h-10 rounded-full flex items-center justify-center transition cursor-pointer ${
              activeTool === 'text'
                ? 'bg-[#FDE68A] text-[#082B20]'
                : 'bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <Type className="w-4 h-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setActiveTool('adjust')}
            aria-label="Filtres et luminosité"
            title="Filtres & Retouches"
            className={`w-10 h-10 rounded-full flex items-center justify-center transition cursor-pointer ${
              activeTool === 'adjust'
                ? 'bg-[#FDE68A] text-[#082B20]'
                : 'bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Center Full-Screen Canvas Stage */}
      <div className="flex-1 min-h-0 flex items-center justify-center p-3 sm:p-6 overflow-hidden">
        {loadError ? (
          <div className="py-10 px-5 text-center space-y-3 max-w-sm rounded-2xl bg-black/50 border border-white/15">
            <p className="text-xs text-[#FCA5A5] leading-relaxed">{loadError}</p>
            <button
              type="button"
              onClick={onCancel}
              className="px-4 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-semibold text-white cursor-pointer"
            >
              Fermer
            </button>
          </div>
        ) : !loadedImg ? (
          <div className="flex flex-col items-center gap-2 text-xs text-white/75">
            <Loader2 className="w-7 h-7 animate-spin text-[#FDE68A]" aria-hidden="true" />
            <span>Préparation de la photo…</span>
          </div>
        ) : (
          <div
            ref={stageRef}
            onPointerDown={handleStagePointerDown}
            onPointerMove={handleStagePointerMove}
            onPointerUp={handleStagePointerUp}
            onPointerCancel={handleStagePointerUp}
            className={`relative inline-block max-w-full max-h-full touch-none overflow-hidden rounded-lg shadow-2xl ${
              activeTool === 'draw' ? 'cursor-crosshair' : ''
            }`}
            style={{
              aspectRatio: `${orientedDimensions.w} / ${orientedDimensions.h}`,
              maxHeight: '100%',
            }}
          >
            <canvas
              ref={previewCanvasRef}
              className="block w-full h-full object-contain pointer-events-none"
            />

            {/* Interactive Crop Frame (visible cleanly as subtle frame outside crop tool, active handles in crop tool) */}
            <div
              onPointerDown={(e) => handleStartCropDrag(e, 'move')}
              style={{
                left: `${cropBox.x * 100}%`,
                top: `${cropBox.y * 100}%`,
                width: `${cropBox.w * 100}%`,
                height: `${cropBox.h * 100}%`,
                boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.56)',
              }}
              className={`absolute ${
                activeTool === 'crop'
                  ? 'border-2 border-white cursor-move touch-none'
                  : 'border border-white/40 pointer-events-none'
              }`}
            >
              {mode === 'profile' && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 rounded-full border border-white/80"
                />
              )}

              {activeTool === 'crop' && (
                <>
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3"
                  >
                    <div className="border-r border-b border-white/25" />
                    <div className="border-r border-b border-white/25" />
                    <div className="border-b border-white/25" />
                    <div className="border-r border-b border-white/25" />
                    <div className="border-r border-b border-white/25" />
                    <div className="border-b border-white/25" />
                    <div className="border-r border-white/25" />
                    <div className="border-r border-white/25" />
                    <div />
                  </div>

                  {(
                    [
                      { id: 'nw', pos: '-top-5 -left-5', corner: 'top-4 left-4 border-t-4 border-l-4' },
                      { id: 'ne', pos: '-top-5 -right-5', corner: 'top-4 right-4 border-t-4 border-r-4' },
                      { id: 'sw', pos: '-bottom-5 -left-5', corner: 'bottom-4 left-4 border-b-4 border-l-4' },
                      { id: 'se', pos: '-bottom-5 -right-5', corner: 'bottom-4 right-4 border-b-4 border-r-4' },
                    ] as const
                  ).map((h) => (
                    <button
                      key={h.id}
                      type="button"
                      aria-label={`Redimensionner coin ${h.id}`}
                      onPointerDown={(e) => handleStartCropDrag(e, h.id)}
                      className={`absolute ${h.pos} w-11 h-11 flex items-center justify-center touch-none cursor-nwse-resize z-10`}
                    >
                      <span
                        className={`pointer-events-none absolute w-4 h-4 border-[#FDE68A] ${h.corner}`}
                      />
                    </button>
                  ))}
                </>
              )}
            </div>

            {/* Interactive Text Drag Targets when Text Tool is active */}
            {activeTool === 'text' &&
              textOverlays.map((item) => {
                const isSelected = selectedTextId === item.id;
                return (
                  <div
                    key={item.id}
                    onPointerDown={(e) => handleStartTextDrag(e, item)}
                    style={{
                      left: `${item.x * 100}%`,
                      top: `${item.y * 100}%`,
                    }}
                    className={`absolute -translate-x-1/2 -translate-y-1/2 px-3 py-1.5 rounded-lg cursor-move touch-none z-20 ${
                      isSelected
                        ? 'ring-2 ring-[#FDE68A] bg-black/25'
                        : 'hover:ring-1 hover:ring-white/60'
                    }`}
                  >
                    <span className="opacity-0 text-sm font-bold whitespace-nowrap">
                      {item.text}
                    </span>
                  </div>
                );
              })}
          </div>
        )}
      </div>

      {/* Bottom Messenger-Style Controls + Round Confirm Button */}
      <div className="px-3 sm:px-5 pt-2.5 pb-[max(0.9rem,env(safe-area-inset-bottom))] bg-black/60 border-t border-white/10 shrink-0">
        <div className="max-w-3xl mx-auto flex items-end gap-3">
          {/* Active Tool Controls */}
          <div className="flex-1 min-w-0 space-y-2">
            {activeTool === 'crop' && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleRotate}
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-full bg-white/12 hover:bg-white/20 text-xs font-medium text-white cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5 text-[#FDE68A]" aria-hidden="true" />
                  <span>Pivoter</span>
                </button>
                <button
                  type="button"
                  onClick={handleFlipX}
                  className={`inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer transition ${
                    flipX
                      ? 'bg-[#FDE68A] text-[#082B20]'
                      : 'bg-white/12 hover:bg-white/20 text-white'
                  }`}
                >
                  <FlipHorizontal2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Miroir</span>
                </button>

                {mode === 'listing' && (
                  <div className="flex items-center gap-1 p-1 rounded-full bg-white/10">
                    {LISTING_ASPECT_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleSelectAspect(opt.id)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition cursor-pointer ${
                          aspectId === opt.id
                            ? 'bg-white text-[#082B20]'
                            : 'text-white/80 hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeTool === 'draw' && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5">
                    {INK_COLORS.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        aria-label={`Couleur ${c.label}`}
                        onClick={() => setInkColor(c.value)}
                        style={{ backgroundColor: c.value }}
                        className={`w-7 h-7 rounded-full border-2 transition cursor-pointer ${
                          inkColor === c.value
                            ? 'border-[#FDE68A] scale-110 ring-2 ring-white/40'
                            : 'border-white/40'
                        }`}
                      />
                    ))}
                  </div>

                  <div className="flex items-center gap-1 p-1 rounded-full bg-white/10 ml-auto sm:ml-2">
                    {BRUSH_SIZES.map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => setBrushSizeFrac(b.sizeFrac)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition cursor-pointer ${
                          brushSizeFrac === b.sizeFrac
                            ? 'bg-[#FDE68A] text-[#082B20]'
                            : 'text-white/80 hover:text-white'
                        }`}
                      >
                        {b.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {activeTool === 'text' && (
              <div className="space-y-2">
                <form onSubmit={handleAddTextOverlay} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={textDraft}
                    onChange={(e) => setTextDraft(e.target.value)}
                    placeholder="Écrire sur la photo…"
                    maxLength={48}
                    className="flex-1 min-w-0 min-h-[40px] rounded-full bg-white text-[#082B20] placeholder-[#6B7280] px-3.5 py-1.5 text-xs sm:text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[#FDE68A]"
                  />
                  <button
                    type="submit"
                    disabled={!textDraft.trim()}
                    aria-label="Ajouter le texte"
                    className="min-h-[40px] px-3.5 py-1.5 rounded-full bg-[#FDE68A] text-[#082B20] disabled:opacity-40 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    <span>Ajouter</span>
                  </button>
                </form>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5">
                    {INK_COLORS.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        aria-label={`Couleur texte ${c.label}`}
                        onClick={() => {
                          setInkColor(c.value);
                          if (selectedTextId) {
                            setTextOverlays((prev) =>
                              prev.map((item) =>
                                item.id === selectedTextId
                                  ? { ...item, color: c.value }
                                  : item
                              )
                            );
                          }
                        }}
                        style={{ backgroundColor: c.value }}
                        className={`w-6 h-6 rounded-full border-2 transition cursor-pointer ${
                          inkColor === c.value
                            ? 'border-[#FDE68A] scale-110'
                            : 'border-white/40'
                        }`}
                      />
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => setTextBackdrop((prev) => !prev)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer ${
                      textBackdrop
                        ? 'bg-white text-[#082B20]'
                        : 'bg-white/12 text-white/85'
                    }`}
                  >
                    Fond
                  </button>

                  {selectedTextId && (
                    <button
                      type="button"
                      onClick={() => {
                        setTextOverlays((prev) =>
                          prev.filter((item) => item.id !== selectedTextId)
                        );
                        setSelectedTextId(null);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#B91C1C] text-white text-[11px] font-medium cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" aria-hidden="true" />
                      <span>Supprimer texte</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {activeTool === 'adjust' && (
              <div className="space-y-2.5">
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                  {FILTER_PRESETS.map((preset) => {
                    const isActive =
                      brightness === preset.brightness &&
                      contrast === preset.contrast &&
                      saturate === preset.saturate;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          setBrightness(preset.brightness);
                          setContrast(preset.contrast);
                          setSaturate(preset.saturate);
                        }}
                        className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition cursor-pointer ${
                          isActive
                            ? 'bg-[#FDE68A] text-[#082B20] font-semibold'
                            : 'bg-white/12 text-white/90 hover:bg-white/20'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-3 gap-2.5 text-[11px]">
                  <label className="space-y-0.5 block">
                    <span className="text-white/75 block truncate">
                      Lumière <strong className="font-mono text-[#FDE68A]">{brightness}%</strong>
                    </span>
                    <input
                      type="range"
                      min={70}
                      max={145}
                      value={brightness}
                      onChange={(e) => setBrightness(Number(e.target.value))}
                      className="w-full accent-[#FDE68A] cursor-pointer"
                    />
                  </label>
                  <label className="space-y-0.5 block">
                    <span className="text-white/75 block truncate">
                      Contraste <strong className="font-mono text-[#FDE68A]">{contrast}%</strong>
                    </span>
                    <input
                      type="range"
                      min={75}
                      max={145}
                      value={contrast}
                      onChange={(e) => setContrast(Number(e.target.value))}
                      className="w-full accent-[#FDE68A] cursor-pointer"
                    />
                  </label>
                  <label className="space-y-0.5 block">
                    <span className="text-white/75 block truncate">
                      Couleurs <strong className="font-mono text-[#FDE68A]">{saturate}%</strong>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={150}
                      value={saturate}
                      onChange={(e) => setSaturate(Number(e.target.value))}
                      className="w-full accent-[#FDE68A] cursor-pointer"
                    />
                  </label>
                </div>
              </div>
            )}
          </div>

          {/* Iconic Round Green Confirm FAB (like WhatsApp's send/apply button) */}
          <button
            type="button"
            disabled={!loadedImg || saving || Boolean(loadError)}
            onClick={handleApply}
            aria-label="Valider la photo"
            title="Valider la photo"
            className="w-14 h-14 rounded-full bg-[#10B981] hover:bg-[#059669] active:scale-95 disabled:opacity-45 text-white flex items-center justify-center shadow-[0_8px_28px_rgba(16,185,129,0.5)] transition cursor-pointer shrink-0"
          >
            {saving ? (
              <Loader2 className="w-6 h-6 animate-spin" aria-hidden="true" />
            ) : (
              <Check className="w-7 h-7" strokeWidth={2.5} aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
