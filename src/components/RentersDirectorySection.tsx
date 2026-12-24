import { useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  Lock,
  LogOut,
  MessageCircle,
  Phone,
  Plus,
  Search,
  Share2,
  Trash2,
} from 'lucide-react';
import {
  ADMIN_EMAIL,
  INQUIRY_STATUS_LABELS,
  RENTAL_DURATION_LABELS,
  type InquiryStatus,
  type RentalDuration,
  type RentalInquiry,
  type Room,
} from '../types';
import { getPublicDisplayEmail } from '../firebase';
import {
  buildAdminToLandlordWhatsappUrl,
  buildReplyToRenterUrl,
  buildShareInquiryUrl,
  buildTelHref,
  formatPhoneDisplay,
  isValidPhone,
} from '../utils/whatsapp';

interface RentersDirectorySectionProps {
  user: User | null;
  isAdmin: boolean;
  authReady: boolean;
  inquiries: RentalInquiry[];
  localInquiries: RentalInquiry[];
  rooms: Room[];
  loading: boolean;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onUpdateStatus: (inquiryId: string, status: InquiryStatus) => Promise<void>;
  onDeleteInquiry: (inquiryId: string) => Promise<void>;
  onAddManualRenter: (payload: {
    renterName: string;
    renterPhone: string;
    roomId: string;
    roomTitle: string;
    rentalDuration: RentalDuration;
    moveInNote: string;
  }) => Promise<RentalInquiry>;
}

