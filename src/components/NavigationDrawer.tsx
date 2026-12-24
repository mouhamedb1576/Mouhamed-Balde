import {
  Bell,
  Bookmark,
  ChevronRight,
  Home,
  LogOut,
  MessageCircle,
  MessageSquare,
  Palette,
  Plus,
  Search,
  Share2,
  ShieldCheck,
  User as UserIcon,
  X,
} from 'lucide-react';
import { COORDINATOR_WHATSAPP_DISPLAY } from '../types';
import { getStoredTheme, getThemeOption } from '../utils/theme';
import { buildCoordinatorContactUrl } from '../utils/whatsapp';

export type AppView = 'home' | 'search' | 'saved' | 'chat' | 'demandes' | 'share';

interface NavigationDrawerProps {
  open: boolean;
  activeView: AppView;
  displayName: string;
  subtitle: string;
  photoUrl: string;
  initials: string;
  unreadCount: number;
  chatUnreadCount?: number;
  savedCount?: number;
  onClose: () => void;
  onNavigate: (view: AppView) => void;
  onOpenPublish: () => void;
  onOpenProfile: (tab?: 'menu' | 'profile' | 'messages' | 'listings' | 'settings' | 'saved') => void;
  onOpenOwnPage?: () => void;
  onOpenPrivacy: () => void;
  onSignOut: () => Promise<void>;
}

