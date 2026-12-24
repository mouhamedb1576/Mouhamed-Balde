import type { ReactNode } from 'react';
import type { Story } from '../types';

interface StorySegmentedRingProps {
  stories: Story[];
  viewedByMeSet: Set<string>;
  children: ReactNode;
  sizePx?: number;
  emptyRingClassName?: string;
  isOwn?: boolean;
}

function polarToCartesian(cx: number, cy: number, radius: number, angleDeg: number) {
  const angleRad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + radius * Math.cos(angleRad),
    y: cy + radius * Math.sin(angleRad),
  };
}

function describeArc(
  cx: number,
  cy: number,
  radius: number,
  startAngle: number,
  endAngle: number
): string {
  const start = polarToCartesian(cx, cy, radius, endAngle);
  const end = polarToCartesian(cx, cy, radius, startAngle);
  const largeArcFlag = endAngle - startAngle <= 180 ? '0' : '1';
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${radius} ${radius} 0 ${largeArcFlag} 0 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

export function StorySegmentedRing({
  stories,
  viewedByMeSet,
  children,
  sizePx = 58,
  emptyRingClassName = 'border-2 border-lk-border',
  isOwn = false,
}: StorySegmentedRingProps) {
  const totalCount = stories.length;
  const center = sizePx / 2;
  const radius = center - 2.2;

  if (totalCount === 0) {
    return (
      <div
        className={`relative rounded-full flex items-center justify-center ${emptyRingClassName}`}
        style={{ width: sizePx, height: sizePx }}
      >
        <div className="w-[calc(100%-6px)] h-[calc(100%-6px)] rounded-full overflow-hidden bg-lk-surface">
          {children}
        </div>
      </div>
    );
  }

  const maxSegments = 20;
  const segmentStates: boolean[] =
    totalCount <= maxSegments
      ? stories.map((st) => isOwn || !viewedByMeSet.has(st.id))
      : Array.from({ length: maxSegments }, (_, idx) => {
          const startIdx = Math.floor((idx * totalCount) / maxSegments);
          const endIdx = Math.max(startIdx + 1, Math.floor(((idx + 1) * totalCount) / maxSegments));
          return isOwn || stories.slice(startIdx, endIdx).some((st) => !viewedByMeSet.has(st.id));
        });

  const segmentCount = segmentStates.length;
  const hasAnyUnseen = segmentStates.some(Boolean);
  const gapDeg = segmentCount === 1 ? 0 : Math.min(12, Math.max(5, 84 / segmentCount));
  const stepDeg = 360 / segmentCount;

  return (
    <div
      className="relative flex items-center justify-center shrink-0"
      style={{ width: sizePx, height: sizePx }}
    >
      <svg
        width={sizePx}
        height={sizePx}
        viewBox={`0 0 ${sizePx} ${sizePx}`}
        className="absolute inset-0 pointer-events-none"
        aria-hidden="true"
      >
        {segmentCount === 1 ? (
          <circle
            cx={center}
            cy={center}
            r={radius}
            fill="none"
            stroke={hasAnyUnseen ? 'var(--lk-accent-line)' : 'var(--lk-border-strong)'}
            strokeWidth={2.6}
          />
        ) : (
          segmentStates.map((isUnseen, idx) => {
            const startAngle = idx * stepDeg + gapDeg / 2;
            const endAngle = (idx + 1) * stepDeg - gapDeg / 2;
            if (endAngle <= startAngle) return null;
            return (
              <path
                key={idx}
                d={describeArc(center, center, radius, startAngle, endAngle)}
                fill="none"
                stroke={isUnseen ? 'var(--lk-accent-line)' : 'var(--lk-border-strong)'}
                strokeWidth={2.6}
                strokeLinecap="round"
              />
            );
          })
        )}
      </svg>

      <div className="w-[calc(100%-8px)] h-[calc(100%-8px)] rounded-full overflow-hidden bg-lk-surface p-[1px]">
        <div className="w-full h-full rounded-full overflow-hidden">{children}</div>
      </div>

      {totalCount > 1 && (
        <span
          className="pointer-events-none absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-lk-primary text-white text-[10px] font-bold border-2 border-lk-surface flex items-center justify-center shadow-sm tabular-nums"
          aria-hidden="true"
        >
          {totalCount}
        </span>
      )}
    </div>
  );
}
