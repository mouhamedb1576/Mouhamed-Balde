import {
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  ShieldCheck,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { getPublisherInitials } from './PublisherAvatar';
import type { CallPhase } from '../hooks/useVoiceCall';
import { COORDINATOR_WHATSAPP_DISPLAY } from '../types';
import { buildTelHref } from '../utils/whatsapp';

interface VoiceCallModalProps {
  phase: CallPhase;
  peerName: string;
  isPeerAdmin: boolean;
  roomTitle?: string;
  durationSec: number;
  isMuted: boolean;
  isSpeakerOn: boolean;
  errorMessage: string | null;
  onAccept: () => void;
  onDecline: () => void;
  onEnd: () => void;
  onToggleMute: () => void;
  onToggleSpeaker: () => void;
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
  peerName,
  isPeerAdmin,
  roomTitle,
  durationSec,
  isMuted,
  isSpeakerOn,
  errorMessage,
  onAccept,
  onDecline,
  onEnd,
  onToggleMute,
  onToggleSpeaker,
  onDismissError,
}: VoiceCallModalProps) {
  if (phase === 'idle') return null;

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
        return 'Appel interrompu';
      default:
        return '';
    }
  })();

  const isRinging = phase === 'incoming' || phase === 'outgoing';
  const isInCall = phase === 'outgoing' || phase === 'connecting' || phase === 'active';
  const isTerminal =
    phase === 'ended' || phase === 'declined' || phase === 'missed' || phase === 'error';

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
      <div className="relative z-10 flex flex-col items-center text-center my-auto py-8">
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

        <h2 className="mt-7 font-display text-2xl sm:text-3xl font-semibold tracking-[-0.02em] text-white max-w-sm truncate">
          {peerName}
        </h2>

        <p
          className={`mt-2 text-sm font-medium ${
            phase === 'active'
              ? 'font-mono tabular-nums text-[#FDE68A] text-base tracking-[0.04em]'
              : phase === 'declined' || phase === 'error'
              ? 'text-[#FCA5A5]'
              : 'text-[#A7F3D0]'
          }`}
        >
          {statusLabel}
        </p>

        {errorMessage && (
          <div className="mt-5 max-w-xs rounded-2xl bg-black/35 border border-white/15 px-4 py-3 text-xs text-white/90 leading-relaxed">
            <p>{errorMessage}</p>
            {isPeerAdmin && (
              <a
                href={buildTelHref(COORDINATOR_WHATSAPP_DISPLAY)}
                className="mt-2.5 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#FDE68A] px-3.5 py-2 text-xs font-semibold text-[#0B3A2C] hover:bg-[#FEF08A] transition-colors"
              >
                <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Appeler par téléphone ({COORDINATOR_WHATSAPP_DISPLAY})</span>
              </a>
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
                {isSpeakerOn ? (
                  <Volume2 className="w-6 h-6" aria-hidden="true" />
                ) : (
                  <VolumeX className="w-6 h-6" aria-hidden="true" />
                )}
              </button>
              <span className="text-[11px] text-white/80">
                {isSpeakerOn ? 'Haut-parleur' : 'Écouteur'}
              </span>
            </div>
          </div>
        ) : isTerminal ? (
          <button
            type="button"
            onClick={onDismissError}
            className="px-6 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-sm font-medium text-white transition cursor-pointer"
          >
            Fermer
          </button>
        ) : null}

        <p className="text-[10px] text-white/45 text-center">
          Audio chiffré de bout en bout (WebRTC) · Aucun numéro privé partagé
        </p>
      </div>
    </div>
  );
}
