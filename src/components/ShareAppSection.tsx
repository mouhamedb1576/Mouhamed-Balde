import { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  MessageCircle,
  Share2,
} from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';
import {
  buildAppPromoShareText,
  buildCatalogShareUrl,
  buildFacebookShareUrl,
} from '../utils/whatsapp';

interface ShareAppSectionProps {
  appUrl: string;
  availableCount: number;
}

export function ShareAppSection({ appUrl, availableCount }: ShareAppSectionProps) {
  const [copiedLink, setCopiedLink] = useState(false);
  const [socialNotice, setSocialNotice] = useState<{
    network: 'TikTok' | 'Instagram';
    url: string;
  } | null>(null);

  const whatsappUrl = buildCatalogShareUrl(appUrl, availableCount);
  const facebookUrl = buildFacebookShareUrl(appUrl, availableCount);
  const promoText = buildAppPromoShareText(appUrl, availableCount);

  const handleCopyAppLink = async () => {
    try {
      await navigator.clipboard.writeText(appUrl);
      setCopiedLink(true);
      setSocialNotice(null);
      setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      setCopiedLink(false);
    }
  };

  const handleSocialShare = async (
    network: 'TikTok' | 'Instagram',
    url: string
  ) => {
    try {
      await navigator.clipboard.writeText(promoText);
    } catch {
      // Clipboard may be restricted on some webviews; continue to share sheet if supported
    }

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'Le Labyrinthe Kolda',
          text: promoText,
          url: appUrl,
        });
        return;
      } catch {
        // User cancelled or Web Share not permitted — fall back to inline confirmation
      }
    }

    setSocialNotice({ network, url });
  };

  return (
    <section id="partager" className="py-14 border-t border-[#E4E7E5] bg-[#F7F8F7]">
      <div className="max-w-6xl mx-auto px-5 sm:px-6 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        {/* Left: Install on phone + utility downloads */}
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
            Téléchargez l’application directement sur votre téléphone Android ou iPhone, ou partagez le lien de l’application avec vos proches sur WhatsApp, Facebook, TikTok et Instagram.
          </p>

          <div className="flex flex-wrap items-center gap-3">
            <PWAInstallButton
              variant="primary"
              showFallbackTrigger
              label="Télécharger sur votre téléphone"
            />
            <button
              type="button"
              onClick={handleCopyAppLink}
              className="inline-flex items-center gap-2 px-4 py-3 bg-white border border-[#E4E7E5] text-[#14171A] text-sm font-medium rounded-lg hover:bg-[#F1F3F2] transition-colors cursor-pointer whitespace-nowrap"
            >
              {copiedLink ? (
                <>
                  <Check className="w-4 h-4 text-[#0F4C3A]" aria-hidden="true" />
                  <span>Lien copié</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4 text-[#525C58]" aria-hidden="true" />
                  <span>Copier le lien</span>
                </>
              )}
            </button>
            <a
              href="/logo-labyrinthe-kolda.png"
              download="logo-le-labyrinthe-kolda.png"
              className="inline-flex items-center gap-2 px-4 py-3 bg-white border border-[#E4E7E5] text-[#14171A] text-sm font-medium rounded-lg hover:bg-[#F1F3F2] transition-colors whitespace-nowrap"
            >
              <Download className="w-4 h-4 text-[#0F4C3A]" aria-hidden="true" />
              <span>Télécharger le logo</span>
            </a>
          </div>
        </div>

        {/* Right: Share App / APK across WhatsApp, Facebook, TikTok, Instagram */}
        <div className="lg:col-span-6 bg-white border border-[#E4E7E5] rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#14171A]">
            <Share2 className="w-4 h-4 text-[#0F4C3A]" aria-hidden="true" />
            <span>Partager l’application / APK</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* WhatsApp */}
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2.5 px-4 py-3 bg-[#15803D] text-white text-sm font-medium rounded-xl hover:bg-[#116430] transition-colors"
            >
              <MessageCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>WhatsApp</span>
            </a>

            {/* Facebook */}
            <a
              href={facebookUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2.5 px-4 py-3 bg-[#1877F2] text-white text-sm font-medium rounded-xl hover:bg-[#1464CC] transition-colors"
            >
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M22 12.06C22 6.5 17.52 2 12 2S2 6.5 2 12.06c0 5.02 3.66 9.18 8.44 9.94v-7.03H7.9v-2.91h2.54V9.84c0-2.52 1.49-3.91 3.77-3.91 1.09 0 2.24.2 2.24.2v2.47h-1.26c-1.24 0-1.63.78-1.63 1.57v1.89h2.78l-.44 2.91h-2.34V22c4.78-.76 8.44-4.92 8.44-9.94Z" />
              </svg>
              <span>Facebook</span>
            </a>

            {/* TikTok */}
            <button
              type="button"
              onClick={() => handleSocialShare('TikTok', 'https://www.tiktok.com/')}
              className="inline-flex items-center justify-center gap-2.5 px-4 py-3 bg-[#14171A] text-white text-sm font-medium rounded-xl hover:bg-[#2A3036] transition-colors cursor-pointer"
            >
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5 20.1a6.34 6.34 0 0 0 10.86-4.43V8.69a8.16 8.16 0 0 0 4.77 1.52V6.79a4.85 4.85 0 0 1-1.04-.1Z" />
              </svg>
              <span>TikTok</span>
            </button>

            {/* Instagram */}
            <button
              type="button"
              onClick={() => handleSocialShare('Instagram', 'https://www.instagram.com/')}
              className="inline-flex items-center justify-center gap-2.5 px-4 py-3 bg-gradient-to-r from-[#833AB4] via-[#E1306C] to-[#F77737] text-white text-sm font-medium rounded-xl hover:opacity-95 transition-opacity cursor-pointer"
            >
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
                <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
                <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" />
              </svg>
              <span>Instagram</span>
            </button>
          </div>

          {socialNotice && (
            <div
              role="status"
              className="p-3.5 rounded-xl bg-[#0F4C3A]/6 border border-[#0F4C3A]/20 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-[#14171A]"
            >
              <span>
                Texte et lien de l’application copiés ! Collez-les dans votre story, bio ou message <strong>{socialNotice.network}</strong>.
              </span>
              <a
                href={socialNotice.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-[#0F4C3A] hover:underline whitespace-nowrap shrink-0"
              >
                <span>Ouvrir {socialNotice.network}</span>
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
            </div>
          )}

          <p className="text-[11px] text-[#525C58] leading-relaxed">
            Sur téléphone, TikTok et Instagram ouvrent directement le menu de partage ou copient le lien prêt à coller.
          </p>
        </div>
      </div>
    </section>
  );
}
