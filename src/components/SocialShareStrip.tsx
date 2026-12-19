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
  copyTextToClipboard,
  resolvePublicShareUrl,
} from '../utils/whatsapp';

interface SocialShareStripProps {
  appUrl: string;
  availableCount: number;
  variant?: 'card' | 'dark';
  showLogoDownload?: boolean;
}

export function SocialShareStrip({
  appUrl,
  availableCount,
  variant = 'card',
  showLogoDownload = false,
}: SocialShareStripProps) {
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedPromo, setCopiedPromo] = useState(false);
  const [socialNotice, setSocialNotice] = useState<{
    network: 'Facebook' | 'TikTok' | 'Instagram';
    url: string;
    copied: boolean;
  } | null>(null);

  const isDark = variant === 'dark';
  const shareUrl = resolvePublicShareUrl(appUrl);
  const whatsappUrl = buildCatalogShareUrl(shareUrl, availableCount);
  const facebookUrl = buildFacebookShareUrl(shareUrl, availableCount);
  const promoText = buildAppPromoShareText(shareUrl, availableCount);
  const canNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const handleCopyLink = async () => {
    const ok = await copyTextToClipboard(shareUrl);
    setCopiedLink(ok);
    setSocialNotice(null);
    if (ok) {
      setTimeout(() => setCopiedLink(false), 2200);
    }
  };

  const handleCopyPromo = async () => {
    const ok = await copyTextToClipboard(promoText);
    setCopiedPromo(ok);
    if (ok) {
      setTimeout(() => setCopiedPromo(false), 2200);
    }
  };

  // Call navigator.share synchronously BEFORE any async clipboard write
  // so Android/iOS browsers keep the valid user-gesture token.
  const triggerNativeShare = async (): Promise<boolean> => {
    if (!canNativeShare) return false;
    try {
      await navigator.share({
        title: 'Le Labyrinthe Kolda',
        text: promoText,
        url: shareUrl,
      });
      return true;
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return true; // User closed the share sheet intentionally
      }
      return false;
    }
  };

  const handleSocialShare = async (
    network: 'TikTok' | 'Instagram',
    url: string
  ) => {
    const shared = await triggerNativeShare();
    if (shared) {
      setSocialNotice(null);
      return;
    }
    const copied = await copyTextToClipboard(promoText);
    setSocialNotice({ network, url, copied });
  };

  const handleFacebookClick = () => {
    copyTextToClipboard(promoText).then((copied) => {
      setSocialNotice({
        network: 'Facebook',
        url: facebookUrl,
        copied,
      });
    });
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
            isDark ? 'text-[#FDE68A]' : 'text-[#14171A]'
          }`}
        >
          <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Télécharger & partager l’application</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopyLink}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
              isDark
                ? 'bg-white/10 text-white hover:bg-white/20 border border-white/15'
                : 'bg-[#F1F3F2] text-[#14171A] hover:bg-[#E4E7E5]'
            }`}
          >
            {copiedLink ? (
              <>
                <Check className="w-3 h-3" aria-hidden="true" />
                <span>Copié</span>
              </>
            ) : (
              <>
                <Copy className="w-3 h-3" aria-hidden="true" />
                <span>Copier lien</span>
              </>
            )}
          </button>

          {showLogoDownload && (
            <a
              href="/logo-labyrinthe-kolda.png"
              download="logo-le-labyrinthe-kolda.png"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium transition-colors ${
                isDark
                  ? 'bg-white/10 text-white hover:bg-white/20 border border-white/15'
                  : 'bg-[#F1F3F2] text-[#14171A] hover:bg-[#E4E7E5]'
              }`}
            >
              <Download className="w-3 h-3" aria-hidden="true" />
              <span>Logo</span>
            </a>
          )}
        </div>
      </div>

      {/* Primary Download on Phone trigger */}
      <div className="[&>button]:w-full [&>a]:w-full">
        <PWAInstallButton
          variant={isDark ? 'secondary' : 'primary'}
          showFallbackTrigger
          label="Télécharger sur votre téléphone"
        />
      </div>

      {/* 1-tap Native Share Sheet (works best inside Android APK / mobile browsers) */}
      {canNativeShare && (
        <button
          type="button"
          onClick={() => {
            triggerNativeShare().catch(() => undefined);
          }}
          className={`w-full inline-flex items-center justify-center gap-2 min-h-[40px] px-3 py-2 text-xs font-semibold rounded-xl transition-colors cursor-pointer ${
            isDark
              ? 'bg-[#FDE68A] text-[#082B20] hover:bg-[#F6D365]'
              : 'bg-[#0F4C3A]/10 text-[#0F4C3A] hover:bg-[#0F4C3A]/16 border border-[#0F4C3A]/20'
          }`}
        >
          <Share2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Partager l’APK via le menu du téléphone</span>
        </button>
      )}

      {/* 4 Social Share Targets */}
      <div className="grid grid-cols-2 gap-2">
        <a
          href={whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center justify-center gap-2 min-h-[42px] px-3 py-2 bg-[#15803D] text-white text-xs font-medium rounded-xl hover:bg-[#116430] transition-colors whitespace-nowrap"
        >
          <MessageCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>WhatsApp</span>
        </a>

        <a
          href={facebookUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={handleFacebookClick}
          className="inline-flex items-center justify-center gap-2 min-h-[42px] px-3 py-2 bg-[#1877F2] text-white text-xs font-medium rounded-xl hover:bg-[#1464CC] transition-colors whitespace-nowrap"
        >
          <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M22 12.06C22 6.5 17.52 2 12 2S2 6.5 2 12.06c0 5.02 3.66 9.18 8.44 9.94v-7.03H7.9v-2.91h2.54V9.84c0-2.52 1.49-3.91 3.77-3.91 1.09 0 2.24.2 2.24.2v2.47h-1.26c-1.24 0-1.63.78-1.63 1.57v1.89h2.78l-.44 2.91h-2.34V22c4.78-.76 8.44-4.92 8.44-9.94Z" />
          </svg>
          <span>Facebook</span>
        </a>

        <button
          type="button"
          onClick={() => handleSocialShare('TikTok', 'https://www.tiktok.com/')}
          className={`inline-flex items-center justify-center gap-2 min-h-[42px] px-3 py-2 text-white text-xs font-medium rounded-xl transition-colors cursor-pointer whitespace-nowrap ${
            isDark
              ? 'bg-black/45 hover:bg-black/65 border border-white/15'
              : 'bg-[#14171A] hover:bg-[#2A3036]'
          }`}
        >
          <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5 20.1a6.34 6.34 0 0 0 10.86-4.43V8.69a8.16 8.16 0 0 0 4.77 1.52V6.79a4.85 4.85 0 0 1-1.04-.1Z" />
          </svg>
          <span>TikTok</span>
        </button>

        <button
          type="button"
          onClick={() => handleSocialShare('Instagram', 'https://www.instagram.com/')}
          className="inline-flex items-center justify-center gap-2 min-h-[42px] px-3 py-2 bg-gradient-to-r from-[#833AB4] via-[#E1306C] to-[#F77737] text-white text-xs font-medium rounded-xl hover:opacity-95 transition-opacity cursor-pointer whitespace-nowrap"
        >
          <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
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
          className={`p-3 rounded-xl space-y-2 text-xs ${
            isDark
              ? 'bg-white/12 border border-white/20 text-white'
              : 'bg-[#0F4C3A]/6 border border-[#0F4C3A]/20 text-[#14171A]'
          }`}
        >
          <p className="leading-relaxed">
            {socialNotice.copied ? (
              <>
                Message + lien du site et de l’APK copiés pour{' '}
                <strong>{socialNotice.network}</strong>. Collez-les dans votre publication, story ou bio.
              </>
            ) : (
              <>
                Appuyez sur « Copier le message » puis collez-le dans{' '}
                <strong>{socialNotice.network}</strong> (TikTok et Instagram n’acceptent pas le texte envoyé automatiquement par lien web).
              </>
            )}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleCopyPromo}
              className={`inline-flex items-center gap-1 font-semibold underline cursor-pointer whitespace-nowrap ${
                isDark ? 'text-[#FDE68A]' : 'text-[#0F4C3A]'
              }`}
            >
              {copiedPromo ? (
                <>
                  <Check className="w-3 h-3" aria-hidden="true" />
                  <span>Message copié</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" aria-hidden="true" />
                  <span>Copier le message</span>
                </>
              )}
            </button>
            <a
              href={socialNotice.url}
              target="_blank"
              rel="noopener noreferrer"
              className={`inline-flex items-center gap-1 font-semibold hover:underline whitespace-nowrap shrink-0 ${
                isDark ? 'text-white' : 'text-[#14171A]'
              }`}
            >
              <span>Ouvrir {socialNotice.network}</span>
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
