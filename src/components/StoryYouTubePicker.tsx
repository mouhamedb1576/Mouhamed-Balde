import { useState } from 'react';
import {
  Link2,
  Loader2,
  Music2,
  Play,
  Search,
  Square,
  X,
} from 'lucide-react';
import { analyzeTextForSenegalPhoneNumbers } from '../utils/phoneDetector';
import { clampToMaxDigits, MAX_ALLOWED_DIGITS } from '../utils/textGuard';
import {
  buildYouTubeEmbedUrl,
  extractYouTubeVideoId,
  getYouTubeThumbnailUrl,
  type YouTubeTrackSuggestion,
} from '../utils/youtube';

export const STORY_MUSIC_DURATION_OPTIONS = [15, 20, 30] as const;

export interface StoryMusicValue {
  videoId: string;
  title: string;
  linkInput: string;
  durationSec: number;
}

interface StoryYouTubePickerProps {
  value: StoryMusicValue;
  onChange: (next: StoryMusicValue) => void;
  onPhoneError?: (message: string | null) => void;
  theme?: 'light' | 'dark';
  compact?: boolean;
  showDurationSelector?: boolean;
}

function sanitizeSongTitle(rawTitle: string): string {
  return clampToMaxDigits(rawTitle, MAX_ALLOWED_DIGITS)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 96);
}

