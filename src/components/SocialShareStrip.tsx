import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Image as ImageIcon,
  MessageCircle,
  Share2,
} from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';
import {
  generateSocialSharePoster,
  triggerPosterDownload,
  type GeneratedPoster,
} from '../utils/socialShare';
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

type SocialTarget = 'Facebook' | 'TikTok' | 'Instagram';

const SOCIAL_URLS: Record<SocialTarget, string> = {
  Facebook: 'https://www.facebook.com/',
  TikTok: 'https://www.tiktok.com/',
  Instagram: 'https://www.instagram.com/',
};

export function SocialShareStrip({
  appUrl,
  availableCount,
  variant = 'card',
  showLogoDownload = false,
}: SocialShareStripProps) {
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedPromo, setCopiedPromo] = useState(false);
  const [poster, setPoster] = useState<GeneratedPoster | null>(null);
  const [socialNotice, setSocialNotice] = useState<{
    network: SocialTarget;
    url: string;
    copied: boolean;
    reason: 'guide' | 'cancelled';
  } | null>(null);

  const isDark = variant === 'dark';
  const shareUrl = resolvePublicShareUrl(appUrl);
  const whatsappUrl = buildCatalogShareUrl(shareUrl, availableCount);
  const facebookUrl = buildFacebookShareUrl(shareUrl, availableCount);
  const promoText = buildAppPromoShareText(shareUrl, availableCount);
  const canNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  // Pre-generate the 1080x1080 PNG poster so navigator.share({ files }) stays inside the user tap gesture
  useEffect(() => {
    let active = true;
    generateSocialSharePoster(availableCount, shareUrl)
      .then((result) => {
        if (active && result) setPoster(result);
      })
      .catch(() => {
        // Non-critical fallback
      });
    return () => {
      active = false;
    };
  }, [availableCount, shareUrl]);

  const handleCopyLink = async () => {
    const ok = await copyTextToClipboard(shareUrl);
    setCopiedLink(ok);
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

  const handleDownloadPoster = async () => {
    const activePoster =
      poster ?? (await generateSocialSharePoster(availableCount, shareUrl));
    if (activePoster) {
      setPoster(activePoster);
      triggerPosterDownload(activePoster.dataUrl);
    }
  };

  // Share image file + text synchronously when supported (required so TikTok/Instagram appear on Android)
  const handleNativeFileShare = async (preferFiles: boolean): Promise<'shared' | 'cancelled' | 'unsupported'> => {
    if (!canNativeShare) return 'unsupported';

    const canShareFiles =
      preferFiles &&
      Boolean(poster?.file) &&
      typeof navigator.canShare === 'function' &&
      navigator.canShare({ files: [poster!.file] });

    try {
      if (canShareFiles && poster?.file) {
        await navigator.share({
          title: 'Le Labyrinthe Kolda',
          text: promoText,
          files: [poster.file],
        });
      } else {
        await navigator.share({
          title: 'Le Labyrinthe Kolda',
          text: promoText,
          url: shareUrl,
        });
      }
      return 'shared';
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return 'cancelled';
      }
      // Retry without files if browser rejected file share
      if (canShareFiles) {
        try {
          await navigator.share({
            title: 'Le Labyrinthe Kolda',
            text: promoText,
            url: shareUrl,
          });
          return 'shared';
        } catch (retryErr) {
          if (retryErr instanceof Error && retryErr.name === 'AbortError') {
            return 'cancelled';
          }
        }
      }
      return 'unsupported';
    }
  };

  const handleSocialShare = async (network: SocialTarget) => {
    const preferFiles = network === 'TikTok' || network === 'Instagram';
    const outcome = await handleNativeFileShare(preferFiles);
    const copied = await copyTextToClipboard(promoText);
    if (copied) {
      setCopiedPromo(true);
      setTimeout(() => setCopiedPromo(false), 2600);
    }
    if (outcome === 'shared') {
      setSocialNotice({
        network,
        url: network === 'Facebook' ? facebookUrl : SOCIAL_URLS[network],
        copied,
        reason: 'guide',
      });
      return;
    }
    setSocialNotice({
      network,
      url: network === 'Facebook' ? facebookUrl : SOCIAL_URLS[network],
      copied,
      reason: outcome === 'cancelled' ? 'cancelled' : 'guide',
    });
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
            isDark ? 'text-[#FDE68A]' : 'text-lk-ink'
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
                : 'bg-lk-track text-lk-ink hover:bg-lk-border border border-lk-border'
            }`}
          >
            {copiedLink ? (
              <>
                <Check className="w-3 h-3 text-lk-accent" aria-hidden="true" />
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
                  : 'bg-lk-track text-lk-ink hover:bg-lk-border border border-lk-border'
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
        />
      </div>

      {/* 1-tap Native Share Sheet (sends PNG poster + text on mobile/APK) */}
      {canNativeShare && (
        <button
          type="button"
          onClick={() => {
            void handleNativeFileShare(true).then(async (outcome) => {
              if (outcome !== 'shared') {
                const copied = await copyTextToClipboard(promoText);
                setSocialNotice({
                  network: 'Facebook',
                  url: facebookUrl,
                  copied,
                  reason: outcome === 'cancelled' ? 'cancelled' : 'guide',
                });
              }
            });
          }}
          className={`w-full inline-flex items-center justify-center gap-2 min-h-[40px] px-3 py-2 text-xs font-semibold rounded-xl transition-colors cursor-pointer ${
            isDark
              ? 'bg-[#FDE68A] text-[#082B20] hover:bg-[#F6D365]'
              : 'bg-lk-accent-tint/15 text-lk-accent hover:bg-lk-accent-tint/25 border border-lk-accent-line/30'
          }`}
        >
          <Share2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Partager l’affiche & le lien via le téléphone</span>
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

        <button
          type="button"
          onClick={() => void handleSocialShare('Facebook')}
          className="inline-flex items-center justify-center gap-2 min-h-[42px] px-3 py-2 bg-[#1877F2] text-white text-xs font-medium rounded-xl hover:bg-[#1464CC] transition-colors cursor-pointer whitespace-nowrap"
        >
          <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M22 12.06C22 6.5 17.52 2 12 2S2 6.5 2 12.06c0 5.02 3.66 9.18 8.44 9.94v-7.03H7.9v-2.91h2.54V9.84c0-2.52 1.49-3.91 3.77-3.91 1.09 0 2.24.2 2.24.2v2.47h-1.26c-1.24 0-1.63.78-1.63 1.57v1.89h2.78l-.44 2.91h-2.34V22c4.78-.76 8.44-4.92 8.44-9.94Z" />
          </svg>
          <span>Facebook</span>
        </button>

        <button
          type="button"
          onClick={() => void handleSocialShare('TikTok')}
          className={`inline-flex items-center justify-center gap-2 min-h-[42px] px-3 py-2 text-white text-xs font-medium rounded-xl transition-colors cursor-pointer whitespace-nowrap ${
            isDark
              ? 'bg-black/45 hover:bg-black/65 border border-white/15'
              : 'bg-[#193A2E] hover:bg-[#214B3C] border border-[#2A5947]'
          }`}
        >
          <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5 20.1a6.34 6.34 0 0 0 10.86-4.43V8.69a8.16 8.16 0 0 0 4.77 1.52V6.79a4.85 4.85 0 0 1-1.04-.1Z" />
          </svg>
          <span>TikTok</span>
        </button>

        <button
          type="button"
          onClick={() => void handleSocialShare('Instagram')}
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
          className={`p-3.5 rounded-xl space-y-2.5 text-xs ${
            isDark
              ? 'bg-white/12 border border-white/20 text-white'
              : 'bg-lk-surface-soft border border-lk-border text-lk-ink'
          }`}
        >
          <p className="leading-relaxed">
            {socialNotice.network === 'Facebook' ? (
              <>
                {socialNotice.copied ? (
                  <>
                    <strong>Texte + lien copiés !</strong> Choisissez <strong>Facebook</strong> dans le menu de partage ou ouvrez Facebook ci-dessous puis collez votre message.
                  </>
                ) : (
                  <>
                    Ouvrez <strong>Facebook</strong> ci-dessous et utilisez « Copier le texte » pour accompagner votre publication ou story.
                  </>
                )}
              </>
            ) : (
              <>
                {socialNotice.copied ? (
                  <>
                    <strong>Texte + lien copiés !</strong>{' '}
                    {socialNotice.network} n’accepte pas le texte envoyé automatiquement depuis un site web : téléchargez l’affiche ci-dessous puis ouvrez <strong>{socialNotice.network}</strong> et faites <strong>Coller</strong> dans votre légende ou story.
                  </>
                ) : (
                  <>
                    <strong>{socialNotice.network}</strong> n’accepte pas le texte automatique depuis un site web. Téléchargez l’affiche et copiez le texte ci-dessous avant d’ouvrir l’application.
                  </>
                )}
              </>
            )}
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleDownloadPoster()}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                isDark
                  ? 'bg-[#FDE68A] text-[#082B20] hover:bg-[#F6D365]'
                  : 'bg-lk-primary text-white hover:bg-lk-primary-hover border border-lk-accent-line/25'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Télécharger l’affiche</span>
            </button>

            <button
              type="button"
              onClick={() => void handleCopyPromo()}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                isDark
                  ? 'bg-white/15 text-white hover:bg-white/25'
                  : 'bg-lk-surface border border-lk-border text-lk-ink hover:bg-lk-track'
              }`}
            >
              {copiedPromo ? (
                <>
                  <Check className="w-3.5 h-3.5 text-lk-ok" aria-hidden="true" />
                  <span>Texte copié !</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Copier le texte</span>
                </>
              )}
            </button>

            <a
              href={socialNotice.url}
              target="_blank"
              rel="noopener noreferrer"
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold hover:underline whitespace-nowrap shrink-0 ${
                isDark ? 'text-[#FDE68A]' : 'text-lk-accent'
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