export function NavigationDrawer({
  open,
  activeView,
  displayName,
  subtitle,
  photoUrl,
  initials,
  unreadCount,
  chatUnreadCount = 0,
  savedCount = 0,
  onClose,
  onNavigate,
  onOpenPublish,
  onOpenProfile,
  onOpenOwnPage,
  onOpenPrivacy,
  onSignOut,
}: NavigationDrawerProps) {
  if (!open) return null;

  const menuItems: Array<{
    key: string;
    label: string;
    hint: string;
    icon: typeof Home;
    active?: boolean;
    badge?: string;
    onClick: () => void;
  }> = [
    {
      key: 'home',
      label: 'Accueil',
      hint: 'Vue rapide et sélection du moment',
      icon: Home,
      active: activeView === 'home',
      onClick: () => {
        onNavigate('home');
        onClose();
      },
    },
    {
      key: 'search',
      label: 'Rechercher',
      hint: 'Utilisateurs (tous) ou annonces (catégorie, prix, quartier)',
      icon: Search,
      active: activeView === 'search',
      onClick: () => {
        onNavigate('search');
        onClose();
      },
    },
    {
      key: 'saved',
      label: 'Annonces enregistrées',
      hint: 'Vos favoris, dernier enregistré en premier',
      icon: Bookmark,
      active: activeView === 'saved',
      badge: savedCount > 0 ? `${savedCount}` : undefined,
      onClick: () => {
        onNavigate('saved');
        onClose();
      },
    },
    {
      key: 'publish',
      label: 'Publier un logement',
      hint: 'Ajouter des photos et un prix',
      icon: Plus,
      onClick: () => {
        onClose();
        onOpenPublish();
      },
    },
    {
      key: 'chat',
      label: 'Chat direct',
      hint: 'Discuter en temps réel avec le gestionnaire',
      icon: MessageSquare,
      active: activeView === 'chat',
      badge: chatUnreadCount > 0 ? `${chatUnreadCount}` : undefined,
      onClick: () => {
        onNavigate('chat');
        onClose();
      },
    },
    {
      key: 'demandes',
      label: 'Demandes & Contact',
      hint: 'Laisser son numéro ou suivre les visites',
      icon: MessageCircle,
      active: activeView === 'demandes',
      onClick: () => {
        onNavigate('demandes');
        onClose();
      },
    },
    {
      key: 'messages',
      label: 'Messages & Alertes',
      hint: 'Notifications reçues sur votre espace',
      icon: Bell,
      badge: unreadCount > 0 ? `${unreadCount}` : undefined,
      onClick: () => {
        onClose();
        onOpenProfile('messages');
      },
    },
    {
      key: 'share',
      label: 'Télécharger & Partager l’appli',
      hint: 'WhatsApp, Facebook, TikTok, Instagram',
      icon: Share2,
      active: activeView === 'share',
      onClick: () => {
        onNavigate('share');
        onClose();
      },
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Menu de navigation"
      onClick={onClose}
    >
      <aside
        className="w-full max-w-xs sm:max-w-sm bg-lk-surface h-full flex flex-col shadow-2xl border-l border-lk-border"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drawer Header with Profile shortcut */}
        <div className="px-5 py-4 border-b border-lk-border flex items-center justify-between gap-3 bg-lk-canvas-alt">
          <button
            type="button"
            onClick={() => {
              onClose();
              if (onOpenOwnPage) {
                onOpenOwnPage();
              } else {
                onOpenProfile('menu');
              }
            }}
            className="flex items-center gap-3 min-w-0 text-left cursor-pointer group"
          >
            <div className="w-11 h-11 rounded-full overflow-hidden border border-lk-accent-line/35 bg-lk-primary text-white flex items-center justify-center shrink-0">
              {photoUrl ? (
                <img
                  src={photoUrl}
                  alt={displayName}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="font-display text-sm font-semibold">{initials}</span>
              )}
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-lk-ink truncate">
                {displayName}
              </div>
              <div className="text-xs text-lk-ink-muted truncate">{subtitle}</div>
            </div>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer le menu"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center text-lk-ink-muted hover:text-lk-ink rounded-lg hover:bg-lk-track cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Organized Navigation List */}
        <nav className="flex-1 overflow-y-auto divide-y divide-lk-track px-2 py-2">
          {menuItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                onClick={item.onClick}
                className={`w-full min-h-[58px] px-3 py-2.5 flex items-center justify-between gap-3 rounded-xl text-left transition-colors cursor-pointer ${
                  item.active
                    ? 'bg-lk-accent-tint/15 text-lk-accent'
                    : 'text-lk-ink hover:bg-lk-surface-soft'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                      item.active
                        ? 'bg-lk-primary text-white'
                        : 'bg-lk-track text-lk-accent'
                    }`}
                  >
                    <Icon className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate">{item.label}</div>
                    <div className="text-[11px] text-lk-ink-muted truncate">{item.hint}</div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {item.badge && (
                    <span className="text-xs font-mono font-semibold text-lk-accent tabular-nums">
                      {item.badge}
                    </span>
                  )}
                  <ChevronRight className="w-4 h-4 text-lk-ink-subtle" aria-hidden="true" />
                </div>
              </button>
            );
          })}

          {/* Profile & Liaison utility rows */}
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenProfile('menu');
            }}
            className="w-full min-h-[54px] px-3 py-2.5 flex items-center justify-between gap-3 rounded-xl text-left text-lk-ink hover:bg-lk-surface-soft transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-lk-track text-lk-accent flex items-center justify-center shrink-0">
                <UserIcon className="w-4 h-4" aria-hidden="true" />
              </div>
              <span className="text-sm font-medium">Mon Profil & Publications</span>
            </div>
            <ChevronRight className="w-4 h-4 text-lk-ink-subtle" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenProfile('settings');
            }}
            className="w-full min-h-[54px] px-3 py-2.5 flex items-center justify-between gap-3 rounded-xl text-left text-lk-ink hover:bg-lk-surface-soft transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-lk-track text-lk-accent flex items-center justify-center shrink-0">
                <Palette className="w-4 h-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-medium truncate">Apparence & Thèmes</div>
                <div className="text-[11px] text-lk-ink-muted truncate">
                  {getThemeOption(getStoredTheme()).name}
                </div>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-lk-ink-subtle shrink-0" aria-hidden="true" />
          </button>

          <a
            href={buildCoordinatorContactUrl()}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full min-h-[54px] px-3 py-2.5 flex items-center justify-between gap-3 rounded-xl text-left text-lk-ink hover:bg-lk-surface-soft transition-colors"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-lk-accent-tint/15 text-lk-ok flex items-center justify-center shrink-0">
                <MessageCircle className="w-4 h-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-medium">Liaison WhatsApp</div>
                <div className="text-[11px] font-mono text-lk-ink-muted tabular-nums">
                  {COORDINATOR_WHATSAPP_DISPLAY}
                </div>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-lk-ink-subtle" aria-hidden="true" />
          </a>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenPrivacy();
            }}
            className="w-full min-h-[52px] px-3 py-2.5 flex items-center justify-between gap-3 rounded-xl text-left text-lk-ink-muted hover:text-lk-ink hover:bg-lk-surface-soft transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-lk-track text-lk-ink-muted flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              </div>
              <span className="text-sm font-medium">Confidentialité & Conditions</span>
            </div>
            <ChevronRight className="w-4 h-4 text-lk-ink-subtle" aria-hidden="true" />
          </button>
        </nav>

        {/* Bottom Red Sign Out */}
        <div className="p-4 border-t border-lk-border bg-lk-canvas-alt">
          <button
            type="button"
            onClick={async () => {
              onClose();
              await onSignOut();
            }}
            className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-lk-danger-bg/80 hover:bg-lk-danger-hover border border-lk-danger-border/35 text-lk-danger-text text-sm font-semibold rounded-xl transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
            <span>Se déconnecter</span>
          </button>
        </div>
      </aside>
    </div>
  );
}
