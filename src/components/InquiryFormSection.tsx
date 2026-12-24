import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, MessageCircle, Phone, Send } from 'lucide-react';
import {
  COORDINATOR_WHATSAPP_DISPLAY,
  COORDINATOR_WHATSAPP_LOCAL,
  RENTAL_DURATION_LABELS,
  type RentalDuration,
  type RentalInquiry,
  type Room,
} from '../types';
import {
  buildCoordinatorContactUrl,
  buildInquiryToCoordinatorUrl,
  buildTelHref,
  formatFcfa,
  formatPhoneDisplay,
  isValidPhone,
} from '../utils/whatsapp';

interface InquiryFormSectionProps {
  rooms: Room[];
  selectedRoom: Room | null;
  onClearSelectedRoom: () => void;
  onSubmitInquiry: (payload: {
    renterName: string;
    renterPhone: string;
    roomId: string;
    roomTitle: string;
    rentalDuration: RentalDuration;
    moveInNote: string;
  }) => Promise<RentalInquiry>;
}

export function InquiryFormSection({
  rooms,
  selectedRoom,
  onClearSelectedRoom,
  onSubmitInquiry,
}: InquiryFormSectionProps) {
  const [renterName, setRenterName] = useState('');
  const [renterPhone, setRenterPhone] = useState('');
  const [selectedRoomId, setSelectedRoomId] = useState<string>('general');
  const [rentalDuration, setRentalDuration] = useState<RentalDuration>('mensuel');
  const [moveInNote, setMoveInNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submittedInquiry, setSubmittedInquiry] = useState<RentalInquiry | null>(null);

  useEffect(() => {
    if (selectedRoom) {
      setSelectedRoomId(selectedRoom.id);
      setSubmittedInquiry(null);
    }
  }, [selectedRoom]);

  const currentRoom = rooms.find((r) => r.id === selectedRoomId) || null;
  const resolvedRoomTitle = currentRoom
    ? `${currentRoom.title} (${formatFcfa(currentRoom.priceMonthFcfa)}/mois)`
    : 'Chambre ou maison à louer à Kolda';

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const trimmedName = renterName.trim();
    const trimmedPhone = renterPhone.trim();

    if (trimmedName.length < 2 || trimmedName.length > 80) {
      setErrorMsg('Veuillez saisir votre nom complet (2 à 80 caractères).');
      return;
    }

    if (!isValidPhone(trimmedPhone)) {
      setErrorMsg('Veuillez saisir un numéro de téléphone ou WhatsApp valide (ex: 77 123 45 67).');
      return;
    }

    setSubmitting(true);
    try {
      const firestoreRoomId = currentRoom && currentRoom.inFirestore ? currentRoom.id : 'general';
      const created = await onSubmitInquiry({
        renterName: trimmedName,
        renterPhone: formatPhoneDisplay(trimmedPhone),
        roomId: firestoreRoomId,
        roomTitle: resolvedRoomTitle.slice(0, 120),
        rentalDuration,
        moveInNote: moveInNote.trim().slice(0, 400),
      });
      setSubmittedInquiry(created);
      setRenterName('');
      setRenterPhone('');
      setMoveInNote('');
      onClearSelectedRoom();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Impossible d'enregistrer votre demande pour le moment."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section id="louer" className="py-16 border-t border-lk-border bg-lk-canvas">
      <div className="max-w-6xl mx-auto px-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          {/* Left Explanatory Column (Renter-facing: clean, zero commission mention) */}
          <div className="lg:col-span-5">
            <p className="text-xs font-medium text-lk-accent mb-2">
              Réservation & Visite Rapide
            </p>
            <h2 className="font-display text-3xl font-semibold text-lk-ink tracking-[-0.02em] text-balance">
              Vous cherchez à louer <em className="italic font-medium text-lk-accent">sans perdre de temps</em> ?
            </h2>
            <p className="mt-3 text-sm text-lk-ink-muted leading-relaxed">
              Laissez votre numéro ci-contre ou contactez directement notre accueil sur WhatsApp ou par téléphone au{' '}
              <span className="font-mono font-medium text-lk-ink tabular-nums">
                {COORDINATOR_WHATSAPP_DISPLAY}
              </span>{' '}
              pour organiser rapidement une visite.
            </p>

            <div className="mt-6 flex flex-wrap gap-3 pt-6 border-t border-lk-border">
              <a
                href={buildCoordinatorContactUrl(currentRoom || undefined)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#15803D] text-white text-xs font-medium rounded-lg hover:bg-[#116430] transition-colors whitespace-nowrap tabular-nums"
              >
                <MessageCircle className="w-4 h-4" aria-hidden="true" />
                <span>WhatsApp {COORDINATOR_WHATSAPP_DISPLAY}</span>
              </a>
              <a
                href={buildTelHref(COORDINATOR_WHATSAPP_LOCAL)}
                className="inline-flex items-center gap-2 px-4 py-2.5 bg-lk-surface border border-lk-border text-lk-ink text-xs font-medium rounded-lg hover:bg-lk-track transition-colors whitespace-nowrap tabular-nums"
              >
                <Phone className="w-4 h-4 text-lk-accent" aria-hidden="true" />
                <span>Appeler {COORDINATOR_WHATSAPP_DISPLAY}</span>
              </a>
            </div>
          </div>

          {/* Right Form Column */}
          <div className="lg:col-span-7 bg-lk-surface border border-lk-border rounded-2xl p-6 sm:p-8 shadow-[0_12px_32px_rgba(0,0,0,0.4)]">
            {submittedInquiry ? (
              <div className="space-y-5">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="w-6 h-6 text-lk-ok shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <h3 className="text-lg font-semibold text-lk-ink">
                      Demande enregistrée
                    </h3>
                    <p className="mt-1 text-sm text-lk-ink-muted">
                      Votre numéro <span className="font-mono font-medium text-lk-ink tabular-nums">{submittedInquiry.renterPhone}</span> a bien été transmis pour <span className="font-medium text-lk-ink">{submittedInquiry.roomTitle}</span>.
                    </p>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row flex-wrap gap-3 pt-2">
                  <a
                    href={buildInquiryToCoordinatorUrl(submittedInquiry)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-2 px-5 py-3 bg-[#15803D] text-white text-sm font-medium rounded-lg hover:bg-[#116430] transition-colors whitespace-nowrap"
                  >
                    <MessageCircle className="w-4 h-4" aria-hidden="true" />
                    <span>Contacter sur WhatsApp ({COORDINATOR_WHATSAPP_DISPLAY})</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => setSubmittedInquiry(null)}
                    className="px-4 py-3 bg-lk-track text-lk-ink text-sm font-medium rounded-lg hover:bg-lk-border transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Nouvelle demande
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="renter-name" className="block text-xs font-medium text-lk-ink mb-1.5">
                      Votre nom complet
                    </label>
                    <input
                      id="renter-name"
                      type="text"
                      required
                      maxLength={80}
                      value={renterName}
                      onChange={(e) => setRenterName(e.target.value)}
                      placeholder="Ex: Moussa Diallo"
                      className="w-full px-3.5 py-2.5 bg-lk-canvas-alt border border-lk-border rounded-lg text-sm text-lk-ink placeholder:text-lk-ink-subtle focus:outline-none focus:bg-lk-surface focus:border-lk-accent-line"
                    />
                  </div>

                  <div>
                    <label htmlFor="renter-phone" className="block text-xs font-medium text-lk-ink mb-1.5">
                      Votre numéro (WhatsApp / Tél)
                    </label>
                    <input
                      id="renter-phone"
                      type="tel"
                      required
                      maxLength={20}
                      value={renterPhone}
                      onChange={(e) => setRenterPhone(e.target.value)}
                      placeholder="Ex: 77 456 78 90"
                      className="w-full px-3.5 py-2.5 bg-lk-canvas-alt border border-lk-border rounded-lg font-mono text-sm text-lk-ink placeholder:font-sans placeholder:text-lk-ink-subtle focus:outline-none focus:bg-lk-surface focus:border-lk-accent-line tabular-nums"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="room-select" className="block text-xs font-medium text-lk-ink mb-1.5">
                      Logement souhaité
                    </label>
                    <select
                      id="room-select"
                      value={selectedRoomId}
                      onChange={(e) => setSelectedRoomId(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-lk-canvas-alt border border-lk-border rounded-lg text-sm text-lk-ink focus:outline-none focus:bg-lk-surface focus:border-lk-accent-line"
                    >
                      <option value="general">Chambre ou maison disponible à Kolda</option>
                      {rooms.map((room) => (
                        <option key={room.id} value={room.id}>
                          {room.title} — {formatFcfa(room.priceMonthFcfa)}/mois
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="rental-duration" className="block text-xs font-medium text-lk-ink mb-1.5">
                      Durée de location
                    </label>
                    <select
                      id="rental-duration"
                      value={rentalDuration}
                      onChange={(e) => setRentalDuration(e.target.value as RentalDuration)}
                      className="w-full px-3.5 py-2.5 bg-lk-canvas-alt border border-lk-border rounded-lg text-sm text-lk-ink focus:outline-none focus:bg-lk-surface focus:border-lk-accent-line"
                    >
                      {Object.entries(RENTAL_DURATION_LABELS).map(([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label htmlFor="move-in-note" className="block text-xs font-medium text-lk-ink mb-1.5">
                    Date d’entrée, quartier ou précisions (optionnel)
                  </label>
                  <textarea
                    id="move-in-note"
                    rows={2}
                    maxLength={400}
                    value={moveInNote}
                    onChange={(e) => setMoveInNote(e.target.value)}
                    placeholder="Ex: Je souhaite visiter demain matin et emménager dès le 1er du mois."
                    className="w-full px-3.5 py-2.5 bg-lk-canvas-alt border border-lk-border rounded-lg text-sm text-lk-ink placeholder:text-lk-ink-subtle focus:outline-none focus:bg-lk-surface focus:border-lk-accent-line resize-none"
                  />
                </div>

                {errorMsg && (
                  <p className="text-xs font-medium text-lk-danger-text" role="alert">
                    {errorMsg}
                  </p>
                )}

                <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-lk-primary text-white text-sm font-medium rounded-lg hover:bg-lk-primary-hover border border-lk-accent-line/25 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Send className="w-4 h-4" aria-hidden="true" />
                    <span>{submitting ? 'Enregistrement...' : 'Envoyer ma demande'}</span>
                  </button>

                  <span className="text-xs text-lk-ink-muted">
                    Réponse rapide par appel ou WhatsApp au {COORDINATOR_WHATSAPP_DISPLAY}.
                  </span>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
