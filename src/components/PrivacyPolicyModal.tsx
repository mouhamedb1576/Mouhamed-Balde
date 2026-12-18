import { ShieldCheck, X } from 'lucide-react';
import { ADMIN_EMAIL, COORDINATOR_WHATSAPP_DISPLAY } from '../types';

interface PrivacyPolicyModalProps {
  open: boolean;
  onClose: () => void;
}

export function PrivacyPolicyModal({ open, onClose }: PrivacyPolicyModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#14171A]/50 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="privacy-modal-title"
      onClick={onClose}
    >
      <div
        className="bg-white border border-[#E4E7E5] rounded-xl max-w-2xl w-full max-h-[88vh] overflow-y-auto p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-4 border-b border-[#E4E7E5]">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#0F4C3A]" aria-hidden="true" />
            <h2 id="privacy-modal-title" className="font-display text-xl font-semibold text-[#14171A]">
              Politique de confidentialité & Conditions d’utilisation
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-[#525C58] hover:text-[#14171A] rounded-lg hover:bg-[#F1F3F2] cursor-pointer"
            aria-label="Fermer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-5 space-y-5 text-sm text-[#525C58] leading-relaxed">
          <section className="space-y-1.5">
            <h3 className="text-sm font-semibold text-[#14171A]">
              1. Données collectées et utilisation
            </h3>
            <p>
              <strong>Le Labyrinthe Kolda</strong> collecte uniquement les informations nécessaires à la mise en relation immobilière à Kolda :
              nom et numéro WhatsApp/téléphone des personnes souhaitant louer ou publier un logement, photos prises avec l’appareil photo ou importées depuis la galerie, quartier/localisation (et position GPS facultative si vous l’activez), ainsi que votre adresse e-mail Google lors de la connexion à l’espace bailleur.
            </p>
          </section>

          <section className="space-y-1.5">
            <h3 className="text-sm font-semibold text-[#14171A]">
              2. Confidentialité stricte des numéros de téléphone
            </h3>
            <p>
              Les numéros personnels des propriétaires sont enregistrés dans une base privée protégée : ils ne sont jamais affichés au public sur les annonces. Toute demande de visite passe par le coordinateur au{' '}
              <span className="font-mono font-medium text-[#14171A] tabular-nums">
                {COORDINATOR_WHATSAPP_DISPLAY}
              </span>{' '}
              avant la mise en relation directe.
            </p>
          </section>

          <section className="space-y-1.5">
            <h3 className="text-sm font-semibold text-[#14171A]">
              3. Visites et règlement en liquide sur place
            </h3>
            <p>
              L’application ne traite aucun paiement bancaire en ligne : les loyers et frais éventuels sont réglés en liquide sur place uniquement après la visite du logement et l’accord complet entre le locataire et le propriétaire.
            </p>
          </section>

          <section className="space-y-1.5">
            <h3 className="text-sm font-semibold text-[#14171A]">
              4. Sécurité, modification et suppression de vos données
            </h3>
            <p>
              Toutes les communications sont chiffrées en HTTPS. Les propriétaires peuvent retirer leurs annonces à tout moment depuis l’onglet <strong>Mes annonces</strong> de l’espace bailleur. Pour demander la suppression définitive de vos coordonnées ou de votre demande, contactez le responsable sur WhatsApp au{' '}
              <span className="font-mono font-medium text-[#14171A] tabular-nums">
                {COORDINATOR_WHATSAPP_DISPLAY}
              </span>{' '}
              ou par e-mail à <span className="font-mono text-[#14171A]">{ADMIN_EMAIL}</span>.
            </p>
          </section>
        </div>

        <div className="mt-6 pt-4 border-t border-[#E4E7E5] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 bg-[#0F4C3A] text-white text-xs font-medium rounded-lg hover:bg-[#0B3A2C] cursor-pointer"
          >
            Fermer
          </button>
        </div>
      </div>
    </div>
  );
}
