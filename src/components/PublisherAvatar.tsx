import type { Room } from '../types';

export function getPublicPublisherName(room: Pick<Room, 'ownerName'>): string {
  const clean = (room.ownerName || '').trim();
  return clean || 'Le Labyrinthe Kolda';
}

export function getPublisherInitials(name: string): string {
  const parts = (name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'LK';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
}

interface PublisherAvatarProps {
  name?: string | null;
  size?: 'sm' | 'md' | 'lg';
  photoUrl?: string | null;
}

export function PublisherAvatar({ name, size = 'sm', photoUrl }: PublisherAvatarProps) {
  const cleanName = (name || '').trim();
  const cleanPhoto = (photoUrl || '').trim();
  const isDefaultBrand = !cleanName || cleanName === 'Le Labyrinthe Kolda';

  const outerSize =
    size === 'lg' ? 'w-20 h-20 p-[3px]' : size === 'md' ? 'w-11 h-11 p-[2px]' : 'w-9 h-9 p-[2px]';
  const textSize = size === 'lg' ? 'text-2xl' : size === 'md' ? 'text-sm' : 'text-[11px]';

  return (
    <div
      className={`${outerSize} rounded-full bg-gradient-to-tr from-[#0F4C3A] via-[#15803D] to-[#F6D365] shrink-0`}
    >
      {cleanPhoto ? (
        <img
          src={cleanPhoto}
          alt={cleanName || 'Profil'}
          referrerPolicy="no-referrer"
          className="w-full h-full rounded-full object-cover bg-lk-surface ring-1 ring-lk-surface"
        />
      ) : isDefaultBrand ? (
        <img
          src="/logo-labyrinthe-kolda.png"
          alt="Le Labyrinthe Kolda"
          className="w-full h-full rounded-full object-cover bg-lk-surface ring-1 ring-lk-surface"
        />
      ) : (
        <div
          aria-hidden="true"
          className={`w-full h-full rounded-full bg-lk-primary text-white font-display font-bold flex items-center justify-center ring-1 ring-lk-surface ${textSize}`}
        >
          {getPublisherInitials(cleanName)}
        </div>
      )}
    </div>
  );
}