export function RentersDirectorySection({
  user,
  isAdmin,
  authReady,
  inquiries,
  localInquiries,
  rooms,
  loading,
  onSignIn,
  onSignOut,
  onUpdateStatus,
  onDeleteInquiry,
  onAddManualRenter,
}: RentersDirectorySectionProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | InquiryStatus>('all');
  const [showAddForm, setShowAddForm] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualPhone, setManualPhone] = useState('');
  const [manualRoomId, setManualRoomId] = useState('general');
  const [manualDuration, setManualDuration] = useState<RentalDuration>('mensuel');
  const [manualNote, setManualNote] = useState('');
  const [manualError, setManualError] = useState<string | null>(null);
  const [savingManual, setSavingManual] = useState(false);

  const visibleList = isAdmin ? inquiries : localInquiries;

  const filteredList = visibleList.filter((item) => {
    const matchesStatus = statusFilter === 'all' || item.status === statusFilter;
    const q = searchQuery.trim().toLowerCase();
    const matchesQuery =
      !q ||
      item.renterName.toLowerCase().includes(q) ||
      item.renterPhone.toLowerCase().includes(q) ||
      item.roomTitle.toLowerCase().includes(q);
    return matchesStatus && matchesQuery;
  });

  const handleManualSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setManualError(null);
    if (manualName.trim().length < 2) {
      setManualError('Veuillez saisir le nom du demandeur.');
      return;
    }
    if (!isValidPhone(manualPhone)) {
      setManualError('Numéro invalide (ex: 77 123 45 67).');
      return;
    }

    const foundRoom = rooms.find((r) => r.id === manualRoomId) || null;
    const roomId = foundRoom && foundRoom.inFirestore ? foundRoom.id : 'general';
    const roomTitle = foundRoom ? foundRoom.title : 'Chambre ou maison à louer à Kolda';

    setSavingManual(true);
    try {
      await onAddManualRenter({
        renterName: manualName.trim(),
        renterPhone: formatPhoneDisplay(manualPhone),
        roomId,
        roomTitle,
        rentalDuration: manualDuration,
        moveInNote: manualNote.trim(),
      });
      setManualName('');
      setManualPhone('');
      setManualNote('');
      setShowAddForm(false);
    } catch (err) {
      setManualError(err instanceof Error ? err.message : 'Erreur lors de l’ajout.');
    } finally {
      setSavingManual(false);
    }
  };

  return (
    <section id="demandeurs" className="py-16 border-t border-lk-border bg-lk-canvas">
      <div className="max-w-6xl mx-auto px-5 sm:px-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-lk-border">
          <div>
            <p className="text-xs font-medium text-lk-accent mb-1.5">
              Répertoire des Demandeurs
            </p>
            <h2 className="font-display text-3xl font-semibold text-lk-ink tracking-[-0.02em]">
              Numéros des personnes qui <em className="italic font-medium text-lk-accent">cherchent à louer</em>
            </h2>
            <p className="mt-1.5 text-sm text-lk-ink-muted">
              Appelez chaque demandeur, écrivez-lui sur WhatsApp ou partagez sa demande pour lui proposer une chambre ou une maison.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {isAdmin && (
              <button
                type="button"
                onClick={() => setShowAddForm((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-lk-primary text-white text-xs font-medium rounded-lg hover:bg-lk-primary-hover border border-lk-accent-line/25 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Ajouter un numéro</span>
              </button>
            )}

            {authReady && (
              user ? (
                <div className="flex items-center gap-3 text-xs text-lk-ink-muted">
                  <span className="truncate max-w-[200px]">{user.email}</span>
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="inline-flex items-center gap-1.5 px-3 py-2 bg-lk-track text-lk-ink rounded-lg hover:bg-lk-border transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Déconnexion</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={onSignIn}
                  className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#193A2E] text-white text-xs font-medium rounded-lg hover:bg-[#214B3C] border border-[#2A5947] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Connexion Gestionnaire</span>
                </button>
              )
            )}
          </div>
        </div>

        {authReady && !isAdmin && (
          <div className="mt-6 p-5 bg-lk-surface border border-lk-border rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="text-sm text-lk-ink-muted">
              {user ? (
                <span>
                  Connecté en tant que <strong className="text-lk-ink">{user.email}</strong>. Les numéros de tous les demandeurs sont protégés et réservés au compte gestionnaire (<span className="font-mono text-xs text-lk-ink">{ADMIN_EMAIL}</span>). Vous voyez ci-dessous vos demandes enregistrées sur cet appareil.
                </span>
              ) : (
                <span>
                  Pour protéger la confidentialité des numéros des clients, l’accès complet au répertoire est réservé au compte gestionnaire (<span className="font-mono text-xs text-lk-ink">{ADMIN_EMAIL}</span>). Vous voyez ci-dessous les demandes soumises depuis cet appareil.
                </span>
              )}
            </div>
            {!user && (
              <button
                type="button"
                onClick={onSignIn}
                className="px-4 py-2.5 bg-lk-primary text-white text-xs font-medium rounded-lg hover:bg-lk-primary-hover border border-lk-accent-line/25 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Déverrouiller le répertoire
              </button>
            )}
          </div>
        )}

        {isAdmin && showAddForm && (
          <form
            onSubmit={handleManualSubmit}
            className="mt-6 p-6 bg-lk-surface border border-lk-border rounded-xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-lk-ink">
                Ajouter le numéro d’une personne qui veut louer
              </h3>
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="text-xs text-lk-ink-muted hover:text-lk-ink cursor-pointer"
              >
                Annuler
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <input
                type="text"
                required
                value={manualName}
                onChange={(e) => setManualName(e.target.value)}
                placeholder="Nom du client"
                className="px-3 py-2 bg-lk-canvas-alt border border-lk-border rounded-lg text-sm text-lk-ink placeholder:text-lk-ink-subtle"
              />
              <input
                type="tel"
                required
                value={manualPhone}
                onChange={(e) => setManualPhone(e.target.value)}
                placeholder="Numéro (ex: 77 123 45 67)"
                className="px-3 py-2 bg-lk-canvas-alt border border-lk-border rounded-lg font-mono text-sm text-lk-ink placeholder:text-lk-ink-subtle tabular-nums"
              />
              <select
                value={manualRoomId}
                onChange={(e) => setManualRoomId(e.target.value)}
                className="px-3 py-2 bg-lk-canvas-alt border border-lk-border rounded-lg text-sm text-lk-ink"
              >
                <option value="general">Chambre ou maison à louer</option>
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title}
                  </option>
                ))}
              </select>
              <select
                value={manualDuration}
                onChange={(e) => setManualDuration(e.target.value as RentalDuration)}
                className="px-3 py-2 bg-lk-canvas-alt border border-lk-border rounded-lg text-sm text-lk-ink"
              >
                {Object.entries(RENTAL_DURATION_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="text"
                value={manualNote}
                onChange={(e) => setManualNote(e.target.value)}
                placeholder="Note (budget, quartier, date souhaitée...)"
                className="flex-1 px-3 py-2 bg-lk-canvas-alt border border-lk-border rounded-lg text-sm text-lk-ink placeholder:text-lk-ink-subtle"
              />
              <button
                type="submit"
                disabled={savingManual}
                className="px-5 py-2 bg-lk-primary text-white text-xs font-medium rounded-lg hover:bg-lk-primary-hover border border-lk-accent-line/25 cursor-pointer whitespace-nowrap"
              >
                {savingManual ? 'Ajout...' : 'Enregistrer'}
              </button>
            </div>
            {manualError && <p className="text-xs text-lk-danger-text">{manualError}</p>}
          </form>
        )}

        <div className="mt-6 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
          <div className="flex items-center gap-1 p-1 bg-lk-track rounded-lg overflow-x-auto">
            {(['all', 'nouveau', 'contacte', 'visite_prevue', 'loue'] as const).map((statusKey) => (
              <button
                key={statusKey}
                type="button"
                onClick={() => setStatusFilter(statusKey)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  statusFilter === statusKey
                    ? 'bg-lk-surface text-lk-ink shadow-sm'
                    : 'text-lk-ink-muted hover:text-lk-ink'
                }`}
              >
                {statusKey === 'all' ? 'Tous' : INQUIRY_STATUS_LABELS[statusKey]}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search
              className="w-4 h-4 text-lk-ink-subtle absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Rechercher un nom ou numéro..."
              className="w-full pl-9 pr-3 py-2 bg-lk-surface border border-lk-border rounded-lg text-sm text-lk-ink placeholder:text-lk-ink-subtle focus:outline-none focus:border-lk-accent-line"
            />
          </div>
        </div>

        <div className="mt-6">
          {loading ? (
            <div className="p-8 text-center text-sm text-lk-ink-muted bg-lk-surface border border-lk-border rounded-xl">
              Chargement des numéros des demandeurs...
            </div>
          ) : filteredList.length === 0 ? (
            <div className="p-10 text-center border border-lk-border rounded-xl bg-lk-surface">
              <p className="text-sm font-medium text-lk-ink">
                Aucun numéro de demandeur affiché pour le moment
              </p>
              <p className="mt-1 text-xs text-lk-ink-muted">
                Lorsqu’une personne laisse son numéro pour louer une chambre ou une maison, sa fiche apparaît ici avec contact WhatsApp et appel direct.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-lk-track border border-lk-border rounded-xl overflow-hidden bg-lk-surface">
              {filteredList.map((item) => {
                const matchedRoom =
                  item.roomId !== 'general'
                    ? rooms.find((r) => r.id === item.roomId)
                    : undefined;
                return (
                <div
                  key={item.id}
                  className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-lk-surface-soft/80 transition-colors"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <span className="text-base font-semibold text-lk-ink">
                        {item.renterName}
                      </span>
                      <span aria-hidden="true" className="text-lk-ink-subtle">·</span>
                      <a
                        href={buildTelHref(item.renterPhone)}
                        className="font-mono text-sm font-semibold text-lk-accent hover:underline tabular-nums"
                      >
                        {item.renterPhone}
                      </a>
                      <span aria-hidden="true" className="text-lk-ink-subtle">·</span>
                      <span className="text-xs text-lk-ink-muted">
                        {INQUIRY_STATUS_LABELS[item.status]}
                      </span>
                    </div>

                    <div className="text-xs text-lk-ink-muted flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-medium text-lk-ink">{item.roomTitle}</span>
                      <span aria-hidden="true">·</span>
                      <span>{RENTAL_DURATION_LABELS[item.rentalDuration]}</span>
                      {item.createdAtMs > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            {new Date(item.createdAtMs).toLocaleDateString('fr-FR', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                            })}
                          </span>
                        </>
                      )}
                    </div>

                    {item.moveInNote && (
                      <p className="text-xs text-lk-ink-muted leading-relaxed">
                        {item.moveInNote}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <a
                      href={buildReplyToRenterUrl(item)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#15803D] text-white text-xs font-medium rounded-lg hover:bg-[#116430] transition-colors whitespace-nowrap"
                    >
                      <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>WhatsApp</span>
                    </a>

                    <a
                      href={buildTelHref(item.renterPhone)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-lk-track text-lk-ink text-xs font-medium rounded-lg hover:bg-lk-border transition-colors whitespace-nowrap"
                    >
                      <Phone className="w-3.5 h-3.5 text-lk-accent" aria-hidden="true" />
                      <span>Appeler</span>
                    </a>

                    <a
                      href={buildShareInquiryUrl(item)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-lk-track text-lk-ink text-xs font-medium rounded-lg hover:bg-lk-border transition-colors whitespace-nowrap"
                    >
                      <Share2 className="w-3.5 h-3.5 text-lk-ink-muted" aria-hidden="true" />
                      <span>Partager</span>
                    </a>

                    {isAdmin && (
                      <>
                        {matchedRoom && matchedRoom.contactPhone && (
                          <a
                            href={buildAdminToLandlordWhatsappUrl(matchedRoom)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-lk-primary text-white text-xs font-medium rounded-lg hover:bg-lk-primary-hover border border-lk-accent-line/25 transition-colors whitespace-nowrap"
                          >
                            <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Aviser bailleur</span>
                          </a>
                        )}

                        <select
                          aria-label={`Statut pour ${item.renterName}`}
                          value={item.status}
                          onChange={(e) =>
                            onUpdateStatus(item.id, e.target.value as InquiryStatus)
                          }
                          className="px-2.5 py-2 bg-lk-canvas-alt border border-lk-border rounded-lg text-xs text-lk-ink"
                        >
                          {Object.entries(INQUIRY_STATUS_LABELS).map(([k, label]) => (
                            <option key={k} value={k}>
                              {label}
                            </option>
                          ))}
                        </select>

                        <button
                          type="button"
                          onClick={() => onDeleteInquiry(item.id)}
                          className="p-2 text-lk-ink-muted hover:text-lk-danger-text rounded-lg hover:bg-lk-track transition-colors cursor-pointer"
                          aria-label={`Supprimer la demande de ${item.renterName}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
