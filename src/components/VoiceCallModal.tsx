import {
  MessageCircle,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  RotateCcw,
  ShieldCheck,
  Volume2,
} from 'lucide-react';
import { getPublisherInitials } from './PublisherAvatar';
import type { CallPhase } from '../hooks/useVoiceCall';
import { buildTelHref, formatPhoneDisplay, normalizePhoneForWhatsapp } from '../utils/whatsapp';

interface VoiceCallModalProps {
  phase: CallPhase;
  incomingExpanded: boolean;
  peerName: string;
  isPeerAdmin: boolean;
  roomTitle?: string;
  durationSec: number;
  isMuted: boolean;
  isSpeakerOn: boolean;
  errorMessage: string | null;
  fallbackPhone: string | null;
  canRetry: boolean;
  onAccept: () => void;
  onDecline: () => void;
  onEnd: () => void;
  onRetry: () => void;
  onToggleMute: () => void;
  onToggleSpeaker: () => void;
  onExpandIncoming: () => void;
  onDismissError: () => void;
}

function formatCallDuration(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function VoiceCallModal({
  phase,
  incomingExpanded,
  peerName,
  isPeerAdmin,
  roomTitle,
  durationSec,
  isMuted,
  isSpeakerOn,
  errorMessage,
  fallbackPhone,
  canRetry,
  onAccept,
  onDecline,
  onEnd,
  onRetry,
  onToggleMute,
  onToggleSpeaker,
  onExpandIncoming,
  onDismissError,
}: VoiceCallModalProps) {
  if (phase === 'idle') return null;

  // Compact top heads-up incoming call bubble when user is actively inside the app
  if (phase === 'incoming' && !incomingExpanded) {
    return (
      <div
        role="dialog"
        aria-modal="false"
        aria-label={`Appel vocal entrant de ${peerName}`}
        className="fixed top-[max(0.75rem,env(safe-area-inset-top))] inset-x-3 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-full sm:max-w-md z-[120]"
      >
        <div className="rounded-2xl bg-gradient-to-r from-[#06241B] via-[#0B3A2C] to-[#082B20] border border-[#FDE68A]/45 text-white p-3 shadow-[0_18px_45px_rgba(6,31,23,0.55)] flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3">
          <button
            type="button"
            onClick={onExpandIncoming}
            className="flex-1 min-w-0 flex items-center gap-3 text-left cursor-pointer"
          >
            <div className="relative shrink-0">
              <span
                aria-hidden="true"
                className="absolute -inset-1 rounded-full bg-[#10B981]/35 animate-ping"
              />
              <div className="relative w-11 h-11 rounded-full overflow-hidden border-2 border-[#FDE68A] bg-[#0F4C3A] flex items-center justify-center">
                {isPeerAdmin ? (
                  <img
                    src="/logo-labyrinthe-kolda.png"
                    alt="Le Labyrinthe Kolda"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="font-display text-sm font-bold text-[#FDE68A]">
                    {getPublisherInitials(peerName)}
                  </span>
                )}
              </div>
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-[0.05em] text-[#FDE68A] truncate">
                Appel entrant · Appuyez pour ouvrir
              </p>
              <p className="text-sm font-semibold text-white truncate">{peerName}</p>
              {roomTitle && (
                <p className="text-[11px] text-white/75 truncate">{roomTitle}</p>
              )}
            </div>
          </button>

          <div className="grid grid-cols-2 sm:flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onDecline}
              aria-label="Raccrocher"
              title="Raccrocher"
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#B91C1C] hover:bg-[#991B1B] active:scale-95 text-white text-xs font-semibold shadow-sm transition cursor-pointer"
            >
              <PhoneOff className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Raccrocher</span>
            </button>
            <button
              type="button"
              onClick={onAccept}
              aria-label="Répondre à l’appel"
              title="Répondre"
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#10B981] hover:bg-[#059669] active:scale-95 text-white text-xs font-semibold shadow-sm transition cursor-pointer"
            >
              <Phone className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Répondre</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const statusLabel = (() => {
    switch (phase) {
      case 'outgoing':
        return 'Appel vocal en cours…';
      case 'incoming':
        return 'Appel vocal entrant';
      case 'connecting':
        return 'Connexion audio sécurisée…';
      case 'active':
        return formatCallDuration(durationSec);
      case 'ended':
        return 'Appel terminé';
      case 'declined':
        return 'Appel refusé';
      case 'missed':
        return 'Sans réponse';
      case 'error':
        return 'Appel impossible';
      default:
        return '';
    }
  })();

  const isRinging = phase === 'incoming' || phase === 'outgoing';
  const isInCall = phase === 'outgoing' || phase === 'connecting' || phase === 'active';
  const showFallbackCard = phase === 'missed' || phase === 'declined' || phase === 'error';
  const isTerminal = phase === 'ended' || showFallbackCard;

  const waDigits = fallbackPhone ? normalizePhoneForWhatsapp(fallbackPhone) : '';
  const displayPhone = fallbackPhone ? formatPhoneDisplay(fallbackPhone) : '';
  const fallbackWaText = roomTitle
    ? `Bonjour ${peerName}, j’ai essayé de vous joindre en appel vocal sur Le Labyrinthe Kolda au sujet de « ${roomTitle} ».`
    : `Bonjour ${peerName}, j’ai essayé de vous joindre en appel vocal sur Le Labyrinthe Kolda.`;
  const fallbackWaUrl = waDigits
    ? `https://wa.me/${waDigits}?text=${encodeURIComponent(fallbackWaText)}`
    : '';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Appel vocal avec ${peerName}`}
      className="fixed inset-0 z-[120] flex flex-col justify-between overflow-hidden bg-gradient-to-b from-[#061F17] via-[#0B3A2C] to-[#051811] text-white px-6 py-10 sm:py-14 select-none"
    >
      {/* Subtle architectural labyrinth rings (original Le Labyrinthe Kolda aesthetic) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        <div className="absolute -top-24 -right-24 w-80 h-80 rounded-full bg-[#FDE68A]/10 blur-3xl" />
        <div className="absolute -bottom-28 -left-20 w-96 h-96 rounded-full bg-[#10B981]/15 blur-3xl" />
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[26rem] h-[26rem] rounded-full border border-[#FDE68A]/10" />
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[36rem] h-[36rem] rounded-full border border-white/[0.04]" />
      </div>

      {/* Top Identity Strip */}
      <div className="relative z-10 flex flex-col items-center text-center">
        <div className="inline-flex items-center gap-1.5 text-[11px] font-medium tracking-[0.06em] uppercase text-[#FDE68A]/90">
          <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Ligne vocale · Le Labyrinthe Kolda</span>
        </div>
        {roomTitle && (
          <p className="mt-2 max-w-xs truncate text-xs text-white/70">
            Sujet : {roomTitle}
          </p>
        )}
      </div>

      {/* Center Caller / Callee Halo */}
      <div className="relative z-10 flex flex-col items-center text-center my-auto py-6">
        <div className="relative flex items-center justify-center">
          {isRinging && (
            <>
              <span
                aria-hidden="true"
                className="absolute w-36 h-36 sm:w-44 sm:h-44 rounded-full border border-[#FDE68A]/45 animate-ping"
              />
              <span
                aria-hidden="true"
                className="absolute w-44 h-44 sm:w-52 sm:h-52 rounded-full bg-[#10B981]/15 animate-pulse"
              />
            </>
          )}
          {phase === 'active' && (
            <span
              aria-hidden="true"
              className="absolute w-36 h-36 sm:w-44 sm:h-44 rounded-full border-2 border-[#34D399]/35 animate-pulse"
            />
          )}
          <div className="relative w-28 h-28 sm:w-32 sm:h-32 rounded-full p-[3px] bg-gradient-to-tr from-[#FDE68A] via-[#34D399] to-[#0F4C3A] shadow-[0_14px_45px_rgba(0,0,0,0.45)]">
            <div className="w-full h-full rounded-full overflow-hidden bg-[#0F4C3A] flex items-center justify-center">
              {isPeerAdmin ? (
                <img
                  src="/logo-labyrinthe-kolda.png"
                  alt="Le Labyrinthe Kolda"
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="font-display text-3xl sm:text-4xl font-bold text-[#FDE68A]">
                  {getPublisherInitials(peerName)}
                </span>
              )}
            </div>
          </div>
        </div>

        <h2 className="mt-6 font-display text-2xl sm:text-3xl font-semibold tracking-[-0.02em] text-white max-w-sm truncate">
          {peerName}
        </h2>

        <p
          className={`mt-1.5 text-sm font-medium ${
            phase === 'active'
              ? 'font-mono tabular-nums text-[#FDE68A] text-base tracking-[0.04em]'
              : showFallbackCard
              ? 'text-[#FCA5A5]'
              : 'text-[#A7F3D0]'
          }`}
        >
          {statusLabel}
        </p>

        {showFallbackCard && (
          <div className="mt-5 w-full max-w-xs rounded-2xl bg-black/35 border border-white/15 p-4 text-xs text-white/90 leading-relaxed space-y-3">
            <p>
              {errorMessage ||
                (phase === 'declined'
                  ? `${peerName} n’a pas pu répondre maintenant. Une alerte a été laissée dans la discussion.`
                  : `${peerName} est injoignable pour le moment. Une notification d’appel manqué a été envoyée dans le chat.`)}
            </p>

            {errorMessage && errorMessage.toLowerCase().includes('microphone refusé') && (
              <div className="rounded-xl bg-white/10 border border-white/15 p-2.5 text-left text-[11px] text-white/90 space-y-1">
                <p className="font-semibold text-[#FDE68A]">Comment autoriser le micro :</p>
                <p>1. Touchez l’icône 🔒 ou ⚙️ tout en haut à gauche de l’adresse.</p>
                <p>2. Activez « Microphone → Autoriser » puis cliquez sur Réessayer.</p>
                <p>3. Si vous êtes dans l’aperçu, ouvrez le site dans un nouvel onglet.</p>
              </div>
            )}

            {fallbackPhone ? (
              <div className="space-y-2 pt-1">
                <p className="text-[11px] font-medium text-[#FDE68A]">
                  Joindre via son numéro officiel ({displayPhone}) :
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <a
                    href={fallbackWaUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#15803D] hover:bg-[#116430] px-3 py-2.5 text-xs font-semibold text-white transition-colors"
                  >
                    <MessageCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>WhatsApp</span>
                  </a>
                  <a
                    href={buildTelHref(fallbackPhone)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#FDE68A] hover:bg-[#FEF08A] px-3 py-2.5 text-xs font-semibold text-[#0B3A2C] transition-colors"
                  >
                    <Phone className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Appel normal</span>
                  </a>
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-white/70">
                Aucun numéro officiel n’est enregistré sur ce compte. Vous pouvez laisser un message écrit ou vocal dans le chat.
              </p>
            )}
          </div>
        )}
      </div>

      {/* Bottom Controls Dock */}
      <div className="relative z-10 flex flex-col items-center gap-5">
        {phase === 'incoming' ? (
          <div className="flex items-center justify-center gap-12 sm:gap-16">
            <div className="flex flex-col items-center gap-2">
              <button
                type="button"
                onClick={onDecline}
                aria-label="Refuser l’appel"
                className="w-16 h-16 rounded-full bg-[#B91C1C] hover:bg-[#991B1B] active:scale-95 text-white flex items-center justify-center shadow-[0_8px_24px_rgba(185,28,28,0.45)] transition cursor-pointer"
              >
                <PhoneOff className="w-7 h-7" aria-hidden="true" />
              </button>
              <span className="text-xs font-medium text-white/85">Refuser</span>
            </div>

            <div className="flex flex-col items-center gap-2">
              <button
                type="button"
                onClick={onAccept}
                aria-label="Décrocher l’appel"
                className="w-16 h-16 rounded-full bg-[#10B981] hover:bg-[#059669] active:scale-95 text-white flex items-center justify-center shadow-[0_8px_24px_rgba(16,185,129,0.5)] animate-bounce transition cursor-pointer"
              >
                <Phone className="w-7 h-7" aria-hidden="true" />
              </button>
              <span className="text-xs font-medium text-[#A7F3D0]">Décrocher</span>
            </div>
          </div>
        ) : isInCall ? (
          <div className="flex items-center justify-center gap-7 sm:gap-10">
            <div className="flex flex-col items-center gap-2">
              <button
                type="button"
                onClick={onToggleMute}
                aria-label={isMuted ? 'Activer le micro' : 'Couper le micro'}
                className={`w-14 h-14 rounded-full border flex items-center justify-center transition cursor-pointer active:scale-95 ${
                  isMuted
                    ? 'bg-white text-[#0B3A2C] border-white'
                    : 'bg-white/12 text-white border-white/20 hover:bg-white/20'
                }`}
              >
                {isMuted ? (
                  <MicOff className="w-6 h-6" aria-hidden="true" />
                ) : (
                  <Mic className="w-6 h-6" aria-hidden="true" />
                )}
              </button>
              <span className="text-[11px] text-white/80">
                {isMuted ? 'Micro coupé' : 'Micro'}
              </span>
            </div>

            <div className="flex flex-col items-center gap-2">
              <button
                type="button"
                onClick={onEnd}
                aria-label="Raccrocher"
                className="w-16 h-16 rounded-full bg-[#B91C1C] hover:bg-[#991B1B] active:scale-95 text-white flex items-center justify-center shadow-[0_8px_24px_rgba(185,28,28,0.45)] transition cursor-pointer"
              >
                <PhoneOff className="w-7 h-7" aria-hidden="true" />
              </button>
              <span className="text-[11px] text-white/85">Raccrocher</span>
            </div>

            <div className="flex flex-col items-center gap-2">
              <button
                type="button"
                onClick={onToggleSpeaker}
                aria-label={
                  isSpeakerOn ? 'Désactiver le haut-parleur' : 'Activer le haut-parleur'
                }
                className={`w-14 h-14 rounded-full border flex items-center justify-center transition cursor-pointer active:scale-95 ${
                  isSpeakerOn
                    ? 'bg-[#FDE68A] text-[#0B3A2C] border-[#FDE68A]'
                    : 'bg-white/12 text-white border-white/20 hover:bg-white/20'
                }`}
              >
                <Volume2 className="w-6 h-6" aria-hidden="true" />
              </button>
              <span className="text-[11px] text-white/80">
                {isSpeakerOn ? 'Haut-parleur activé' : 'Haut-parleur'}
              </span>
            </div>
          </div>
        ) : isTerminal ? (
          <div className="flex items-center gap-3">
            {showFallbackCard && canRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#10B981] hover:bg-[#059669] text-sm font-semibold text-white transition cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                <span>Réessayer</span>
              </button>
            )}
            <button
              type="button"
              onClick={onDismissError}
              className="px-6 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-sm font-medium text-white transition cursor-pointer"
            >
              Fermer
            </button>
          </div>
        ) : null}

        <p className="text-[10px] text-white/45 text-center">
          Audio chiffré de bout en bout (WebRTC) · Aucun numéro privé partagé aux tiers
        </p>
      </div>
    </div>
  );
}