export function StoryYouTubePicker({
  value,
  onChange,
  onPhoneError,
  theme = 'light',
  compact = false,
  showDurationSelector = true,
}: StoryYouTubePickerProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<YouTubeTrackSuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [previewAudio, setPreviewAudio] = useState(false);

  const isDark = theme === 'dark';

  const handleSelectTrack = (track: YouTubeTrackSuggestion) => {
    const cleanTitle = sanitizeSongTitle(
      track.author && !track.title.toLowerCase().includes(track.author.toLowerCase())
        ? `${track.title} · ${track.author}`
        : track.title
    );
    onChange({
      ...value,
      videoId: track.videoId,
      title: cleanTitle || 'Son YouTube',
      linkInput: `https://youtu.be/${track.videoId}`,
      durationSec: value.durationSec >= 10 ? value.durationSec : 20,
    });
    setNotice(null);
    setPreviewAudio(false);
    setResults([]);
    onPhoneError?.(null);
  };

  const handleLinkChange = async (rawValue: string) => {
    onChange({ ...value, linkInput: rawValue });
    setNotice(null);
    const trimmed = rawValue.trim();
    if (!trimmed) return;

    const extracted = extractYouTubeVideoId(trimmed);
    if (!extracted) {
      if (trimmed.length >= 12) {
        setNotice(
          'Lien non reconnu. Collez un lien youtu.be, youtube.com/watch?v=... ou music.youtube.com.'
        );
      }
      return;
    }

    const baseDuration = value.durationSec >= 10 ? value.durationSec : 20;
    onChange({
      videoId: extracted,
      title: value.title || 'Musique YouTube',
      linkInput: rawValue,
      durationSec: baseDuration,
    });
    setPreviewAudio(false);

    try {
      const resp = await fetch(`/api/youtube/search?videoId=${encodeURIComponent(extracted)}`);
      if (resp.ok) {
        const data = (await resp.json()) as { track?: YouTubeTrackSuggestion | null };
        if (data.track?.title) {
          const formatted = sanitizeSongTitle(
            data.track.author
              ? `${data.track.title} · ${data.track.author}`
              : data.track.title
          );
          if (formatted) {
            onChange({
              videoId: extracted,
              title: formatted,
              linkInput: rawValue,
              durationSec: baseDuration,
            });
          }
        }
      }
    } catch {
      // User can still edit title manually
    }
  };

  const handleSearch = async () => {
    const q = query.trim();
    if (q.length < 2) {
      setNotice('Tapez au moins 2 caractères pour rechercher un morceau.');
      return;
    }
    setSearching(true);
    setNotice(null);
    try {
      const resp = await fetch(`/api/youtube/search?q=${encodeURIComponent(q)}`);
      if (!resp.ok) {
        throw new Error('Recherche indisponible');
      }
      const data = (await resp.json()) as { tracks?: YouTubeTrackSuggestion[] };
      const list = Array.isArray(data.tracks) ? data.tracks : [];
      setResults(list.slice(0, compact ? 4 : 6));
      if (list.length === 0) {
        setNotice('Aucun résultat direct. Collez un lien YouTube ci-dessous.');
      }
    } catch {
      setNotice('Recherche indisponible — collez directement un lien YouTube ci-dessous.');
    } finally {
      setSearching(false);
    }
  };

  const handleTitleChange = (rawTitle: string) => {
    const rawCheck = analyzeTextForSenegalPhoneNumbers(rawTitle);
    const clamped = clampToMaxDigits(rawTitle, MAX_ALLOWED_DIGITS).slice(0, 96);
    onChange({ ...value, title: clamped });
    if (rawCheck.hasPhoneNumber || analyzeTextForSenegalPhoneNumbers(clamped).hasPhoneNumber) {
      const msg = 'Le titre du son contient un numéro sénégalais. Retirez-le avant de publier.';
      setNotice(msg);
      onPhoneError?.(msg);
    } else {
      setNotice(null);
      onPhoneError?.(null);
    }
  };

  const handleClear = () => {
    onChange({
      ...value,
      videoId: '',
      title: '',
      linkInput: '',
    });
    setPreviewAudio(false);
    setNotice(null);
    onPhoneError?.(null);
  };

  const inputClass = isDark
    ? 'w-full min-h-[38px] pl-8 pr-3 py-1.5 rounded-full border border-white/15 bg-[#1F2C34] text-xs text-white placeholder-white/55 focus:outline-none focus:ring-2 focus:ring-[#25D366]'
    : 'w-full min-h-[38px] pl-8 pr-3 py-1.5 rounded-xl border border-[#E4E7E5] bg-white text-xs text-[#14171A] placeholder-[#525C58]/70 focus:outline-none focus:border-[#0F4C3A]';

  const searchBtnClass = isDark
    ? 'min-h-[38px] px-3 py-1.5 rounded-full bg-[#25D366] hover:bg-[#1EBE5D] text-[#052311] text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50 shrink-0'
    : 'min-h-[38px] px-3 py-1.5 rounded-xl bg-[#14171A] hover:bg-[#0F4C3A] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 shrink-0';

  return (
    <div className="space-y-2">
      {/* Search Bar */}
      <div className="flex items-center gap-1.5">
        <div className="relative flex-1 min-w-0">
          <Search
            className={`w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${
              isDark ? 'text-white/55' : 'text-[#525C58]'
            }`}
            aria-hidden="true"
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleSearch();
              }
            }}
            placeholder="Chercher une chanson sur YouTube…"
            className={inputClass}
          />
        </div>
        <button
          type="button"
          disabled={searching}
          onClick={() => void handleSearch()}
          className={searchBtnClass}
        >
          {searching ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Search className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          <span className={compact ? 'hidden sm:inline' : ''}>Chercher</span>
        </button>
      </div>

      {/* Results List */}
      {results.length > 0 && (
        <div className={`${compact ? 'max-h-36' : 'max-h-44'} overflow-y-auto space-y-1.5 pr-0.5`}>
          {results.map((track) => {
            const isSelected = value.videoId === track.videoId;
            return (
              <button
                key={track.videoId}
                type="button"
                onClick={() => handleSelectTrack(track)}
                className={`w-full flex items-center gap-2 p-1.5 rounded-xl border text-left transition cursor-pointer ${
                  isDark
                    ? isSelected
                      ? 'border-[#25D366] bg-[#25D366]/15 text-white'
                      : 'border-white/10 bg-white/10 hover:bg-white/20 text-white'
                    : isSelected
                      ? 'border-[#0F4C3A] bg-[#0F4C3A]/[0.08] text-[#14171A]'
                      : 'border-[#E4E7E5] bg-white hover:bg-[#EEF2F0] text-[#14171A]'
                }`}
              >
                <img
                  src={track.thumbnailUrl}
                  alt={track.title}
                  referrerPolicy="no-referrer"
                  className="w-11 h-8 rounded-lg object-cover shrink-0 bg-black/20"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-semibold truncate">{track.title}</p>
                  <p className={`text-[10px] truncate ${isDark ? 'text-white/65' : 'text-[#525C58]'}`}>
                    {track.author}
                    {track.durationText ? ` · ${track.durationText}` : ''}
                  </p>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold shrink-0 ${
                    isDark
                      ? isSelected
                        ? 'bg-[#25D366] text-[#052311]'
                        : 'bg-white/15 text-white'
                      : isSelected
                        ? 'bg-[#0F4C3A] text-white'
                        : 'bg-[#F1F3F2] text-[#14171A]'
                  }`}
                >
                  {isSelected ? 'Choisi' : 'Ajouter'}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Direct YouTube / YouTube Music Link */}
      <div className="relative">
        <Link2
          className={`w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${
            isDark ? 'text-white/55' : 'text-[#525C58]'
          }`}
          aria-hidden="true"
        />
        <input
          type="url"
          value={value.linkInput}
          onChange={(e) => void handleLinkChange(e.target.value)}
          placeholder="Ou coller un lien YouTube / YouTube Music"
          className={inputClass}
        />
      </div>

      {notice && (
        <p className={`text-[11px] leading-snug ${isDark ? 'text-[#FCA5A5]' : 'text-[#8C3B2B]'}`}>
          {notice}
        </p>
      )}

      {/* Selected Song Card + Duration Selector (like Instagram) */}
      {value.videoId && (
        <div
          className={`p-2 rounded-xl border space-y-2 ${
            isDark
              ? 'bg-white/10 border-[#25D366]/50 text-white'
              : 'bg-white border-[#0F4C3A]/30 text-[#14171A]'
          }`}
        >
          <div className="flex items-center gap-2">
            <img
              src={getYouTubeThumbnailUrl(value.videoId)}
              alt={value.title || 'Son YouTube'}
              referrerPolicy="no-referrer"
              className="w-10 h-8 rounded-lg object-cover shrink-0 bg-black"
            />
            <div className="min-w-0 flex-1">
              <input
                type="text"
                maxLength={96}
                value={value.title}
                onChange={(e) => handleTitleChange(e.target.value)}
                aria-label="Titre affiché de la chanson"
                placeholder="Nom du morceau…"
                className={`w-full px-2 py-1 rounded-lg border text-xs font-medium focus:outline-none ${
                  isDark
                    ? 'bg-black/35 border-white/15 text-white focus:border-[#25D366]'
                    : 'bg-white border-[#E4E7E5] text-[#14171A] focus:border-[#0F4C3A]'
                }`}
              />
            </div>
            <button
              type="button"
              onClick={() => setPreviewAudio((p) => !p)}
              aria-label={previewAudio ? 'Arrêter la musique' : 'Écouter un aperçu'}
              className={`min-h-[32px] px-2 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0 ${
                isDark
                  ? 'bg-[#25D366]/20 hover:bg-[#25D366]/30 text-[#25D366]'
                  : 'bg-[#0F4C3A]/10 hover:bg-[#0F4C3A]/20 text-[#0F4C3A]'
              }`}
            >
              {previewAudio ? (
                <Square className="w-3 h-3 fill-current" aria-hidden="true" />
              ) : (
                <Play className="w-3 h-3 fill-current" aria-hidden="true" />
              )}
              <span className={compact ? 'hidden sm:inline' : ''}>
                {previewAudio ? 'Stop' : 'Écouter'}
              </span>
            </button>
            <button
              type="button"
              onClick={handleClear}
              aria-label="Retirer le son"
              className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer shrink-0 ${
                isDark ? 'hover:bg-white/15 text-white/75' : 'hover:bg-[#F1F3F2] text-[#8C3B2B]'
              }`}
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {showDurationSelector && (
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className={`inline-flex items-center gap-1 ${isDark ? 'text-white/75' : 'text-[#525C58]'}`}>
                <Music2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>Durée d’écoute :</span>
              </span>
              <div className="flex items-center gap-1">
                {STORY_MUSIC_DURATION_OPTIONS.map((sec) => {
                  const active = (value.durationSec || 20) === sec;
                  return (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => onChange({ ...value, durationSec: sec })}
                      className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold tabular-nums transition cursor-pointer ${
                        isDark
                          ? active
                            ? 'bg-[#25D366] text-[#052311]'
                            : 'bg-white/12 text-white/80 hover:bg-white/20'
                          : active
                            ? 'bg-[#0F4C3A] text-white'
                            : 'bg-[#F1F3F2] text-[#525C58] hover:text-[#14171A]'
                      }`}
                    >
                      {sec} s
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {previewAudio && (
            <div className="rounded-lg overflow-hidden border border-white/15 bg-black h-[64px]">
              <iframe
                title="Aperçu musique YouTube"
                src={buildYouTubeEmbedUrl(value.videoId, {
                  autoplay: true,
                  muted: false,
                  controls: true,
                })}
                allow="autoplay; encrypted-media; picture-in-picture"
                className="w-full h-full border-0"
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
