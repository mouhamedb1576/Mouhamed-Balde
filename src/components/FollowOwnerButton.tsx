import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { UserCheck, UserMinus, UserPlus } from 'lucide-react';

interface FollowOwnerButtonProps {
  ownerUid: string;
  ownerName?: string;
  isFollowing: boolean;
  onToggle: (ownerUid: string, ownerName?: string) => void;
  size?: 'sm' | 'md';
  fullWidth?: boolean;
  tone?: 'light' | 'dark';
}

/**
 * TikTok-style Follow button:
 * - Not following: solid "Suivre" (instant action, zero blocking dialog).
 * - Following: "Abonné" (switches to "Ne plus suivre" on desktop hover);
 *   tapping opens a tiny inline action popover with "Ne plus suivre" / "Annuler"
 *   so mobile users clearly see the exact unfollow wording and avoid mis-taps.
 */
export function FollowOwnerButton({
  ownerUid,
  ownerName,
  isFollowing,
  onToggle,
  size = 'sm',
  fullWidth = false,
  tone = 'light',
}: FollowOwnerButtonProps) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [hovered, setHovered] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isFollowing) {
      setConfirmOpen(false);
    }
  }, [isFollowing]);

  useEffect(() => {
    if (!confirmOpen) return;
    const handleOutside = (e: globalThis.MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setConfirmOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setConfirmOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [confirmOpen]);

  const handlePrimaryClick = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (!isFollowing) {
      onToggle(ownerUid, ownerName);
    } else {
      setConfirmOpen((prev) => !prev);
    }
  };

  const handleConfirmUnfollow = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    setConfirmOpen(false);
    setHovered(false);
    onToggle(ownerUid, ownerName);
  };

  const handleCancel = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    setConfirmOpen(false);
  };

  const sizeClass =
    size === 'md'
      ? 'min-h-[38px] px-4 py-2 text-xs rounded-xl gap-1.5'
      : 'min-h-[28px] px-2.5 py-1 text-[11px] rounded-lg gap-1';

  return (
    <div
      ref={containerRef}
      className={`relative ${fullWidth ? 'w-full' : 'inline-flex shrink-0'}`}
    >
      <button
        type="button"
        onClick={handlePrimaryClick}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        aria-pressed={isFollowing}
        aria-expanded={isFollowing ? confirmOpen : undefined}
        className={`inline-flex items-center justify-center font-semibold transition-colors whitespace-nowrap cursor-pointer ${sizeClass} ${
          fullWidth ? 'w-full' : ''
        } ${
          tone === 'dark'
            ? isFollowing
              ? hovered
                ? 'bg-[#B42318] text-white border border-[#FCA5A5]/60'
                : 'bg-white/18 text-white border border-white/40 hover:bg-white/25 backdrop-blur-xs'
              : 'bg-white text-[#0F4C3A] hover:bg-[#FDE68A] shadow-sm'
            : isFollowing
              ? hovered
                ? 'bg-[#451418]/85 text-[#FCA5A5] border border-[#F87171]/40'
                : 'bg-[#163227] text-[#ECF7F1] border border-[#204235]'
              : 'bg-[#146B52] text-white hover:bg-[#198264] border border-[#34D399]/25'
        }`}
      >
        {isFollowing ? (
          hovered ? (
            <>
              <UserMinus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Ne plus suivre</span>
            </>
          ) : (
            <>
              <UserCheck
                className={`w-3.5 h-3.5 shrink-0 ${tone === 'dark' ? 'text-[#86EFAC]' : 'text-[#6EE7B7]'}`}
                aria-hidden="true"
              />
              <span>Abonné</span>
            </>
          )
        ) : (
          <>
            <UserPlus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Suivre</span>
          </>
        )}
      </button>

      {isFollowing && confirmOpen && (
        <div
          role="menu"
          className="absolute right-0 top-[calc(100%+6px)] z-40 w-44 bg-[#0E2019] border border-[#204235] rounded-xl shadow-[0_12px_32px_rgba(0,0,0,0.55)] p-1.5"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            role="menuitem"
            onClick={handleConfirmUnfollow}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-[#FCA5A5] hover:bg-[#451418]/80 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <UserMinus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Ne plus suivre</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={handleCancel}
            className="w-full mt-0.5 flex items-center justify-center px-3 py-1.5 text-[11px] font-medium text-[#A3BEB1] hover:bg-[#163227] rounded-lg transition-colors cursor-pointer"
          >
            Annuler
          </button>
        </div>
      )}
    </div>
  );
}
