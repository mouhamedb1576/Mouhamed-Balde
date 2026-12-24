import { PlusSquare, Share } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { SocialShareStrip } from './SocialShareStrip';

interface ShareAppSectionProps {
  appUrl: string;
  availableCount: number;
}

export function ShareAppSection({ appUrl, availableCount }: ShareAppSectionProps) {
  const { isIOS } = usePWAInstall();

  return (
    <section id="partager" className="py-10 sm:py-14 bg-lk-canvas">
      <div className="max-w-6xl mx-auto px-5 sm:px-6 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-6 space-y-5">
          <div className="flex items-center gap-4">
            <img
              src="/logo-labyrinthe-kolda.png"
              alt="Logo Le Labyrinthe Kolda"
              referrerPolicy="no-referrer"
              className="w-16 h-16 rounded-full border-2 border-lk-accent-line/35 bg-[#F4EED6] object-cover shrink-0 shadow-sm"
            />
            <div>
              <p className="text-xs font-medium text-lk-accent">
                Application mobile & Partage
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-semibold text-lk-ink tracking-[-0.02em]">
                Emportez <em className="italic font-medium text-lk-accent">Le Labyrinthe Kolda</em>
              </h2>
            </div>
          </div>

          <p className="text-sm text-lk-ink-muted leading-relaxed max-w-xl">
            Installez l’application directement sur votre téléphone Android ou iPhone, et partagez le lien sur WhatsApp, Facebook, TikTok et Instagram.
          </p>

          {/* Dedicated iPhone / iPad Apple-Styled Explanation Card */}
          <div
            className={`relative overflow-hidden rounded-2xl p-5 sm:p-6 bg-gradient-to-br from-[#1C1C1E] via-[#252529] to-[#0D0D0F] text-white border shadow-[0_18px_42px_rgba(0,0,0,0.22)] space-y-4 ${
              isIOS ? 'border-[#0A84FF]/70 ring-1 ring-[#0A84FF]/35' : 'border-white/15'
            }`}
          >
            {/* Subtle Apple Ambient Glow & Translucent Watermark */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-12 -right-10 w-44 h-44 rounded-full bg-white/[0.08] blur-2xl"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-14 -left-10 w-40 h-40 rounded-full bg-[#0A84FF]/[0.14] blur-2xl"
            />
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="currentColor"
              className="pointer-events-none absolute -right-5 -bottom-6 w-40 h-40 text-white/[0.07]"
            >
              <path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M15.97 6.33c.64-.78 1.08-1.86.96-2.94-.93.04-2.06.62-2.72 1.4-.59.68-1.11 1.79-.97 2.84 1.04.08 2.09-.52 2.73-1.3" />
            </svg>

            <div className="relative z-10 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-10 h-10 rounded-xl bg-white/12 border border-white/20 backdrop-blur-sm text-white flex items-center justify-center shrink-0 shadow-inner">
                  <svg
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    aria-hidden="true"
                    className="w-5 h-5"
                  >
                    <path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M15.97 6.33c.64-.78 1.08-1.86.96-2.94-.93.04-2.06.62-2.72 1.4-.59.68-1.11 1.79-.97 2.84 1.04.08 2.09-.52 2.73-1.3" />
                  </svg>
                </span>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-[15px] font-semibold text-white tracking-[-0.01em]">
                    Installation gratuite sur iPhone & iPad
                  </h3>
                  <p className="text-[11px] text-white/70">
                    Directement via Safari · Sans APK ni App Store
                  </p>
                </div>
              </div>
              {isIOS && (
                <span className="px-2.5 py-1 rounded-full bg-[#0A84FF] text-white text-[10px] font-semibold shrink-0 shadow-sm">
                  Votre appareil
                </span>
              )}
            </div>

            <ol className="relative z-10 space-y-2.5 text-xs sm:text-[13px]">
              <li className="flex items-center gap-3 p-2.5 rounded-xl bg-white/[0.07] border border-white/12 backdrop-blur-sm">
                <span className="w-6 h-6 rounded-full bg-white text-[#1C1C1E] text-[11px] font-bold flex items-center justify-center shrink-0">
                  1
                </span>
                <span className="text-white/85 leading-snug">
                  Ouvrez le lien dans <strong className="text-white">Safari</strong> sur votre iPhone.
                </span>
              </li>
              <li className="flex items-center gap-3 p-2.5 rounded-xl bg-white/[0.07] border border-white/12 backdrop-blur-sm">
                <span className="w-6 h-6 rounded-full bg-white text-[#1C1C1E] text-[11px] font-bold flex items-center justify-center shrink-0">
                  2
                </span>
                <span className="text-white/85 leading-snug">
                  Appuyez sur <strong className="text-white">Partager</strong>{' '}
                  <Share
                    className="inline w-3.5 h-3.5 text-[#64D2FF] -mt-0.5"
                    aria-hidden="true"
                  />{' '}
                  en bas de l’écran.
                </span>
              </li>
              <li className="flex items-center gap-3 p-2.5 rounded-xl bg-white/[0.07] border border-white/12 backdrop-blur-sm">
                <span className="w-6 h-6 rounded-full bg-white text-[#1C1C1E] text-[11px] font-bold flex items-center justify-center shrink-0">
                  3
                </span>
                <span className="text-white/85 leading-snug">
                  Touchez <strong className="text-white">Sur l’écran d’accueil</strong>{' '}
                  <PlusSquare
                    className="inline w-3.5 h-3.5 text-[#64D2FF] -mt-0.5"
                    aria-hidden="true"
                  />{' '}
                  puis <strong className="text-white">Ajouter</strong>.
                </span>
              </li>
            </ol>

            <div className="relative z-10 pt-1 flex items-center justify-between gap-2 text-[11px] text-white/60">
              <span>Accès plein écran instantané</span>
              <span className="font-medium text-white/80">100 % gratuit</span>
            </div>
          </div>
        </div>

        <div className="lg:col-span-6 bg-lk-surface border border-lk-border rounded-2xl p-5 sm:p-6 shadow-[0_12px_32px_rgba(0,0,0,0.4)]">
          <SocialShareStrip
            appUrl={appUrl}
            availableCount={availableCount}
            variant="card"
            showLogoDownload
          />
        </div>
      </div>
    </section>
  );
}
