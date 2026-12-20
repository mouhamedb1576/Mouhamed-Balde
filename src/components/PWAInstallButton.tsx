import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  PlusSquare,
  Share,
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
  const [guidePlatform, setGuidePlatform] = useState<'android' | 'ios'>(
    isIOS ? 'ios' : 'android'
  );
  const [copiedUrl, setCopiedUrl] = useState(false);

  const inAppBrowser = useMemo(() => isSocialInAppBrowser(), []);
  const currentUrl =
    typeof window !== 'undefined'
      ? window.location.origin
      : 'https://le-labyrinthe-kolda.vercel.app';

  useEffect(() => {
    if (showGuideModal) {
      setGuidePlatform(isIOS ? 'ios' : 'android');
    }
  }, [showGuideModal, isIOS]);

  // Allow Android Back button to close the guide modal cleanly
  useEffect(() => {
    if (!showGuideModal) return;
    const onBackPress = (event: Event) => {
      event.preventDefault();
      setShowGuideModal(false);
    };
    window.addEventListener('lk-back-press', onBackPress);
    return () => window.removeEventListener('lk-back-press', onBackPress);
  }, [showGuideModal]);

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
    if (isIOS) {
      setGuidePlatform('ios');
      setShowGuideModal(true);
      return;
    }
    if (isInstallable && !isInstalled) {
      const accepted = await install();
      if (!accepted) {
        setGuidePlatform('android');
        setShowGuideModal(true);
      }
      return;
    }
    setGuidePlatform('android');
    setShowGuideModal(true);
  };

  const showDirectApkPrimary = Boolean(APK_DOWNLOAD_URL) && !isIOS && !inAppBrowser;

  const resolvedLabel = isIOS
    ? isInstalled
      ? 'Appli installée sur iPhone · Guide'
      : 'Installer sur iPhone (Safari)'
    : isInstalled
      ? APK_DOWNLOAD_URL
        ? 'Télécharger l’APK Android'
        : 'Application installée · Guide'
      : label ||
        (showDirectApkPrimary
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
          {isIOS ? (
            isInstalled ? (
              <CheckCircle2 className="w-4 h-4 text-[#15803D]" aria-hidden="true" />
            ) : (
              <Share className="w-4 h-4 text-current" aria-hidden="true" />
            )
          ) : isInstalled ? (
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

            {/* Platform Switcher */}
            <div
              role="tablist"
              aria-label="Choisir le téléphone"
              className="grid grid-cols-2 gap-1.5 p-1 bg-[#F1F3F2] rounded-xl border border-[#E4E7E5]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={guidePlatform === 'android'}
                onClick={() => setGuidePlatform('android')}
                className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  guidePlatform === 'android'
                    ? 'bg-white text-[#0F4C3A] shadow-xs'
                    : 'text-[#525C58] hover:text-[#14171A]'
                }`}
              >
                Android (APK)
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={guidePlatform === 'ios'}
                onClick={() => setGuidePlatform('ios')}
                className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  guidePlatform === 'ios'
                    ? 'bg-white text-[#0F4C3A] shadow-xs'
                    : 'text-[#525C58] hover:text-[#14171A]'
                }`}
              >
                iPhone / iPad
              </button>
            </div>

            {isInstalled && (
              <div className="p-3.5 rounded-xl bg-[#0F4C3A]/8 border border-[#0F4C3A]/20 text-xs text-[#14171A] leading-relaxed">
                L’application est déjà installée sur ce téléphone. Pour l’envoyer à un proche, copiez le lien ci-dessous et ouvrez-le dans Chrome ou Safari.
              </div>
            )}

            {inAppBrowser && !isInstalled && (
              <div className="p-3.5 rounded-xl bg-[#FEF3C7] border border-[#F59E0B]/30 text-xs text-[#78350F] leading-relaxed">
                Vous êtes dans un navigateur intégré (WhatsApp, Facebook, TikTok ou Instagram). Pour installer l’application, copiez le lien puis ouvrez-le dans{' '}
                <strong>{guidePlatform === 'ios' ? 'Safari' : 'Google Chrome'}</strong>.
              </div>
            )}

            {guidePlatform === 'ios' ? (
              <div className="space-y-3">
                <div className="p-3 rounded-xl bg-[#F7F8F7] border border-[#E4E7E5] text-xs text-[#525C58] leading-relaxed">
                  Les fichiers <strong>.APK</strong> fonctionnent uniquement sur Android. Sur iPhone, ajoutez gratuitement <strong>Le Labyrinthe Kolda</strong> sur votre écran d’accueil en 3 gestes :
                </div>
                <ol className="space-y-2.5 text-xs sm:text-sm text-[#14171A]">
                  <li className="flex items-start gap-2.5 p-2.5 rounded-xl bg-[#F7F8F7] border border-[#E4E7E5]">
                    <span className="w-6 h-6 rounded-full bg-[#0F4C3A] text-white text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                      1
                    </span>
                    <span className="leading-snug text-[#525C58]">
                      Ouvrez ce site dans <strong className="text-[#14171A]">Safari</strong> sur votre iPhone ou iPad.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5 p-2.5 rounded-xl bg-[#F7F8F7] border border-[#E4E7E5]">
                    <span className="w-6 h-6 rounded-full bg-[#0F4C3A] text-white text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                      2
                    </span>
                    <span className="leading-snug text-[#525C58]">
                      Appuyez sur le bouton <strong className="text-[#14171A]">Partager</strong>{' '}
                      <Share className="inline w-3.5 h-3.5 text-[#0F4C3A] -mt-0.5" aria-hidden="true" /> en bas de Safari.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5 p-2.5 rounded-xl bg-[#F7F8F7] border border-[#E4E7E5]">
                    <span className="w-6 h-6 rounded-full bg-[#0F4C3A] text-white text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                      3
                    </span>
                    <span className="leading-snug text-[#525C58]">
                      Choisissez <strong className="text-[#14171A]">Sur l’écran d’accueil</strong>{' '}
                      <PlusSquare className="inline w-3.5 h-3.5 text-[#0F4C3A] -mt-0.5" aria-hidden="true" /> puis <strong className="text-[#14171A]">Ajouter</strong>.
                    </span>
                  </li>
                </ol>
              </div>
            ) : (
              <div className="space-y-3">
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
              </div>
            )}

            {/* 1-tap Copy Link */}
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
                    <span>
                      {guidePlatform === 'ios'
                        ? 'Copier le lien pour Safari'
                        : 'Copier le lien pour Chrome'}
                    </span>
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
