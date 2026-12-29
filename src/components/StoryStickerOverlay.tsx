import { useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { AudioLines, Disc3, GripHorizontal, Music2 } from 'lucide-react';
import type { StoryMusicStyle, StoryTextEffect, StoryTextFont } from '../types';
import { formatSecondsMmSs, getYouTubeThumbnailUrl } from '../utils/youtube';

export const STORY_MUSIC_STYLE_OPTIONS: { id: StoryMusicStyle; label: string }[] = [
  { id: 'card', label: 'Carte' },
  { id: 'vinyl', label: 'Platine' },
  { id: 'lyrics', label: 'Défilé' },
  { id: 'minimal', label: 'Minimal' },
];

export const STORY_TEXT_FONT_OPTIONS: { id: StoryTextFont; label: string; className: string }[] = [
  { id: 'modern', label: 'Moderne', className: 'story-font-modern font-bold' },
  { id: 'classic', label: 'Classique', className: 'story-font-classic font-bold' },
  { id: 'script', label: 'Script', className: 'story-font-script font-normal' },
  { id: 'mono', label: 'Machine', className: 'story-font-mono font-semibold' },
  { id: 'poster', label: 'Poster', className: 'story-font-poster font-bold' },
];

export const STORY_TEXT_EFFECT_OPTIONS: { id: StoryTextEffect; label: string }[] = [
  { id: 'none', label: 'Net' },
  { id: 'glow', label: 'Néon' },
  { id: 'box', label: 'Fond' },
  { id: 'translucent', label: 'Verre' },
  { id: 'outline', label: 'Contour' },
];

export const STORY_TEXT_COLORS: { hex: string; label: string }[] = [
  { hex: '#FFFFFF', label: 'Blanc' },
  { hex: '#FDE047', label: 'Jaune' },
  { hex: '#34D399', label: 'Émeraude' },
  { hex: '#38BDF8', label: 'Bleu' },
  { hex: '#F472B6', label: 'Rose' },
  { hex: '#FB923C', label: 'Orange' },
  { hex: '#EF4444', label: 'Rouge' },
  { hex: '#111827', label: 'Noir' },
];

export function cycleStoryMusicStyle(current: StoryMusicStyle): StoryMusicStyle {
  const order: StoryMusicStyle[] = ['card', 'vinyl', 'lyrics', 'minimal'];
  const idx = order.indexOf(current);
  return order[(idx + 1) % order.length];
}

function clampCoord(val: number, min: number, max: number): number {
  return Math.round(Math.max(min, Math.min(max, val)) * 1000) / 1000;
}

function getContrastingTextForBox(hex: string): string {
  const normalized = hex.toUpperCase();
  if (normalized === '#111827') return '#FFFFFF';
  if (normalized === '#EF4444') return '#FFFFFF';
  return '#09110E';
}

export function getStoryTextTypographyStyle(
  font: StoryTextFont,
  effect: StoryTextEffect,
  color: string,
  scale = 1
): { className: string; style: CSSProperties } {
  const fontEntry =
    STORY_TEXT_FONT_OPTIONS.find((item) => item.id === font) ?? STORY_TEXT_FONT_OPTIONS[0];
  const safeHex = /^#[0-9A-Fa-f]{6}$/.test(color) ? color : '#FFFFFF';
  const clampedScale = Math.max(0.65, Math.min(1.85, scale || 1));

  const baseStyle: CSSProperties = {
    fontSize: `${Math.round(22 * clampedScale)}px`,
    lineHeight: 1.24,
  };

  if (effect === 'glow') {
    return {
      className: `${fontEntry.className} px-3 py-1.5 rounded-2xl`,
      style: {
        ...baseStyle,
        color: safeHex === '#111827' ? '#FFFFFF' : '#FFFFFF',
        textShadow: `0 0 6px ${safeHex}, 0 0 16px ${safeHex}, 0 0 32px ${safeHex}, 0 2px 6px rgba(0,0,0,0.65)`,
      },
    };
  }

  if (effect === 'box') {
    return {
      className: `${fontEntry.className} px-3.5 py-2 rounded-2xl shadow-lg`,
      style: {
        ...baseStyle,
        backgroundColor: safeHex,
        color: getContrastingTextForBox(safeHex),
      },
    };
  }

  if (effect === 'translucent') {
    const isDarkText = safeHex.toUpperCase() === '#111827';
    return {
      className: `${fontEntry.className} px-3.5 py-2 rounded-2xl border shadow-lg`,
      style: {
        ...baseStyle,
        backgroundColor: isDarkText ? 'rgba(255, 255, 255, 0.86)' : 'rgba(10, 14, 18, 0.68)',
        borderColor: isDarkText ? 'rgba(17, 24, 39, 0.18)' : 'rgba(255, 255, 255, 0.28)',
        color: safeHex,
        textShadow: isDarkText ? 'none' : '0 1px 4px rgba(0,0,0,0.45)',
      },
    };
  }

  if (effect === 'outline') {
    return {
      className: `${fontEntry.className} px-3 py-1.5 rounded-2xl`,
      style: {
        ...baseStyle,
        color: safeHex,
        WebkitTextStroke: safeHex === '#111827' ? '1px #FFFFFF' : '1px rgba(0,0,0,0.72)',
        textShadow: '0 2px 10px rgba(0,0,0,0.85), 0 0 2px rgba(0,0,0,0.9)',
      },
    };
  }

  return {
    className: `${fontEntry.className} px-3 py-1 rounded-xl`,
    style: {
      ...baseStyle,
      color: safeHex,
      textShadow: '0 2px 12px rgba(0,0,0,0.85), 0 1px 3px rgba(0,0,0,0.75)',
    },
  };
}

interface DraggableContainerProps {
  stageSize: { w: number; h: number };
  posX: number;
  posY: number;
  editable: boolean;
  selected?: boolean;
  onMove?: (nextX: number, nextY: number) => void;
  onSnapChange?: (snap: { x: boolean; y: boolean }) => void;
  onTap?: () => void;
  ariaLabel: string;
  children: React.ReactNode;
}

const CENTER_SNAP_THRESHOLD = 0.025;

function DraggableStickerSlot({
  stageSize,
  posX,
  posY,
  editable,
  selected = false,
  onMove,
  onSnapChange,
  onTap,
  ariaLabel,
  children,
}: DraggableContainerProps) {
  const slotRef = useRef<HTMLDivElement | null>(null);
  const [slotSize, setSlotSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const dragStateRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startPosX: number;
    startPosY: number;
    moved: boolean;
  } | null>(null);
  const [dragging, setDragging] = useState(false);

  const maxWidthPx =
    stageSize.w > 0
      ? Math.max(180, Math.min(340, Math.round(stageSize.w * 0.84)))
      : 0;

  useLayoutEffect(() => {
    const el = slotRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      if (w > 0 && h > 0) {
        setSlotSize((prev) =>
          Math.abs(prev.w - w) < 1 && Math.abs(prev.h - h) < 1 ? prev : { w, h }
        );
      }
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [maxWidthPx, children]);

  const computeBounds = () => {
    const w = Math.max(120, stageSize.w || 360);
    const h = Math.max(200, stageSize.h || 640);
    const halfW = slotSize.w > 0 ? slotSize.w / 2 : 0;
    const halfH = slotSize.h > 0 ? slotSize.h / 2 : 0;
    const safeX = 12;
    const safeTop = 52;
    const safeBottom = 68;
    const minX = halfW > 0 ? Math.min(0.5, (halfW + safeX) / w) : 0.14;
    const maxX = halfW > 0 ? Math.max(0.5, 1 - (halfW + safeX) / w) : 0.86;
    const minY = halfH > 0 ? Math.min(0.5, (halfH + safeTop) / h) : 0.16;
    const maxY = halfH > 0 ? Math.max(0.5, 1 - (halfH + safeBottom) / h) : 0.84;
    return { w, h, minX, maxX, minY, maxY };
  };

  const bounds = computeBounds();
  const clampedX = Math.max(bounds.minX, Math.min(bounds.maxX, posX));
  const clampedY = Math.max(bounds.minY, Math.min(bounds.maxY, posY));

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (!editable) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startPosX: clampedX,
      startPosY: clampedY,
      moved: false,
    };
    setDragging(true);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId || !editable || !onMove) return;
    e.stopPropagation();
    const dx = e.clientX - drag.startClientX;
    const dy = e.clientY - drag.startClientY;
    if (!drag.moved && Math.hypot(dx, dy) > 6) {
      drag.moved = true;
    }
    if (!drag.moved) return;
    const { w, h, minX, maxX, minY, maxY } = computeBounds();
    let nextX = clampCoord(drag.startPosX + dx / w, minX, maxX);
    let nextY = clampCoord(drag.startPosY + dy / h, minY, maxY);
    const snapX = Math.abs(nextX - 0.5) <= CENTER_SNAP_THRESHOLD;
    const snapY = Math.abs(nextY - 0.5) <= CENTER_SNAP_THRESHOLD;
    if (snapX) nextX = 0.5;
    if (snapY) nextY = 0.5;
    onSnapChange?.({ x: snapX, y: snapY });
    onMove(nextX, nextY);
  };

  const handlePointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    e.stopPropagation();
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
    const wasTap = !drag.moved;
    dragStateRef.current = null;
    setDragging(false);
    onSnapChange?.({ x: false, y: false });
    if (wasTap && onTap) {
      onTap();
    }
  };

  const hasMeasuredStage = stageSize.w > 0 && stageSize.h > 0;
  const translateXPx = Math.round(clampedX * stageSize.w);
  const translateYPx = Math.round(clampedY * stageSize.h);
  const slotStyle: CSSProperties = hasMeasuredStage
    ? {
        left: 0,
        top: 0,
        width: 'max-content',
        maxWidth: maxWidthPx > 0 ? `${maxWidthPx}px` : '84%',
        transform: `translate3d(${translateXPx}px, ${translateYPx}px, 0) translate(-50%, -50%) scale(${dragging ? 1.03 : 1})`,
      }
    : {
        left: `${Math.round(clampedX * 1000) / 10}%`,
        top: `${Math.round(clampedY * 1000) / 10}%`,
        width: 'max-content',
        maxWidth: '84%',
        transform: `translate(-50%, -50%) scale(${dragging ? 1.03 : 1})`,
      };

  return (
    <div
      ref={slotRef}
      role={editable ? 'button' : undefined}
      tabIndex={editable ? 0 : undefined}
      aria-label={ariaLabel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onClick={(e) => {
        e.stopPropagation();
        if (!editable && onTap) {
          onTap();
        }
      }}
      onKeyDown={(e) => {
        if (editable && (e.key === 'Enter' || e.key === ' ') && onTap) {
          e.preventDefault();
          e.stopPropagation();
          onTap();
        }
      }}
      style={slotStyle}
      className={`absolute z-20 select-none touch-none will-change-transform ${
        dragging ? '' : 'transition-transform duration-100'
      } ${
        editable
          ? `cursor-grab active:cursor-grabbing ${
              selected ? 'ring-2 ring-white/80 ring-offset-2 ring-offset-black/40 rounded-2xl' : ''
            }`
          : onTap
            ? 'cursor-pointer'
            : 'pointer-events-none'
      }`}
    >
      {children}
      {editable && selected && !dragging && (
        <span className="pointer-events-none -bottom-5 left-1/2 -translate-x-1/2 absolute inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/75 text-white/90 text-[9.5px] font-semibold whitespace-nowrap border border-white/15">
          <GripHorizontal className="w-2.5 h-2.5" aria-hidden="true" />
          <span>Glisser · Appuyer = style</span>
        </span>
      )}
    </div>
  );
}

