import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Crop,
  FlipHorizontal2,
  Loader2,
  Music2,
  Pencil,
  Plus,
  RotateCcw,
  RotateCw,
  SkipForward,
  SlidersHorizontal,
  Trash2,
  Type,
  Undo2,
  X,
  ZoomIn,
} from 'lucide-react';
import { formatSecondsMmSs, getYouTubeThumbnailUrl } from '../utils/youtube';
import { StoryYouTubePicker, type StoryMusicValue } from './StoryYouTubePicker';
import {
  drawStrokesAndTextOnContext,
  renderEditedPhotoDataUrl,
  type PhotoEditParams,
  type PhotoStroke,
  type PhotoTextOverlay,
} from '../utils/media';

export type PhotoEditorMode = 'profile' | 'listing' | 'story';

type EditorTool = 'crop' | 'draw' | 'text' | 'adjust' | 'music';
type AspectPresetId = '9:16' | '4:5' | '1:1' | '4:3' | '16:9' | 'free';

interface AspectOption {
  id: AspectPresetId;
  label: string;
  ratio: number | null;
}

const LISTING_ASPECT_OPTIONS: AspectOption[] = [
  { id: 'free', label: 'Libre', ratio: null },
  { id: '4:3', label: '4:3', ratio: 4 / 3 },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
];

const STORY_ASPECT_OPTIONS: AspectOption[] = [
  { id: 'free', label: 'Libre', ratio: null },
  { id: '9:16', label: '9:16', ratio: 9 / 16 },
  { id: '4:5', label: '4:5', ratio: 4 / 5 },
  { id: '1:1', label: '1:1', ratio: 1 },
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
  { id: 'orange', label: 'Orange', value: '#FB923C' },
  { id: 'dark', label: 'Noir', value: '#111827' },
];

const BRUSH_SIZES = [
  { id: 'thin', label: 'Fin', sizeFrac: 0.007 },
  { id: 'med', label: 'Moyen', sizeFrac: 0.014 },
  { id: 'thick', label: 'Épais', sizeFrac: 0.026 },
];

type DragHandle = 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'w' | 'e';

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
  canSkip?: boolean;
  onSkip?: () => void;
  storyMusic?: {
    value: StoryMusicValue;
    onChange: (next: StoryMusicValue) => void;
  };
  allowMusicTrim?: boolean;
  onConfirm: (editedDataUrl: string) => void;
  onCancel: () => void;
}

const MIN_CROP_FRAC = 0.16;

