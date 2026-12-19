import { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'primary' | 'secondary';
  showFallbackTrigger?: boolean;
  label?: string;
}

export function PWAInstallButton({
  variant = 'secondary',
  showFallbackTrigger = false,
  label,
}: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

  if (isInstalled) {
    return null;
  }

  const buttonClasses =
    variant === 'primary'
      ? 'inline-flex items-center justify-center gap-2 px-5 py-3 bg-[#0F4C3A] text-white text-sm font-medium rounded-lg hover:bg-[#0B3A2C] transition-colors whitespace-nowrap shrink-0 cursor-pointer'
      : 'inline-flex items-center justify-center gap-2 px-4 py-3 bg-white border border-[#E4E7E5] text-[#14171A] text-sm font-medium rounded-lg hover:bg-[#F1F3F2] transition-colors whitespace-nowrap shrink-0 cursor-pointer';

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuideModal(true);
  };

  if (!isInstallable && !isIOS && !showFallbackTrigger) {
    return null;
  }

  const resolvedLabel =
    label ||
    (isInstallable
      ? 'Télécharger sur votre téléphone'
      : isIOS
      ? 'Installer sur iPhone'
      : 'Télécharger sur votre téléphone');

  return (
    <>
      <button type="button" onClick={handleClick} className={buttonClasses}>
        {isInstallable ? (
          <Download className="w-4 h-4 text-current" aria-hidden="true" />
        ) : (
          <Smartphone className="w-4 h-4 text-current" aria-hidden="true" />
        )}
        <span>{resolvedLabel}</span>
      </button>

      {showGuideModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#14171A]/50 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-guide-title"
          onClick={() => setShowGuideModal(false)}
        >
          <div
            className="bg-white border border-[#E4E7E5] rounded-xl max-w-md w-full p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 id="pwa-guide-title" className="font-display text-lg font-semibold text-[#14171A]">
                Installer Le Labyrinthe Kolda sur téléphone
              </h3>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="p-1.5 text-[#525C58] hover:text-[#14171A] rounded-lg hover:bg-[#F1F3F2] cursor-pointer"
                aria-label="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-2 text-sm text-[#525C58] list-decimal pl-5 leading-relaxed">
                <li>
                  Ouvrez ce site dans <strong>Safari</strong> sur votre iPhone ou iPad.
                </li>
                <li>
                  Appuyez sur le bouton <strong>Partager</strong> (carré avec une flèche vers le haut).
                </li>
                <li>
                  Faites défiler et appuyez sur <strong>Sur l’écran d’accueil</strong> puis sur <strong>Ajouter</strong>.
                </li>
              </ol>
            ) : (
              <ol className="space-y-2 text-sm text-[#525C58] list-decimal pl-5 leading-relaxed">
                <li>
                  Ouvrez le lien public du site dans <strong>Google Chrome</strong> (hors aperçu intégré).
                </li>
                <li>
                  Appuyez sur le menu <strong>⋮</strong> en haut à droite du navigateur.
                </li>
                <li>
                  Sélectionnez <strong>Installer l’application</strong> ou <strong>Ajouter à l’écran d’accueil</strong> pour l’utiliser comme une application mobile.
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuideModal(false)}
              className="w-full py-2.5 bg-[#0F4C3A] text-white text-xs font-medium rounded-lg hover:bg-[#0B3A2C] cursor-pointer"
            >
              Compris
            </button>
          </div>
        </div>
      )}
    </>
  );
}