interface MusicStickerProps {
  youtubeVideoId?: string;
  title: string;
  subtitle?: string;
  durationSec?: number;
  startSec?: number;
  musicStyle: StoryMusicStyle;
  isPlaying: boolean;
  isMuted: boolean;
  ytAutoplayBlocked?: boolean;
  statusHint?: string;
}

export function StoryMusicStickerCard({
  youtubeVideoId,
  title,
  durationSec = 20,
  startSec = 0,
  musicStyle,
  isPlaying,
  isMuted,
  ytAutoplayBlocked = false,
  statusHint,
}: MusicStickerProps) {
  const thumbUrl = youtubeVideoId ? getYouTubeThumbnailUrl(youtubeVideoId) : '';
  const activeSound = isPlaying && !isMuted && !ytAutoplayBlocked;
  const cleanTitle = title.trim() || 'Ambiance musicale';

  if (musicStyle === 'vinyl') {
    return (
      <div
        className={`inline-flex items-center gap-2.5 pl-1.5 pr-3.5 py-1.5 rounded-full backdrop-blur-[2px] border shadow-[0_6px_22px_rgba(0,0,0,0.22)] ${
          ytAutoplayBlocked && !isMuted
            ? 'bg-amber-400/22 border-amber-200/75 text-white'
            : 'bg-white/12 border-white/35 text-white'
        }`}
      >
        <div
          className="relative w-11 h-11 rounded-full shrink-0 flex items-center justify-center shadow-lg border border-white/30 animate-story-vinyl"
          style={{
            background:
              'radial-gradient(circle, #18181b 26%, #27272a 32%, #09090b 48%, #27272a 66%, #09090b 84%, #18181b 100%)',
            animationPlayState: activeSound ? 'running' : 'paused',
          }}
        >
          {thumbUrl ? (
            <img
              src={thumbUrl}
              alt=""
              referrerPolicy="no-referrer"
              className="w-5 h-5 rounded-full object-cover border border-white/60"
            />
          ) : (
            <Disc3 className="w-5 h-5 text-[#FDE68A]" aria-hidden="true" />
          )}
          <span className="absolute w-1.5 h-1.5 rounded-full bg-black border border-white/80" />
        </div>

        <div className="min-w-0 max-w-[175px] text-left drop-shadow-[0_1px_4px_rgba(0,0,0,0.88)]">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-bold truncate">{cleanTitle}</span>
            <div className="flex items-end gap-[2px] h-3 shrink-0" aria-hidden="true">
              {[0, 0.18, 0.34].map((delay, idx) => (
                <span
                  key={idx}
                  className={`w-[2.5px] rounded-full bg-[#FDE68A] ${
                    activeSound ? 'animate-story-eq h-full' : 'h-1.5 opacity-60'
                  }`}
                  style={activeSound ? { animationDelay: `${delay}s` } : undefined}
                />
              ))}
            </div>
          </div>
          <p className="text-[10px] text-white/90 truncate tabular-nums">
            {statusHint ||
              (startSec > 0
                ? `${formatSecondsMmSs(startSec)}–${formatSecondsMmSs(startSec + durationSec)}`
                : 'Disque platine')}
          </p>
        </div>
      </div>
    );
  }

  if (musicStyle === 'lyrics') {
    const line1 = cleanTitle;
    const line2 =
      startSec > 0
        ? `Extrait ${formatSecondsMmSs(startSec)} – ${formatSecondsMmSs(startSec + durationSec)}`
        : 'Musique de story · Kolda';
    const line3 = `♪ ${cleanTitle} ♪`;
    return (
      <div
        className={`w-[235px] sm:w-[255px] px-3.5 py-2.5 rounded-2xl backdrop-blur-[2px] border shadow-[0_6px_22px_rgba(0,0,0,0.22)] text-left ${
          ytAutoplayBlocked && !isMuted
            ? 'bg-amber-400/22 border-amber-200/75 text-white'
            : 'bg-white/12 border-white/35 text-white'
        }`}
      >
        <div className="flex items-center justify-between gap-2 mb-1.5 drop-shadow-[0_1px_3px_rgba(0,0,0,0.85)]">
          <div className="flex items-center gap-1.5 min-w-0">
            {thumbUrl ? (
              <img
                src={thumbUrl}
                alt=""
                referrerPolicy="no-referrer"
                className="w-5 h-5 rounded-md object-cover shrink-0 border border-white/35"
              />
            ) : (
              <AudioLines className="w-4 h-4 text-[#FDE68A] shrink-0" aria-hidden="true" />
            )}
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#FDE68A] truncate">
              En écoute
            </span>
          </div>
          {statusHint && (
            <span className="text-[9.5px] text-white/90 shrink-0">{statusHint}</span>
          )}
        </div>

        {/* Scrolling Instagram-style Kinetic Track Ticker */}
        <div className="relative h-12 overflow-hidden [mask-image:linear-gradient(to_bottom,transparent,black_20%,black_80%,transparent)] drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]">
          <div
            className="animate-story-lyrics-y space-y-1.5"
            style={{ animationPlayState: activeSound ? 'running' : 'paused' }}
          >
            {[line1, line2, line3, line1, line2, line3].map((text, idx) => (
              <p
                key={idx}
                className={`text-xs leading-snug truncate ${
                  idx % 3 === 0
                    ? 'font-extrabold text-white'
                    : idx % 3 === 1
                      ? 'font-medium text-white/90'
                      : 'font-bold text-[#FDE68A]'
                }`}
              >
                {text}
              </p>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (musicStyle === 'minimal') {
    return (
      <div
        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full backdrop-blur-[2px] border shadow-[0_4px_16px_rgba(0,0,0,0.2)] ${
          ytAutoplayBlocked && !isMuted
            ? 'bg-amber-400/22 border-amber-200/75 text-white'
            : 'bg-white/12 border-white/35 text-white'
        }`}
      >
        <Music2
          className={`w-3.5 h-3.5 text-[#FDE68A] shrink-0 drop-shadow-[0_1px_3px_rgba(0,0,0,0.85)] ${
            activeSound ? 'animate-pulse' : ''
          }`}
          aria-hidden="true"
        />
        <span className="text-xs font-bold truncate max-w-[190px] drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]">
          {cleanTitle}
        </span>
      </div>
    );
  }

  // Default Instagram 'card' style (clear translucent background showing photo behind)
  return (
    <div
      className={`inline-flex items-center gap-2.5 p-2 pr-3.5 rounded-2xl backdrop-blur-[2px] border shadow-[0_6px_22px_rgba(0,0,0,0.22)] max-w-full ${
        ytAutoplayBlocked && !isMuted
          ? 'bg-amber-400/22 border-amber-200/75 text-white'
          : 'bg-white/12 border-white/35 text-white'
      }`}
    >
      {thumbUrl ? (
        <img
          src={thumbUrl}
          alt=""
          referrerPolicy="no-referrer"
          className="w-10 h-10 rounded-xl object-cover shrink-0 border border-white/35 shadow"
        />
      ) : (
        <span className="w-10 h-10 rounded-xl bg-gradient-to-br from-rose-500 to-amber-500 text-white flex items-center justify-center shrink-0">
          <Music2 className="w-5 h-5" aria-hidden="true" />
        </span>
      )}
      <div className="min-w-0 max-w-[180px] text-left drop-shadow-[0_1px_4px_rgba(0,0,0,0.88)]">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-bold truncate">{cleanTitle}</span>
          <div className="flex items-end gap-[2px] h-3 shrink-0" aria-hidden="true">
            {[0, 0.2, 0.35].map((delay, idx) => (
              <span
                key={idx}
                className={`w-[2.5px] rounded-full bg-[#FDE68A] ${
                  activeSound ? 'animate-story-eq h-full' : 'h-1.5 opacity-60'
                }`}
                style={activeSound ? { animationDelay: `${delay}s` } : undefined}
              />
            ))}
          </div>
        </div>
        <p className="text-[10.5px] text-white/90 truncate tabular-nums">
          {statusHint ||
            (startSec > 0
              ? `${formatSecondsMmSs(startSec)}–${formatSecondsMmSs(startSec + durationSec)}`
              : `${durationSec}s · Audio`)}
        </p>
      </div>
    </div>
  );
}

interface StoryStickerOverlayProps {
  stageRef: RefObject<HTMLDivElement | null>;
  stageKey?: string;
  editable: boolean;
  caption: string;
  textFont: StoryTextFont;
  textEffect: StoryTextEffect;
  textColor: string;
  textScale?: number;
  textPosX: number;
  textPosY: number;
  hasMusic: boolean;
  youtubeVideoId?: string;
  musicTitle: string;
  musicDurationSec?: number;
  musicStartSec?: number;
  musicStyle: StoryMusicStyle;
  musicPosX: number;
  musicPosY: number;
  isPlaying: boolean;
  isMuted: boolean;
  ytAutoplayBlocked?: boolean;
  musicStatusHint?: string;
  selectedSticker?: 'none' | 'text' | 'music';
  onTextPosChange?: (x: number, y: number) => void;
  onTextTap?: () => void;
  onMusicPosChange?: (x: number, y: number) => void;
  onMusicTap?: () => void;
}

export function StoryStickerOverlay({
  stageRef,
  stageKey,
  editable,
  caption,
  textFont,
  textEffect,
  textColor,
  textScale = 1,
  textPosX,
  textPosY,
  hasMusic,
  youtubeVideoId,
  musicTitle,
  musicDurationSec = 20,
  musicStartSec = 0,
  musicStyle,
  musicPosX,
  musicPosY,
  isPlaying,
  isMuted,
  ytAutoplayBlocked = false,
  musicStatusHint,
  selectedSticker = 'none',
  onTextPosChange,
  onTextTap,
  onMusicPosChange,
  onMusicTap,
}: StoryStickerOverlayProps) {
  const cleanCaption = caption.trim();
  const { className: textClass, style: textStyle } = getStoryTextTypographyStyle(
    textFont,
    textEffect,
    textColor,
    textScale
  );
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [centerSnap, setCenterSnap] = useState<{ x: boolean; y: boolean }>({ x: false, y: false });

  useLayoutEffect(() => {
    let rafId = 0;
    let ro: ResizeObserver | null = null;
    const measure = () => {
      const el = stageRef.current;
      if (!el) return false;
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageSize((prev) =>
          Math.abs(prev.w - rect.width) < 1 && Math.abs(prev.h - rect.height) < 1
            ? prev
            : { w: rect.width, h: rect.height }
        );
        return true;
      }
      return false;
    };

    const el = stageRef.current;
    const measured = measure();
    if (!measured) {
      rafId = window.requestAnimationFrame(() => {
        measure();
      });
    }
    if (el && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        measure();
      });
      ro.observe(el);
    }
    const handleResize = () => {
      measure();
    };
    window.addEventListener('resize', handleResize);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      ro?.disconnect();
      window.removeEventListener('resize', handleResize);
    };
  }, [stageRef, stageKey]);

  return (
    <>
      {editable && centerSnap.x && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-1/2 -translate-x-1/2 w-[1.5px] bg-[#38BDF8]/90 shadow-[0_0_6px_rgba(56,189,248,0.8)] z-15"
        />
      )}
      {editable && centerSnap.y && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 h-[1.5px] bg-[#38BDF8]/90 shadow-[0_0_6px_rgba(56,189,248,0.8)] z-15"
        />
      )}

      {cleanCaption && (
        <DraggableStickerSlot
          stageSize={stageSize}
          posX={textPosX}
          posY={textPosY}
          editable={editable}
          selected={selectedSticker === 'text'}
          onMove={onTextPosChange}
          onSnapChange={setCenterSnap}
          onTap={onTextTap}
          ariaLabel="Texte de la story"
        >
          <p
            className={`text-center break-words whitespace-pre-wrap leading-snug ${textClass}`}
            style={textStyle}
          >
            {cleanCaption}
          </p>
        </DraggableStickerSlot>
      )}

      {hasMusic && (
        <DraggableStickerSlot
          stageSize={stageSize}
          posX={musicPosX}
          posY={musicPosY}
          editable={editable}
          selected={selectedSticker === 'music'}
          onMove={onMusicPosChange}
          onSnapChange={setCenterSnap}
          onTap={onMusicTap}
          ariaLabel={editable ? 'Sticker musical (glisser ou toucher pour changer de style)' : 'Musique de la story'}
        >
          <StoryMusicStickerCard
            youtubeVideoId={youtubeVideoId}
            title={musicTitle}
            durationSec={musicDurationSec}
            startSec={musicStartSec}
            musicStyle={musicStyle}
            isPlaying={isPlaying}
            isMuted={isMuted}
            ytAutoplayBlocked={ytAutoplayBlocked}
            statusHint={musicStatusHint}
          />
        </DraggableStickerSlot>
      )}
    </>
  );
}
