import { SocialShareStrip } from './SocialShareStrip';

interface ShareAppSectionProps {
  appUrl: string;
  availableCount: number;
}

export function ShareAppSection({ appUrl, availableCount }: ShareAppSectionProps) {
  return (
    <section id="partager" className="py-10 sm:py-14 bg-[#F7F8F7]">
      <div className="max-w-6xl mx-auto px-5 sm:px-6 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        <div className="lg:col-span-6 space-y-4">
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
