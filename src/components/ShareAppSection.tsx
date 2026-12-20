import { PlusSquare, Share, Smartphone } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { SocialShareStrip } from './SocialShareStrip';

interface ShareAppSectionProps {
  appUrl: string;
  availableCount: number;
}

export function ShareAppSection({ appUrl, availableCount }: ShareAppSectionProps) {
  const { isIOS } = usePWAInstall();

  return (
    <section id="partager" className="py-10 sm:py-14 bg-[#F7F8F7]">
      <div className="max-w-6xl mx-auto px-5 sm:px-6 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-6 space-y-5">
          <div className="flex items-center gap-4">
            <img
              src="/logo-labyrinthe-kolda.png"
              alt="Logo Le Labyrinthe Kolda"
              referrerPolicy="no-referrer"
              className="w-16 h-16 rounded-full border-2 border-[#0F4C3A]/20 bg-[#F4EED6] object-cover shrink-0 shadow-sm"
            />
            <div>
              <p className="text-xs font-medium text-[#0F4C3A]">
                Application mobile & Partage
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#14171A] tracking-[-0.02em]">
                Emportez <em className="italic font-medium text-[#0F4C3A]">Le Labyrinthe Kolda</em>
              </h2>
            </div>
          </div>

          <p className="text-sm text-[#525C58] leading-relaxed max-w-xl">
            Installez l’application directement sur votre téléphone Android ou iPhone, et partagez le lien sur WhatsApp, Facebook, TikTok et Instagram.
          </p>

          {/* Dedicated iPhone / iPad Visual Guide Card (auto-highlighted on iPhone) */}
          <div
            className={`rounded-2xl p-4 sm:p-5 border space-y-3 ${
              isIOS
                ? 'bg-[#ECFDF5] border-[#0F4C3A]/40 shadow-sm'
                : 'bg-white border-[#E4E7E5]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2">
                <span className="w-8 h-8 rounded-xl bg-[#0F4C3A]/10 text-[#0F4C3A] flex items-center justify-center shrink-0">
                  <Smartphone className="w-4 h-4" aria-hidden="true" />
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-[#14171A]">
                    Installation gratuite sur iPhone & iPad
                  </h3>
                  <p className="text-[11px] text-[#525C58]">
                    Pas besoin d’APK (réservé à Android)
                  </p>
                </div>
              </div>
              {isIOS && (
                <span className="px-2 py-0.5 rounded-full bg-[#0F4C3A] text-white text-[10px] font-semibold shrink-0">
                  Votre appareil
                </span>
              )}
            </div>

            <ol className="space-y-2 text-xs text-[#525C58]">
              <li className="flex items-center gap-2.5">
                <span className="w-5 h-5 rounded-full bg-[#0F4C3A] text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                  1
                </span>
                <span>
                  Ouvrez le lien dans <strong className="text-[#14171A]">Safari</strong>.
                </span>
              </li>
              <li className="flex items-center gap-2.5">
                <span className="w-5 h-5 rounded-full bg-[#0F4C3A] text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                  2
                </span>
                <span>
                  Appuyez sur <strong className="text-[#14171A]">Partager</strong>{' '}
                  <Share className="inline w-3.5 h-3.5 text-[#0F4C3A] -mt-0.5" aria-hidden="true" /> en bas de l’écran.
                </span>
              </li>
              <li className="flex items-center gap-2.5">
                <span className="w-5 h-5 rounded-full bg-[#0F4C3A] text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                  3
                </span>
                <span>
                  Touchez <strong className="text-[#14171A]">Sur l’écran d’accueil</strong>{' '}
                  <PlusSquare className="inline w-3.5 h-3.5 text-[#0F4C3A] -mt-0.5" aria-hidden="true" /> puis <strong className="text-[#14171A]">Ajouter</strong>.
                </span>
              </li>
            </ol>
          </div>
        </div>

        <div className="lg:col-span-6 bg-white border border-[#E4E7E5] rounded-2xl p-5 sm:p-6">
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