function computeDefaultCropBox(
  imgW: number,
  imgH: number,
  targetRatio: number | null
): CropBox {
  if (!targetRatio || imgW <= 0 || imgH <= 0) {
    return { x: 0, y: 0, w: 1, h: 1 };
  }
  const imgRatio = imgW / imgH;
  let w = 1;
  let h = 1;
  if (imgRatio > targetRatio) {
    h = 1;
    w = (h * targetRatio) / imgRatio;
  } else {
    w = 1;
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
  canSkip = false,
  onSkip,
  storyMusic,
  allowMusicTrim = true,
  onConfirm,
  onCancel,
}: PhotoEditorModalProps) {
  const [loadedImg, setLoadedImg] = useState<HTMLImageElement | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const aspectOptions = mode === 'story' ? STORY_ASPECT_OPTIONS : LISTING_ASPECT_OPTIONS;
  const defaultAspectId: AspectPresetId = mode === 'profile' ? '1:1' : 'free';
  const defaultAspectRatio: number | null = mode === 'profile' ? 1 : null;

  const [activeTool, setActiveTool] = useState<EditorTool>('crop');
  const [aspectId, setAspectId] = useState<AspectPresetId>(defaultAspectId);
  const [rotationDeg, setRotationDeg] = useState<0 | 90 | 180 | 270>(0);
  const [flipX, setFlipX] = useState(false);
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [saturate, setSaturate] = useState(100);
  const [cropBox, setCropBox] = useState<CropBox>({ x: 0, y: 0, w: 1, h: 1 });
  const [baseCropSize, setBaseCropSize] = useState<{ w: number; h: number }>({
    w: 1,
    h: 1,
  });

  // Drawing state
  const [strokes, setStrokes] = useState<PhotoStroke[]>([]);
  const [activeStroke, setActiveStroke] = useState<PhotoStroke | null>(null);
  const [inkColor, setInkColor] = useState<string>('#FFFFFF');
  const [brushSizeFrac, setBrushSizeFrac] = useState<number>(BRUSH_SIZES[1].sizeFrac);

  // Text overlay state
  const [textOverlays, setTextOverlays] = useState<PhotoTextOverlay[]>([]);
  const [textDraft, setTextDraft] = useState('');
  const [textBackdrop, setTextBackdrop] = useState(true);
  const [selectedTextId, setSelectedTextId] = useState<string | null>(null);

  const stageViewportRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [stageArea, setStageArea] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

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
    const found = aspectOptions.find((opt) => opt.id === aspectId);
    return found ? found.ratio : defaultAspectRatio;
  }, [mode, aspectId, aspectOptions, defaultAspectRatio]);

  const orientedDimensions = useMemo(() => {
    if (!loadedImg) return { w: 400, h: 300 };
    const natW = Math.max(1, loadedImg.naturalWidth || loadedImg.width);
    const natH = Math.max(1, loadedImg.naturalHeight || loadedImg.height);
    const swap = rotationDeg === 90 || rotationDeg === 270;
    return { w: swap ? natH : natW, h: swap ? natW : natH };
  }, [loadedImg, rotationDeg]);

  // Measure available center viewport so the entire photo fits cleanly with handle padding
  useEffect(() => {
    const el = stageViewportRef.current;
    if (!el || !source) return;
    const measure = () => {
      const style = window.getComputedStyle(el);
      const padX = parseFloat(style.paddingLeft || '0') + parseFloat(style.paddingRight || '0');
      const padY = parseFloat(style.paddingTop || '0') + parseFloat(style.paddingBottom || '0');
      const w = Math.max(0, Math.floor(el.clientWidth - padX));
      const h = Math.max(0, Math.floor(el.clientHeight - padY));
      setStageArea((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [source, activeTool]);

  const fittedStageSize = useMemo(() => {
    if (stageArea.w <= 0 || stageArea.h <= 0) return null;
    const imgRatio = orientedDimensions.w / Math.max(1, orientedDimensions.h);
    const areaRatio = stageArea.w / stageArea.h;
    if (areaRatio > imgRatio) {
      const h = stageArea.h;
      return { w: Math.max(1, Math.round(h * imgRatio)), h };
    }
    const w = stageArea.w;
    return { w, h: Math.max(1, Math.round(w / imgRatio)) };
  }, [stageArea, orientedDimensions]);

  // Derived zoom level (100%..250%) from current crop box relative to max fit
  const currentZoomPct = useMemo(() => {
    if (baseCropSize.w <= 0 || cropBox.w <= 0) return 100;
    const ratio = baseCropSize.w / cropBox.w;
    return Math.round(Math.max(100, Math.min(250, ratio * 100)));
  }, [baseCropSize.w, cropBox.w]);

  // Handle Escape key and Android Back press cleanly without closing parent modals
  useEffect(() => {
    if (!source) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }
    };
    const onBackPress = (e: Event) => {
      e.preventDefault();
      onCancel();
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('lk-back-press', onBackPress);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('lk-back-press', onBackPress);
    };
  }, [source, onCancel]);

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
    setInkColor(mode === 'profile' ? '#FFFFFF' : '#FDE68A');
    setAspectId(defaultAspectId);

    const img = new Image();
    if (typeof source === 'string' && !source.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      if (cancelled) return;
      setLoadedImg(img);
      const box = computeDefaultCropBox(
        img.naturalWidth || img.width,
        img.naturalHeight || img.height,
        defaultAspectRatio
      );
      setCropBox(box);
      setBaseCropSize({ w: box.w, h: box.h });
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
      const box = computeDefaultCropBox(nextW, nextH, nextRatio);
      setCropBox(box);
      setBaseCropSize({ w: box.w, h: box.h });
    },
    []
  );

  // Draw live transformed preview (photo + strokes + text overlays) onto stage canvas
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !loadedImg) return;

    const maxPreviewSide = 820;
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

  // Crop dragging (supports move, 4 corners, and 4 side edges)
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

  // Freehand draw stage pointer down
  const handleStagePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (activeTool !== 'draw') return;
    e.preventDefault();
    e.stopPropagation();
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
      e.stopPropagation();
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
      e.stopPropagation();
      const dx = (e.clientX - td.startClientX) / td.stageW;
      const dy = (e.clientY - td.startClientY) / td.stageH;
      const nx = Math.max(0.08, Math.min(0.92, td.startX + dx));
      const ny = Math.max(0.08, Math.min(0.92, td.startY + dy));
      setTextOverlays((prev) =>
        prev.map((item) => (item.id === td.id ? { ...item, x: nx, y: ny } : item))
      );
      return;
    }

    // 3. Crop move / 8-handle resize
    const d = cropDragRef.current;
    if (!d) return;
    e.preventDefault();
    e.stopPropagation();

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

    if (d.handle === 'nw' || d.handle === 'sw' || d.handle === 'w') {
      left = Math.max(0, Math.min(right - MIN_CROP_FRAC, s.x + dx));
    }
    if (d.handle === 'ne' || d.handle === 'se' || d.handle === 'e') {
      right = Math.min(1, Math.max(left + MIN_CROP_FRAC, s.x + s.w + dx));
    }
    if (d.handle === 'nw' || d.handle === 'ne' || d.handle === 'n') {
      top = Math.max(0, Math.min(bottom - MIN_CROP_FRAC, s.y + dy));
    }
    if (d.handle === 'sw' || d.handle === 'se' || d.handle === 's') {
      bottom = Math.min(1, Math.max(top + MIN_CROP_FRAC, s.y + s.h + dy));
    }

    if (normRatio) {
      if (d.handle === 'n' || d.handle === 's') {
        const h = Math.max(MIN_CROP_FRAC, bottom - top);
        let w = h * normRatio;
        const cx = (s.x + s.x + s.w) / 2;
        if (w > 1) {
          w = 1;
          const adjH = w / normRatio;
          if (d.handle === 'n') top = bottom - adjH;
          else bottom = top + adjH;
        }
        left = Math.max(0, Math.min(1 - w, cx - w / 2));
        right = left + w;
      } else if (d.handle === 'w' || d.handle === 'e') {
        const w = Math.max(MIN_CROP_FRAC, right - left);
        let h = w / normRatio;
        const cy = (s.y + s.y + s.h) / 2;
        if (h > 1) {
          h = 1;
          const adjW = h * normRatio;
          if (d.handle === 'w') left = right - adjW;
          else right = left + adjW;
        }
        top = Math.max(0, Math.min(1 - h, cy - h / 2));
        bottom = top + h;
      } else {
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
    }

    const finalW = Math.max(MIN_CROP_FRAC, Math.min(1, right - left));
    const finalH = Math.max(MIN_CROP_FRAC, Math.min(1, bottom - top));
    setCropBox({
      x: Math.max(0, Math.min(1 - finalW, left)),
      y: Math.max(0, Math.min(1 - finalH, top)),
      w: finalW,
      h: finalH,
    });
  };

  const handleStagePointerUp = (e: ReactPointerEvent<HTMLElement>) => {
    e.stopPropagation();
    if (activeStroke) {
      setStrokes((prev) => [...prev, activeStroke]);
      setActiveStroke(null);
    }
    cropDragRef.current = null;
    textDragRef.current = null;
  };

  const handleZoomChange = (nextPct: number) => {
    const zoom = Math.max(1, Math.min(2.5, nextPct / 100));
    const targetW = Math.max(MIN_CROP_FRAC, Math.min(1, baseCropSize.w / zoom));
    const targetH = Math.max(MIN_CROP_FRAC, Math.min(1, baseCropSize.h / zoom));
    setCropBox((prev) => {
      const cx = prev.x + prev.w / 2;
      const cy = prev.y + prev.h / 2;
      return {
        x: Math.max(0, Math.min(1 - targetW, cx - targetW / 2)),
        y: Math.max(0, Math.min(1 - targetH, cy - targetH / 2)),
        w: targetW,
        h: targetH,
      };
    });
  };

  const handleRotate = () => {
    const nextRot = ((rotationDeg + 90) % 360) as 0 | 90 | 180 | 270;
    setRotationDeg(nextRot);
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
    const opt = aspectOptions.find((o) => o.id === nextId);
    refitCropBox(orientedDimensions.w, orientedDimensions.h, opt ? opt.ratio : null);
  };

  const handleAddTextOverlay = (e: FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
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
    setRotationDeg(0);
    setFlipX(false);
    setBrightness(100);
    setContrast(100);
    setSaturate(100);
    setStrokes([]);
    setActiveStroke(null);
    setTextOverlays([]);
    setSelectedTextId(null);
    setAspectId(defaultAspectId);
    if (loadedImg) {
      const natW = Math.max(1, loadedImg.naturalWidth || loadedImg.width);
      const natH = Math.max(1, loadedImg.naturalHeight || loadedImg.height);
      refitCropBox(natW, natH, defaultAspectRatio);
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
      const maxDim = mode === 'profile' ? 450 : mode === 'story' ? 1080 : 760;
      const maxBytes = mode === 'profile' ? 140000 : mode === 'story' ? 195000 : 82000;
      const dataUrl = renderEditedPhotoDataUrl(loadedImg, params, maxDim, maxBytes);
      setSaving(false);
      onConfirm(dataUrl);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : "Impossible d'enregistrer la retouche."
      );
      setSaving(false);
    }
  };

  if (!source || typeof document === 'undefined') return null;

  const isCropped =
    Math.abs(cropBox.w - baseCropSize.w) > 0.015 ||
    Math.abs(cropBox.h - baseCropSize.h) > 0.015 ||
    (Math.abs(baseCropSize.w - 1) < 0.01 && cropBox.x > 0.015) ||
    (Math.abs(baseCropSize.h - 1) < 0.01 && cropBox.y > 0.015);

  const hasEdits =
    rotationDeg !== 0 ||
    flipX ||
    brightness !== 100 ||
    contrast !== 100 ||
    saturate !== 100 ||
    strokes.length > 0 ||
    textOverlays.length > 0 ||
    currentZoomPct > 100 ||
    isCropped;

  const showSideColorPalette = activeTool === 'draw' || activeTool === 'text';

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title || 'Studio photo'}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      className="fixed inset-0 z-[140] bg-black text-white flex flex-col select-none"
    >
      {/* WhatsApp-Style Pure Black Top Toolbar */}
      <div className="px-3 sm:px-5 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2.5 flex items-center justify-between gap-2 bg-gradient-to-b from-black/95 to-black/60 shrink-0 z-30">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onCancel();
            }}
            aria-label="Fermer"
            title="Fermer sans enregistrer"
            className="w-10 h-10 rounded-full flex items-center justify-center bg-white/12 hover:bg-white/22 text-white transition cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>

          <div className="min-w-0">
            <div className="text-xs font-semibold text-white truncate max-w-[140px] sm:max-w-xs">
              {title || (mode === 'profile' ? 'Photo de profil' : 'Modifier la photo')}
            </div>
            {queueBadge && (
              <div className="text-[11px] font-mono text-[#25D366] font-semibold">
                Photo {queueBadge}
              </div>
            )}
          </div>
        </div>

        {/* Right Tool Icons (Crop, Draw, Text, Filters + Undo/Reset) */}
        <div className="flex items-center gap-1.5">
          {activeTool === 'draw' && strokes.length > 0 && (
            <button
              type="button"
              onClick={handleUndoStroke}
              aria-label="Annuler le dernier tracé"
              title="Annuler le dernier tracé"
              className="w-10 h-10 rounded-full flex items-center justify-center bg-white/12 hover:bg-white/22 text-white transition cursor-pointer"
            >
              <Undo2 className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
          {hasEdits && (
            <button
              type="button"
              onClick={handleResetAll}
              aria-label="Réinitialiser"
              title="Tout réinitialiser"
              className="w-10 h-10 rounded-full flex items-center justify-center bg-white/12 hover:bg-white/22 text-white/85 transition cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
          {canSkip && onSkip && (
            <button
              type="button"
              onClick={onSkip}
              aria-label="Passer cette photo"
              title="Passer cette photo"
              className="h-10 px-2.5 rounded-full flex items-center gap-1 bg-white/12 hover:bg-white/22 text-white text-xs font-medium transition cursor-pointer"
            >
              <SkipForward className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Passer</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setActiveTool('crop')}
            aria-label="Rogner et pivoter"
            title="Rogner & Pivoter"
            className={`w-10 h-10 rounded-full flex items-center justify-center transition cursor-pointer ${
              activeTool === 'crop'
                ? 'bg-[#25D366] text-[#052311]'
                : 'bg-white/12 text-white hover:bg-white/22'
            }`}
          >
            <Crop className="w-4 h-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setActiveTool('draw')}
            aria-label="Dessiner"
            title="Dessiner"
            className={`w-10 h-10 rounded-full flex items-center justify-center transition cursor-pointer ${
              activeTool === 'draw'
                ? 'bg-[#25D366] text-[#052311]'
                : 'bg-white/12 text-white hover:bg-white/22'
            }`}
          >
            <Pencil className="w-4 h-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setActiveTool('text')}
            aria-label="Texte"
            title="Ajouter du texte"
            className={`w-10 h-10 rounded-full flex items-center justify-center transition cursor-pointer ${
              activeTool === 'text'
                ? 'bg-[#25D366] text-[#052311]'
                : 'bg-white/12 text-white hover:bg-white/22'
            }`}
          >
            <Type className="w-4 h-4" aria-hidden="true" />
          </button>

          {storyMusic && (
            <button
              type="button"
              onClick={() => setActiveTool(activeTool === 'music' ? 'crop' : 'music')}
              aria-label="Lier une musique YouTube"
              title="Lier une musique YouTube"
              className={`relative w-10 h-10 rounded-full flex items-center justify-center transition cursor-pointer ${
                activeTool === 'music'
                  ? 'bg-[#25D366] text-[#052311]'
                  : 'bg-white/12 text-white hover:bg-white/22'
              }`}
            >
              <Music2 className="w-4 h-4" aria-hidden="true" />
              {storyMusic.value.videoId && activeTool !== 'music' && (
                <span
                  aria-hidden="true"
                  className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#25D366] ring-2 ring-black"
                />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => setActiveTool('adjust')}
            aria-label="Filtres et lumière"
            title="Filtres & Retouches"
            className={`w-10 h-10 rounded-full flex items-center justify-center transition cursor-pointer ${
              activeTool === 'adjust'
                ? 'bg-[#25D366] text-[#052311]'
                : 'bg-white/12 text-white hover:bg-white/22'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Center Full-Screen Photo Stage */}
      <div
        ref={stageViewportRef}
        className="relative flex-1 min-h-0 flex items-center justify-center p-5 sm:p-7 overflow-hidden bg-black"
      >
        {/* Floating Instagram-Style Music Pill with Cover Thumbnail */}
        {storyMusic?.value.videoId && loadedImg && !loadError && (
          <button
            type="button"
            onClick={() => setActiveTool('music')}
            className="absolute top-3 left-1/2 -translate-x-1/2 z-30 max-w-[84%] inline-flex items-center gap-2 pl-1.5 pr-3 py-1 rounded-full bg-black/72 hover:bg-black/88 border border-white/20 text-white text-[11.5px] font-semibold backdrop-blur-md shadow-xl cursor-pointer transition"
          >
            <img
              src={getYouTubeThumbnailUrl(storyMusic.value.videoId)}
              alt=""
              referrerPolicy="no-referrer"
              className="w-5.5 h-5.5 rounded-full object-cover shrink-0 border border-white/30"
            />
            <Music2 className="w-3.5 h-3.5 text-[#FDE68A] shrink-0" aria-hidden="true" />
            <span className="truncate">{storyMusic.value.title || 'Musique'}</span>
            {allowMusicTrim ? (
              <span className="text-[10.5px] text-[#FDE68A] shrink-0 tabular-nums">
                {storyMusic.value.startSec > 0
                  ? `${formatSecondsMmSs(storyMusic.value.startSec)}–${formatSecondsMmSs(
                      storyMusic.value.startSec + (storyMusic.value.durationSec || 20)
                    )}`
                  : `${storyMusic.value.durationSec || 20}s`}
              </span>
            ) : (
              <span className="text-[10.5px] text-[#FDE68A] shrink-0">Complète</span>
            )}
          </button>
        )}

        {/* WhatsApp-style Vertical Color Bar on the right for Draw & Text */}
        {showSideColorPalette && loadedImg && !loadError && (
          <div className="absolute right-3 top-1/2 -translate-y-1/2 z-30 flex flex-col items-center gap-2 py-2.5 px-1.5 rounded-full bg-black/55 backdrop-blur-xs border border-white/15">
            {INK_COLORS.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-label={`Couleur ${c.label}`}
                onClick={() => {
                  setInkColor(c.value);
                  if (activeTool === 'text' && selectedTextId) {
                    setTextOverlays((prev) =>
                      prev.map((item) =>
                        item.id === selectedTextId ? { ...item, color: c.value } : item
                      )
                    );
                  }
                }}
                style={{ backgroundColor: c.value }}
                className={`w-6 h-6 rounded-full border-2 transition cursor-pointer ${
                  inkColor === c.value
                    ? 'border-[#25D366] scale-125 ring-2 ring-white/40'
                    : 'border-white/50 hover:scale-110'
                }`}
              />
            ))}
          </div>
        )}

        {loadError ? (
          <div className="py-8 px-5 text-center space-y-3 max-w-sm rounded-2xl bg-[#111] border border-white/15">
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
            <Loader2 className="w-7 h-7 animate-spin text-[#25D366]" aria-hidden="true" />
            <span>Préparation de la photo…</span>
          </div>
        ) : (
          <div
            ref={stageRef}
            onPointerDown={handleStagePointerDown}
            onPointerMove={handleStagePointerMove}
            onPointerUp={handleStagePointerUp}
            onPointerCancel={handleStagePointerUp}
            className={`relative touch-none overflow-visible ${
              activeTool === 'draw' ? 'cursor-crosshair' : ''
            }`}
            style={
              fittedStageSize
                ? { width: `${fittedStageSize.w}px`, height: `${fittedStageSize.h}px` }
                : {
                    aspectRatio: `${orientedDimensions.w} / ${orientedDimensions.h}`,
                    maxWidth: '100%',
                    maxHeight: '100%',
                  }
            }
          >
            {/* Clipped photo canvas + outside dark crop scrim */}
            <div className="relative w-full h-full overflow-hidden rounded-sm">
              <canvas
                ref={previewCanvasRef}
                className="block w-full h-full pointer-events-none"
              />
              <div
                aria-hidden="true"
                style={{
                  left: `${cropBox.x * 100}%`,
                  top: `${cropBox.y * 100}%`,
                  width: `${cropBox.w * 100}%`,
                  height: `${cropBox.h * 100}%`,
                  boxShadow:
                    mode === 'profile'
                      ? '0 0 0 9999px rgba(0, 0, 0, 0.66)'
                      : '0 0 0 9999px rgba(0, 0, 0, 0.62)',
                }}
                className={`pointer-events-none absolute ${
                  mode === 'profile' ? 'rounded-full' : ''
                }`}
              />
            </div>

            {/* Crop Frame & Interactive Handles (outside overflow-hidden so edge/corner handles stay unclipped) */}
            {mode === 'profile' ? (
              <div
                onPointerDown={(e) => handleStartCropDrag(e, 'move')}
                style={{
                  left: `${cropBox.x * 100}%`,
                  top: `${cropBox.y * 100}%`,
                  width: `${cropBox.w * 100}%`,
                  height: `${cropBox.h * 100}%`,
                }}
                className={`absolute rounded-full border-2 ${
                  activeTool === 'crop'
                    ? 'border-white cursor-move touch-none'
                    : 'border-white/55 pointer-events-none'
                }`}
              >
                {activeTool === 'crop' &&
                  (
                    [
                      { id: 'nw', pos: '-top-5 -left-5', corner: 'top-4 left-4 border-t-4 border-l-4', cursor: 'cursor-nwse-resize' },
                      { id: 'ne', pos: '-top-5 -right-5', corner: 'top-4 right-4 border-t-4 border-r-4', cursor: 'cursor-nesw-resize' },
                      { id: 'sw', pos: '-bottom-5 -left-5', corner: 'bottom-4 left-4 border-b-4 border-l-4', cursor: 'cursor-nesw-resize' },
                      { id: 'se', pos: '-bottom-5 -right-5', corner: 'bottom-4 right-4 border-b-4 border-r-4', cursor: 'cursor-nwse-resize' },
                    ] as const
                  ).map((h) => (
                    <button
                      key={h.id}
                      type="button"
                      aria-label={`Redimensionner coin ${h.id}`}
                      onPointerDown={(e) => handleStartCropDrag(e, h.id)}
                      className={`absolute ${h.pos} w-11 h-11 flex items-center justify-center touch-none ${h.cursor} z-10`}
                    >
                      <span
                        className={`pointer-events-none absolute w-4 h-4 rounded-sm border-white ${h.corner}`}
                      />
                    </button>
                  ))}
              </div>
            ) : (
              <div
                onPointerDown={(e) => handleStartCropDrag(e, 'move')}
                style={{
                  left: `${cropBox.x * 100}%`,
                  top: `${cropBox.y * 100}%`,
                  width: `${cropBox.w * 100}%`,
                  height: `${cropBox.h * 100}%`,
                }}
                className={`absolute ${
                  activeTool === 'crop'
                    ? 'border-2 border-white cursor-move touch-none'
                    : 'border border-white/50 pointer-events-none'
                }`}
              >
                {activeTool === 'crop' && (
                  <>
                    {/* Rule-of-thirds grid */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3"
                    >
                      <div className="border-r border-b border-white/30" />
                      <div className="border-r border-b border-white/30" />
                      <div className="border-b border-white/30" />
                      <div className="border-r border-b border-white/30" />
                      <div className="border-r border-b border-white/30" />
                      <div className="border-b border-white/30" />
                      <div className="border-r border-white/30" />
                      <div className="border-r border-white/30" />
                      <div />
                    </div>

                    {/* 4 Corner Handles (44px touch targets) */}
                    {(
                      [
                        { id: 'nw', pos: '-top-5 -left-5', corner: 'top-4 left-4 border-t-4 border-l-4', cursor: 'cursor-nwse-resize' },
                        { id: 'ne', pos: '-top-5 -right-5', corner: 'top-4 right-4 border-t-4 border-r-4', cursor: 'cursor-nesw-resize' },
                        { id: 'sw', pos: '-bottom-5 -left-5', corner: 'bottom-4 left-4 border-b-4 border-l-4', cursor: 'cursor-nesw-resize' },
                        { id: 'se', pos: '-bottom-5 -right-5', corner: 'bottom-4 right-4 border-b-4 border-r-4', cursor: 'cursor-nwse-resize' },
                      ] as const
                    ).map((h) => (
                      <button
                        key={h.id}
                        type="button"
                        aria-label={`Redimensionner coin ${h.id}`}
                        onPointerDown={(e) => handleStartCropDrag(e, h.id)}
                        className={`absolute ${h.pos} w-11 h-11 flex items-center justify-center touch-none ${h.cursor} z-10`}
                      >
                        <span
                          className={`pointer-events-none absolute w-4 h-4 border-[#25D366] ${h.corner}`}
                        />
                      </button>
                    ))}

                    {/* 4 Side Edge Handles (WhatsApp-style edge crop dragging) */}
                    <button
                      type="button"
                      aria-label="Ajuster bord haut"
                      onPointerDown={(e) => handleStartCropDrag(e, 'n')}
                      className="absolute -top-4 left-1/2 -translate-x-1/2 w-12 h-8 flex items-center justify-center touch-none cursor-ns-resize z-10"
                    >
                      <span className="pointer-events-none w-7 h-1 rounded-full bg-white shadow" />
                    </button>
                    <button
                      type="button"
                      aria-label="Ajuster bord bas"
                      onPointerDown={(e) => handleStartCropDrag(e, 's')}
                      className="absolute -bottom-4 left-1/2 -translate-x-1/2 w-12 h-8 flex items-center justify-center touch-none cursor-ns-resize z-10"
                    >
                      <span className="pointer-events-none w-7 h-1 rounded-full bg-white shadow" />
                    </button>
                    <button
                      type="button"
                      aria-label="Ajuster bord gauche"
                      onPointerDown={(e) => handleStartCropDrag(e, 'w')}
                      className="absolute top-1/2 -translate-y-1/2 -left-4 w-8 h-12 flex items-center justify-center touch-none cursor-ew-resize z-10"
                    >
                      <span className="pointer-events-none h-7 w-1 rounded-full bg-white shadow" />
                    </button>
                    <button
                      type="button"
                      aria-label="Ajuster bord droit"
                      onPointerDown={(e) => handleStartCropDrag(e, 'e')}
                      className="absolute top-1/2 -translate-y-1/2 -right-4 w-8 h-12 flex items-center justify-center touch-none cursor-ew-resize z-10"
                    >
                      <span className="pointer-events-none h-7 w-1 rounded-full bg-white shadow" />
                    </button>
                  </>
                )}
              </div>
            )}

            {/* Draggable Text Overlay Targets */}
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
                        ? 'ring-2 ring-[#25D366] bg-black/25'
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

      {/* Bottom WhatsApp-Style Controls Bar + Iconic Green Confirm Button */}
      <div className="px-3 sm:px-5 pt-2.5 pb-[max(0.9rem,env(safe-area-inset-bottom))] bg-gradient-to-t from-black via-black/95 to-black/75 border-t border-white/10 shrink-0 z-30">
        <div className="max-w-3xl mx-auto flex items-end gap-3">
          {/* Tool-specific controls */}
          <div className="flex-1 min-w-0 space-y-2.5">
            {activeTool === 'crop' && (
              <div className="space-y-2">
                {/* Zoom Slider */}
                <label className="flex items-center gap-2.5 text-[11px] text-white/80 max-w-xs">
                  <ZoomIn className="w-3.5 h-3.5 text-[#25D366] shrink-0" aria-hidden="true" />
                  <input
                    type="range"
                    min={100}
                    max={250}
                    value={currentZoomPct}
                    onChange={(e) => handleZoomChange(Number(e.target.value))}
                    aria-label="Zoom cadrage"
                    className="flex-1 accent-[#25D366] cursor-pointer"
                  />
                  <span className="font-mono tabular-nums text-[#25D366] w-9 text-right">
                    {currentZoomPct}%
                  </span>
                </label>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleRotate}
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-full bg-white/12 hover:bg-white/22 text-xs font-medium text-white cursor-pointer"
                  >
                    <RotateCw className="w-3.5 h-3.5 text-[#25D366]" aria-hidden="true" />
                    <span>Pivoter</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleFlipX}
                    className={`inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer transition ${
                      flipX
                        ? 'bg-[#25D366] text-[#052311]'
                        : 'bg-white/12 hover:bg-white/22 text-white'
                    }`}
                  >
                    <FlipHorizontal2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Miroir</span>
                  </button>

                  {mode !== 'profile' && (
                    <div className="flex items-center gap-1 p-1 rounded-full bg-white/10">
                      {aspectOptions.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => handleSelectAspect(opt.id)}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition cursor-pointer ${
                            aspectId === opt.id
                              ? 'bg-white text-black'
                              : 'text-white/80 hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeTool === 'draw' && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-white/75">
                  Dessinez directement avec votre doigt sur la photo.
                </p>
                <div className="flex items-center gap-1 p-1 rounded-full bg-white/12">
                  {BRUSH_SIZES.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setBrushSizeFrac(b.sizeFrac)}
                      className={`px-3 py-1.5 rounded-full text-[11px] font-semibold transition cursor-pointer ${
                        brushSizeFrac === b.sizeFrac
                          ? 'bg-[#25D366] text-[#052311]'
                          : 'text-white/80 hover:text-white'
                      }`}
                    >
                      {b.label}
                    </button>
                  ))}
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
                    placeholder="Écrire un texte sur la photo…"
                    maxLength={48}
                    className="flex-1 min-w-0 min-h-[42px] rounded-full bg-[#1F2C34] text-white placeholder-white/55 px-4 py-2 text-xs sm:text-sm font-medium border border-white/15 focus:outline-none focus:ring-2 focus:ring-[#25D366]"
                  />
                  <button
                    type="submit"
                    disabled={!textDraft.trim()}
                    aria-label="Ajouter le texte"
                    className="min-h-[42px] px-3.5 py-2 rounded-full bg-[#25D366] text-[#052311] disabled:opacity-40 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    <span>Ajouter</span>
                  </button>
                </form>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setTextBackdrop((prev) => !prev)}
                    className={`px-3 py-1 rounded-full text-[11px] font-semibold cursor-pointer ${
                      textBackdrop
                        ? 'bg-white text-black'
                        : 'bg-white/12 text-white/85'
                    }`}
                  >
                    Fond texte : {textBackdrop ? 'Activé' : 'Désactivé'}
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
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#B91C1C] text-white text-[11px] font-semibold cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" aria-hidden="true" />
                      <span>Supprimer le texte</span>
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
                        className={`px-3.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition cursor-pointer ${
                          isActive
                            ? 'bg-[#25D366] text-[#052311] font-semibold'
                            : 'bg-white/12 text-white/90 hover:bg-white/22'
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
                      Lumière <strong className="font-mono text-[#25D366]">{brightness}%</strong>
                    </span>
                    <input
                      type="range"
                      min={70}
                      max={145}
                      value={brightness}
                      onChange={(e) => setBrightness(Number(e.target.value))}
                      className="w-full accent-[#25D366] cursor-pointer"
                    />
                  </label>
                  <label className="space-y-0.5 block">
                    <span className="text-white/75 block truncate">
                      Contraste <strong className="font-mono text-[#25D366]">{contrast}%</strong>
                    </span>
                    <input
                      type="range"
                      min={75}
                      max={145}
                      value={contrast}
                      onChange={(e) => setContrast(Number(e.target.value))}
                      className="w-full accent-[#25D366] cursor-pointer"
                    />
                  </label>
                  <label className="space-y-0.5 block">
                    <span className="text-white/75 block truncate">
                      Couleurs <strong className="font-mono text-[#25D366]">{saturate}%</strong>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={150}
                      value={saturate}
                      onChange={(e) => setSaturate(Number(e.target.value))}
                      className="w-full accent-[#25D366] cursor-pointer"
                    />
                  </label>
                </div>
              </div>
            )}

            {activeTool === 'music' && storyMusic && (
              <div className="space-y-2 max-w-lg">
                <div className="flex items-center justify-between gap-2 text-[11px] text-white/80">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                    <Music2 className="w-3.5 h-3.5 text-[#25D366]" aria-hidden="true" />
                    <span>
                      {allowMusicTrim
                        ? 'Lier une musique YouTube à cette story'
                        : 'Lier une chanson YouTube à cette annonce'}
                    </span>
                  </span>
                  <span className="text-[10.5px] text-white/60">
                    {allowMusicTrim ? '15 s – 30 s' : 'Chanson entière'}
                  </span>
                </div>
                <StoryYouTubePicker
                  theme="dark"
                  compact
                  allowTrim={allowMusicTrim}
                  showDurationSelector={allowMusicTrim}
                  value={storyMusic.value}
                  onChange={storyMusic.onChange}
                />
              </div>
            )}
          </div>

          {/* Iconic WhatsApp-Style Round Green Confirm Button */}
          <button
            type="button"
            disabled={!loadedImg || saving || Boolean(loadError)}
            onClick={(e) => {
              e.stopPropagation();
              handleApply();
            }}
            aria-label="Valider la photo"
            title="Valider la photo"
            className="w-14 h-14 rounded-full bg-[#25D366] hover:bg-[#1EBE5D] active:scale-95 disabled:opacity-45 text-[#052311] flex items-center justify-center shadow-[0_8px_28px_rgba(37,211,102,0.45)] transition cursor-pointer shrink-0"
          >
            {saving ? (
              <Loader2 className="w-6 h-6 animate-spin" aria-hidden="true" />
            ) : (
              <Check className="w-7 h-7" strokeWidth={2.75} aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
