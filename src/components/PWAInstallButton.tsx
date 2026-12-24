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
  variant?: 'primary' | 'secondary' | 'apple';
  showFallbackTrigger?: boolean;
  label?: string;
  defaultPlatform?: 'android' | 'ios';
  forceGuideModal?: boolean;
  className?: string;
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
  defaultPlatform,
  forceGuideModal = false,
  className = '',
}: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [guidePlatform, setGuidePlatform] = useState<'android' | 'ios'>(
    defaultPlatform ?? (isIOS ? 'ios' : 'android')
  );
  const [copiedUrl, setCopiedUrl] = useState(false);

  const inAppBrowser = useMemo(() => isSocialInAppBrowser(), []);
  const currentUrl =
    typeof window !== 'undefined'
      ? window.location.origin
      : 'https://le-labyrinthe-kolda.vercel.app';

  useEffect(() => {
    if (showGuideModal) {
      setGuidePlatform(defaultPlatform ?? (isIOS ? 'ios' : 'android'));
    }
  }, [showGuideModal, isIOS, defaultPlatform]);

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

  const baseButtonClasses =
    variant === 'apple'
      ? 'inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 bg-gradient-to-br from-[#1C1C1E] via-[#2C2C2E] to-[#111113] text-white border border-white/15 text-xs font-semibold rounded-xl hover:brightness-110 transition-all whitespace-nowrap shrink-0 cursor-pointer shadow-sm'
      : variant === 'primary'
        ? 'inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 bg-lk-primary text-white text-sm font-medium rounded-xl hover:bg-lk-primary-hover border border-lk-accent-line/25 transition-colors whitespace-nowrap shrink-0 cursor-pointer'
        : 'inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 bg-lk-surface-soft border border-lk-border text-lk-ink text-sm font-medium rounded-xl hover:bg-lk-track transition-colors whitespace-nowrap shrink-0 cursor-pointer';
  const buttonClasses = className ? `${baseButtonClasses} ${className}` : baseButtonClasses;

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
    if (forceGuideModal) {
      setGuidePlatform(defaultPlatform ?? (isIOS ? 'ios' : 'android'));
      setShowGuideModal(true);
      return;
    }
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

  const showDirectApkPrimary =
    !forceGuideModal && Boolean(APK_DOWNLOAD_URL) && !isIOS && !inAppBrowser;

  const resolvedLabel =
    label ||
    (defaultPlatform === 'ios'
      ? 'Installer sur iPhone (Safari)'
      : isIOS
        ? isInstalled
          ? 'Appli installée sur iPhone · Guide'
          : 'Installer sur iPhone (Safari)'
        : isInstalled
          ? APK_DOWNLOAD_URL
            ? 'Télécharger l’APK Android'
            : 'Application installée · Guide'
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
          {variant === 'apple' || defaultPlatform === 'ios' ? (
            <svg
              viewBox="0 0 24 24"
              fill="currentColor"
              aria-hidden="true"
              className="w-4 h-4 shrink-0"
            >
              <path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M15.97 6.33c.64-.78 1.08-1.86.96-2.94-.93.04-2.06.62-2.72 1.4-.59.68-1.11 1.79-.97 2.84 1.04.08 2.09-.52 2.73-1.3" />
            </svg>
          ) : isIOS ? (
            isInstalled ? (
              <CheckCircle2 className="w-4 h-4 text-lk-accent" aria-hidden="true" />
            ) : (
              <Share className="w-4 h-4 text-current" aria-hidden="true" />
            )
          ) : isInstalled ? (
            APK_DOWNLOAD_URL ? (
              <Download className="w-4 h-4 text-current" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-lk-accent" aria-hidden="true" />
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
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-guide-title"
          onClick={() => setShowGuideModal(false)}
        >
          <div
            className="bg-lk-surface border border-lk-border rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3
                  id="pwa-guide-title"
                  className="font-display text-lg font-semibold text-lk-ink leading-snug"
                >
                  Installer Le Labyrinthe Kolda
                </h3>
                <p className="mt-0.5 text-xs text-lk-ink-muted">
                  Accès plein écran rapide sur Android et iPhone.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="min-w-[38px] min-h-[38px] flex items-center justify-center text-lk-ink-muted hover:text-lk-ink rounded-lg hover:bg-lk-track cursor-pointer shrink-0"
                aria-label="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Platform Switcher */}
            <div
              role="tablist"
              aria-label="Choisir le téléphone"
              className="grid grid-cols-2 gap-1.5 p-1 bg-lk-track rounded-xl border border-lk-border"
            >
              <button
                type="button"
                role="tab"
                aria-selected={guidePlatform === 'android'}
                onClick={() => setGuidePlatform('android')}
                className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  guidePlatform === 'android'
                    ? 'bg-lk-surface text-lk-accent shadow-xs'
                    : 'text-lk-ink-muted hover:text-lk-ink'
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
                    ? 'bg-lk-surface text-lk-accent shadow-xs'
                    : 'text-lk-ink-muted hover:text-lk-ink'
                }`}
              >
                iPhone / iPad
              </button>
            </div>

            {isInstalled && (
              <div className="p-3.5 rounded-xl bg-lk-accent-tint/12 border border-lk-accent-line/25 text-xs text-lk-ink leading-relaxed">
                L’application est déjà installée sur ce téléphone. Pour l’envoyer à un proche, copiez le lien ci-dessous et ouvrez-le dans Chrome ou Safari.
              </div>
            )}

            {inAppBrowser && !isInstalled && (
              <div className="p-3.5 rounded-xl bg-lk-warn-bg/80 border border-lk-warn-border/35 text-xs text-lk-warn-text leading-relaxed">
                Vous êtes dans un navigateur intégré (WhatsApp, Facebook, TikTok ou Instagram). Pour installer l’application, copiez le lien puis ouvrez-le dans{' '}
                <strong>{guidePlatform === 'ios' ? 'Safari' : 'Google Chrome'}</strong>.
              </div>
            )}

            {guidePlatform === 'ios' ? (
              <div className="relative overflow-hidden rounded-2xl p-4 sm:p-5 bg-gradient-to-br from-[#1C1C1E] via-[#252529] to-[#0D0D0F] text-white border border-white/15 shadow-lg space-y-3">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-10 -right-8 w-36 h-36 rounded-full bg-white/[0.08] blur-2xl"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -bottom-10 -left-8 w-32 h-32 rounded-full bg-[#0A84FF]/[0.15] blur-2xl"
                />
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  className="pointer-events-none absolute -right-4 -bottom-5 w-32 h-32 text-white/[0.07]"
                >
                  <path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M15.97 6.33c.64-.78 1.08-1.86.96-2.94-.93.04-2.06.62-2.72 1.4-.59.68-1.11 1.79-.97 2.84 1.04.08 2.09-.52 2.73-1.3" />
                </svg>

                <div className="relative z-10 flex items-center gap-2.5">
                  <span className="w-8 h-8 rounded-lg bg-white/12 border border-white/20 flex items-center justify-center shrink-0">
                    <svg
                      viewBox="0 0 24 24"
                      fill="currentColor"
                      aria-hidden="true"
                      className="w-4 h-4 text-white"
                    >
                      <path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M15.97 6.33c.64-.78 1.08-1.86.96-2.94-.93.04-2.06.62-2.72 1.4-.59.68-1.11 1.79-.97 2.84 1.04.08 2.09-.52 2.73-1.3" />
                    </svg>
                  </span>
                  <p className="text-xs text-white/80 leading-snug">
                    Les fichiers <strong className="text-white">.APK</strong> sont réservés à Android. Installez gratuitement sur iPhone via <strong className="text-white">Safari</strong> :
                  </p>
                </div>

                <ol className="relative z-10 space-y-2 text-xs">
                  <li className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white/[0.07] border border-white/12 backdrop-blur-sm">
                    <span className="w-5 h-5 rounded-full bg-white text-[#1C1C1E] text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                      1
                    </span>
                    <span className="leading-snug text-white/85">
                      Ouvrez ce site dans <strong className="text-white">Safari</strong> sur votre iPhone ou iPad.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white/[0.07] border border-white/12 backdrop-blur-sm">
                    <span className="w-5 h-5 rounded-full bg-white text-[#1C1C1E] text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                      2
                    </span>
                    <span className="leading-snug text-white/85">
                      Appuyez sur le bouton <strong className="text-white">Partager</strong>{' '}
                      <Share className="inline w-3.5 h-3.5 text-[#64D2FF] -mt-0.5" aria-hidden="true" /> en bas de Safari.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white/[0.07] border border-white/12 backdrop-blur-sm">
                    <span className="w-5 h-5 rounded-full bg-white text-[#1C1C1E] text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                      3
                    </span>
                    <span className="leading-snug text-white/85">
                      Choisissez <strong className="text-white">Sur l’écran d’accueil</strong>{' '}
                      <PlusSquare className="inline w-3.5 h-3.5 text-[#64D2FF] -mt-0.5" aria-hidden="true" /> puis <strong className="text-white">Ajouter</strong>.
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
                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-lk-primary hover:bg-lk-primary-hover border border-lk-accent-line/25 text-white text-xs font-semibold rounded-xl transition-colors"
                  >
                    <Download className="w-4 h-4" aria-hidden="true" />
                    <span>Télécharger le fichier APK Android</span>
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                )}
                <ol className="space-y-2 text-xs sm:text-sm text-lk-ink-muted list-decimal pl-5 leading-relaxed">
                  <li>
                    Ouvrez le lien dans <strong className="text-lk-ink">Google Chrome</strong> sur Android.
                  </li>
                  <li>
                    Appuyez sur le menu <strong className="text-lk-ink">⋮</strong> en haut à droite.
                  </li>
                  <li>
                    Touchez <strong className="text-lk-ink">Installer l’application</strong> ou <strong className="text-lk-ink">Ajouter à l’écran d’accueil</strong>.
                  </li>
                </ol>
              </div>
            )}

            {/* 1-tap Copy Link */}
            <div className="pt-2 border-t border-lk-border flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyUrl}
                className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-2 px-3 py-2 bg-lk-track hover:bg-lk-border text-lk-ink text-xs font-semibold rounded-xl transition-colors cursor-pointer"
              >
                {copiedUrl ? (
                  <>
                    <Check className="w-4 h-4 text-lk-ok" aria-hidden="true" />
                    <span>Lien copié !</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4 text-lk-accent" aria-hidden="true" />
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
                className="min-h-[42px] px-4 py-2 bg-lk-primary text-white text-xs font-semibold rounded-xl hover:bg-lk-primary-hover border border-lk-accent-line/25 cursor-pointer"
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
