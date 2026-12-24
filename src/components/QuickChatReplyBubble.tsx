import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ChevronRight, MessageSquare, Send, X } from 'lucide-react';
import { getPublisherInitials } from './PublisherAvatar';

export interface QuickReplyTarget {
  id: number;
  conversationId: string;
  senderName: string;
  senderIsAdmin: boolean;
  previewText: string;
  senderNeighborhood?: string;
  roomId?: string;
  roomTitle?: string;
  isMissedCall?: boolean;
}

interface QuickChatReplyBubbleProps {
  target: QuickReplyTarget | null;
  onSendQuickReply: (target: QuickReplyTarget, text: string) => Promise<void>;
  onOpenChat: (target: QuickReplyTarget) => void;
  onClose: () => void;
}

const AUTO_DISMISS_MS = 20_000;

export function QuickChatReplyBubble({
  target,
  onSendQuickReply,
  onOpenChat,
  onClose,
}: QuickChatReplyBubbleProps) {
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isComposing, setIsComposing] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const autoTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setReplyText('');
    setSending(false);
    setErrorMsg(null);
    setIsComposing(false);
  }, [target?.id]);

  useEffect(() => {
    if (autoTimerRef.current !== null) {
      window.clearTimeout(autoTimerRef.current);
      autoTimerRef.current = null;
    }
    if (!target || isComposing || replyText.trim().length > 0 || sending) {
      return;
    }
    autoTimerRef.current = window.setTimeout(() => {
      onClose();
    }, AUTO_DISMISS_MS);

    return () => {
      if (autoTimerRef.current !== null) {
        window.clearTimeout(autoTimerRef.current);
        autoTimerRef.current = null;
      }
    };
  }, [target, isComposing, replyText, sending, onClose]);

  if (!target) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = replyText.trim().slice(0, 1000);
    if (!trimmed || sending) return;

    setSending(true);
    setErrorMsg(null);
    try {
      await onSendQuickReply(target, trimmed);
      setReplyText('');
      onClose();
    } catch {
      setErrorMsg('Envoi impossible. Vérifiez votre connexion et réessayez.');
      setSending(false);
    }
  };

  return (
    <div
      key={target.id}
      role="dialog"
      aria-modal="false"
      aria-label={`Message reçu de ${target.senderName}`}
      className="fixed top-[max(0.75rem,env(safe-area-inset-top))] inset-x-3 sm:inset-x-auto sm:right-4 sm:w-full sm:max-w-sm z-[110]"
    >
      <div className="rounded-2xl bg-gradient-to-br from-[#06241B] via-[#0B3A2C] to-[#082B20] border border-[#FDE68A]/45 text-white p-3.5 shadow-[0_18px_45px_rgba(6,31,23,0.55)] space-y-2.5">
        {/* Top Row: Clickable Sender + Close */}
        <div className="flex items-start gap-2">
          <button
            type="button"
            onClick={() => onOpenChat(target)}
            aria-label={`Ouvrir le chat avec ${target.senderName}`}
            className="flex-1 min-w-0 flex items-start gap-2.5 text-left rounded-xl p-1 -m-1 hover:bg-white/5 active:scale-[0.99] transition cursor-pointer group"
          >
            <div className="w-10 h-10 rounded-full overflow-hidden border border-[#FDE68A]/70 bg-[#0F4C3A] flex items-center justify-center shrink-0">
              {target.senderIsAdmin ? (
                <img
                  src="/logo-labyrinthe-kolda.png"
                  alt="Le Labyrinthe Kolda"
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="font-display text-xs font-bold text-[#FDE68A]">
                  {getPublisherInitials(target.senderName)}
                </span>
              )}
            </div>

            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#FDE68A] truncate">
                <MessageSquare className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {target.isMissedCall ? 'Appel manqué' : 'Nouveau message'}
                  {target.roomTitle ? ` · ${target.roomTitle}` : ''}
                </span>
              </div>
              <p className="text-sm font-semibold text-white truncate mt-0.5 group-hover:text-[#FDE68A] transition-colors">
                {target.senderName}
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer la bulle"
            title="Fermer"
            className="w-9 h-9 -mt-1 -mr-1 rounded-xl flex items-center justify-center text-white/70 hover:text-white hover:bg-white/10 transition cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Clickable Incoming SMS Preview — tapping opens direct chat with sender */}
        <button
          type="button"
          onClick={() => onOpenChat(target)}
          aria-label={`Appuyer pour ouvrir le chat avec ${target.senderName}`}
          className="w-full text-left rounded-xl bg-black/25 hover:bg-black/40 border border-white/10 hover:border-[#FDE68A]/45 px-3 py-2 text-xs text-white/95 leading-snug transition active:scale-[0.99] cursor-pointer group"
        >
          <p className="line-clamp-2 break-words">{target.previewText}</p>
          <span className="mt-1 inline-flex items-center gap-0.5 text-[10.5px] font-semibold text-[#FDE68A]/90 group-hover:text-[#FDE68A]">
            <span>Ouvrir le chat</span>
            <ChevronRight className="w-3 h-3" aria-hidden="true" />
          </span>
        </button>

        {/* Quick SMS-Only Reply Form */}
        <form onSubmit={(e) => void handleSubmit(e)} className="flex items-center gap-2">
          <input
            ref={inputRef}
            type="text"
            value={replyText}
            onChange={(e) => setReplyText(e.target.value)}
            onFocus={() => setIsComposing(true)}
            onBlur={() => setIsComposing(false)}
            placeholder="Répondre vite fait (SMS)…"
            maxLength={1000}
            aria-label="Répondre rapidement par SMS"
            disabled={sending}
            className="flex-1 min-w-0 min-h-[42px] rounded-xl bg-lk-canvas-alt text-lk-ink placeholder-lk-ink-subtle px-3 py-2 text-xs sm:text-sm font-medium border border-lk-accent-line/35 focus:outline-none focus:ring-2 focus:ring-[#FDE68A]"
          />
          <button
            type="submit"
            disabled={sending || !replyText.trim()}
            aria-label="Envoyer le SMS"
            className="min-h-[42px] px-3.5 py-2 rounded-xl bg-lk-accent-tint hover:bg-[#059669] disabled:opacity-45 disabled:hover:bg-lk-accent-tint text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer shrink-0"
          >
            <Send className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{sending ? 'Envoi…' : 'Envoyer'}</span>
          </button>
        </form>

        {errorMsg && (
          <p role="alert" className="text-[11px] text-lk-danger-text leading-snug">
            {errorMsg}
          </p>
        )}
      </div>
    </div>
  );
}
