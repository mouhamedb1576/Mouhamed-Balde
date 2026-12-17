export const ADMIN_EMAIL = 'medzaa98@gmail.com';
export const COORDINATOR_WHATSAPP_LOCAL = '779385243';
export const COORDINATOR_WHATSAPP_INTL = '221779385243';
export const COORDINATOR_WHATSAPP_DISPLAY = '77 938 52 43';
export const HERO_IMAGE_PATH = '/src/assets/images/hero_kolda_residence_1797448421290.jpg';

export type RoomCategory =
  | 'chambre_simple'
  | 'chambre_ventilee'
  | 'chambre_climatisee'
  | 'studio_meuble'
  | 'suite_familiale'
  | 'maison';

export type RentalDuration = 'journalier' | 'mensuel' | 'longue_duree';

export type InquiryStatus =
  | 'nouveau'
  | 'contacte'
  | 'visite_prevue'
  | 'loue'
  | 'archive';

export interface Room {
  id: string;
  title: string;
  category: RoomCategory;
  neighborhood: string;
  locationDetails: string;
  locationCoords: string;
  priceMonthFcfa: number;
  priceNightFcfa: number;
  surfaceM2: number;
  capacity: number;
  description: string;
  amenities: string[];
  imageUrl: string;
  available: boolean;
  contactName: string;
  contactPhone: string;
  ownerUid?: string;
  inFirestore?: boolean;
}

export interface RentalInquiry {
  id: string;
  renterName: string;
  renterPhone: string;
  roomId: string;
  roomTitle: string;
  rentalDuration: RentalDuration;
  moveInNote: string;
  status: InquiryStatus;
  authorUid: string;
  createdAtMs: number;
}

export const ROOM_CATEGORY_LABELS: Record<RoomCategory, string> = {
  chambre_simple: 'Chambre Simple',
  chambre_ventilee: 'Chambre Ventilée',
  chambre_climatisee: 'Chambre Climatisée',
  studio_meuble: 'Studio Meublé',
  suite_familiale: 'Suite Familiale',
  maison: 'Maison / Appartement',
};

export const RENTAL_DURATION_LABELS: Record<RentalDuration, string> = {
  journalier: 'Séjour journalier',
  mensuel: 'Location mensuelle',
  longue_duree: 'Longue durée (6+ mois)',
};

export const INQUIRY_STATUS_LABELS: Record<InquiryStatus, string> = {
  nouveau: 'Nouveau',
  contacte: 'Contacté',
  visite_prevue: 'Visite prévue',
  loue: 'Loué',
  archive: 'Archivé',
};
