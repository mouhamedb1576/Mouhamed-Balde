import { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Smartphone,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'primary' | 'secondary';
  showFallbackTrigger?: boolean;
  label?: string;
}

const DEFAULT_APK_DOWNLOAD_URL =
  'https://drive.usercontent.google.com/download?id=1EBBTqSWl842PRn2ecz1kLvXttKldI7j8&export=download&confirm=t';
const RAW_APK_URL = (import.meta.env.VITE_APK_DOWNLOAD_URL as string | undefined)?.trim() || '';
const APK_DOWNLOAD_URL = /^https:\/\//i.test(RAW_APK_URL)
  ? RAW_APK_URL
  : DEFAULT_APK_DOWNLOAD_URL;

function isSocialInAppBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /FBAN|FBAV|Instagram|TikTok|BytedanceWebview|musical_ly|WhatsApp|Snapchat|Line\//i.test(
    ua
  );
}

export function PWAInstallButton({
  variant = 'secondary',
  showFallbackTrigger = false,
  label,
}: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const inAppBrowser = useMemo(() => isSocialInAppBrowser(), []);
  const currentUrl =
    typeof window !== 'undefined'
      ? window.location.origin
      : 'https://le-labyrinthe-kolda.vercel.app';

  // Only hide completely when already installed AND caller did not request a persistent trigger
  if (isInstalled && !showFallbackTrigger && !APK_DOWNLOAD_URL) {
    return null;
  }

  if (!isInstallable && !isIOS && !showFallbackTrigger && !APK_DOWNLOAD_URL) {
    return null;
  }

  const buttonClasses =
    variant === 'primary'
      ? 'inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 bg-[#0F4C3A] text-white text-sm font-medium rounded-xl hover:bg-[#0B3A2C] transition-colors whitespace-nowrap shrink-0 cursor-pointer'
      : 'inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 bg-white border border-[#E4E7E5] text-[#14171A] text-sm font-medium rounded-xl hover:bg-[#F1F3F2] transition-colors whitespace-nowrap shrink-0 cursor-pointer';

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(currentUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2400);
    } catch {
      setCopiedUrl(false);
    }
  };

  const handleClick = async () => {
    // If direct PWA install prompt is ready (and not inside an already installed shell), trigger it
    if (isInstallable && !isInstalled) {
      const accepted = await install();
      if (!accepted) {
        setShowGuideModal(true);
      }
      return;
    }
    setShowGuideModal(true);
  };

  const showDirectApkPrimary = Boolean(APK_DOWNLOAD_URL) && !isIOS && !inAppBrowser;

  const resolvedLabel = isInstalled
    ? APK_DOWNLOAD_URL
      ? 'Télécharger l’APK Android'
      : 'Application installée · Guide'
    : label ||
      (isIOS
        ? 'Installer sur iPhone'
        : showDirectApkPrimary
        ? 'Télécharger sur votre téléphone (APK)'
        : 'Télécharger sur votre téléphone');

  return (
    <>
      {showDirectApkPrimary ? (
        <a
          href={APK_DOWNLOAD_URL}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonClasses}
        >
          <Download className="w-4 h-4 text-current" aria-hidden="true" />
          <span>{label || 'Télécharger l’APK Android (4,8 Mo)'}</span>
        </a>
      ) : (
        <button type="button" onClick={handleClick} className={buttonClasses}>
          {isInstalled ? (
            APK_DOWNLOAD_URL ? (
              <Download className="w-4 h-4 text-current" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-[#15803D]" aria-hidden="true" />
            )
          ) : isInstallable ? (
            <Download className="w-4 h-4 text-current" aria-hidden="true" />
          ) : (
            <Smartphone className="w-4 h-4 text-current" aria-hidden="true" />
          )}
          <span>{resolvedLabel}</span>
        </button>
      )}

      {showGuideModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#14171A]/55 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-guide-title"
          onClick={() => setShowGuideModal(false)}
        >
          <div
            className="bg-white border border-[#E4E7E5] rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3
                  id="pwa-guide-title"
                  className="font-display text-lg font-semibold text-[#14171A] leading-snug"
                >
                  Installer Le Labyrinthe Kolda
                </h3>
                <p className="mt-0.5 text-xs text-[#525C58]">
                  Accès plein écran rapide sur Android et iPhone.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="min-w-[38px] min-h-[38px] flex items-center justify-center text-[#525C58] hover:text-[#14171A] rounded-lg hover:bg-[#F1F3F2] cursor-pointer shrink-0"
                aria-label="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isInstalled && (
              <div className="p-3.5 rounded-xl bg-[#0F4C3A]/8 border border-[#0F4C3A]/20 text-xs text-[#14171A] leading-relaxed">
                L’application est déjà installée sur ce téléphone. Pour l’envoyer à un proche, copiez le lien ci-dessous et ouvrez-le dans Chrome ou Safari.
              </div>
            )}

            {inAppBrowser && !isInstalled && (
              <div className="p-3.5 rounded-xl bg-[#FEF3C7] border border-[#F59E0B]/30 text-xs text-[#78350F] leading-relaxed">
                Vous êtes dans un navigateur intégré (WhatsApp, Facebook, TikTok ou Instagram). Pour installer l’application, copiez le lien puis ouvrez-le dans <strong>Google Chrome</strong> ou <strong>Safari</strong>.
              </div>
            )}

            {APK_DOWNLOAD_URL && (
              <a
                href={APK_DOWNLOAD_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#0F4C3A] hover:bg-[#0B3A2C] text-white text-xs font-semibold rounded-xl transition-colors"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                <span>Télécharger le fichier APK Android</span>
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
            )}

            {isIOS ? (
              <ol className="space-y-2 text-xs sm:text-sm text-[#525C58] list-decimal pl-5 leading-relaxed">
                <li>
                  Ouvrez ce lien dans <strong>Safari</strong> sur votre iPhone ou iPad.
                </li>
                <li>
                  Appuyez sur <strong>Partager</strong> (carré avec flèche vers le haut).
                </li>
                <li>
                  Choisissez <strong>Sur l’écran d’accueil</strong> puis <strong>Ajouter</strong>.
                </li>
              </ol>
            ) : (
              <ol className="space-y-2 text-xs sm:text-sm text-[#525C58] list-decimal pl-5 leading-relaxed">
                <li>
                  Ouvrez le lien dans <strong>Google Chrome</strong> sur Android.
                </li>
                <li>
                  Appuyez sur le menu <strong>⋮</strong> en haut à droite.
                </li>
                <li>
                  Touchez <strong>Installer l’application</strong> ou <strong>Ajouter à l’écran d’accueil</strong>.
                </li>
              </ol>
            )}

            {/* 1-tap Copy Link for Chrome / Friends */}
            <div className="pt-2 border-t border-[#E4E7E5] flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyUrl}
                className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-2 px-3 py-2 bg-[#F1F3F2] hover:bg-[#E4E7E5] text-[#14171A] text-xs font-semibold rounded-xl transition-colors cursor-pointer"
              >
                {copiedUrl ? (
                  <>
                    <Check className="w-4 h-4 text-[#15803D]" aria-hidden="true" />
                    <span>Lien copié !</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4 text-[#0F4C3A]" aria-hidden="true" />
                    <span>Copier le lien pour Chrome</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="min-h-[42px] px-4 py-2 bg-[#0F4C3A] text-white text-xs font-semibold rounded-xl hover:bg-[#0B3A2C] cursor-pointer"
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
