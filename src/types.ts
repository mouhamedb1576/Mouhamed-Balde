export const ADMIN_EMAIL = 'medzaa98@gmail.com';
export const COORDINATOR_WHATSAPP_LOCAL = '779385243';
export const COORDINATOR_WHATSAPP_INTL = '221779385243';
export const COORDINATOR_WHATSAPP_DISPLAY = '77 938 52 43';
export const HERO_IMAGE_PATH = '/src/assets/images/kolda_region_map_1797710164052.jpg';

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

export type UserAuthMethod = 'whatsapp' | 'email' | 'google';
export type UserRole = 'locataire' | 'bailleur';

export interface UserProfile {
  uid: string;
  firstName: string;
  lastName: string;
  region: string;
  neighborhood: string;
  birthDate: string;
  birthPlace: string;
  phone: string;
  email: string;
  authMethod: UserAuthMethod;
  phoneVerified: boolean;
  photoUrl: string;
  role: UserRole;
  createdAtMs?: number;
  updatedAtMs?: number;
}

export interface UserNotification {
  id: string;
  targetUid: string;
  roomId: string;
  roomTitle: string;
  renterFirstName: string;
  rentalDuration: RentalDuration | 'info';
  message: string;
  type: 'inquiry_interest' | 'account_notice';
  read: boolean;
  createdAtMs: number;
}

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
  galleryUrls: string[];
  videoUrl?: string;
  videoDurationSec?: number;
  available: boolean;
  verifiedOnSite: boolean;
  contactName: string;
  contactPhone: string;
  ownerUid?: string;
  ownerName?: string;
  inFirestore?: boolean;
  createdAtMs?: number;
}

export interface RoomPrivateContact {
  roomId: string;
  ownerUid: string;
  contactName: string;
  contactPhone: string;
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

export type ChatSenderRole = 'user' | 'admin';

export type ChatMessageType =
  | 'text'
  | 'voice'
  | 'sticker'
  | 'image'
  | 'video'
  | 'document';

export interface ChatConversation {
  id: string;
  userUid: string;
  userName: string;
  userNeighborhood: string;
  lastRoomId: string;
  lastRoomTitle: string;
  lastMessageText: string;
  lastSenderRole: ChatSenderRole;
  unreadForAdmin: number;
  unreadForUser: number;
  createdAtMs: number;
  updatedAtMs: number;
  lastMessageAtMs: number;
  adminDeliveredAtMs?: number;
  adminReadAtMs?: number;
  userDeliveredAtMs?: number;
  userReadAtMs?: number;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderUid: string;
  senderRole: ChatSenderRole;
  senderName: string;
  text: string;
  roomId: string;
  roomTitle: string;
  messageType?: ChatMessageType;
  stickerId?: string;
  mediaUrl?: string;
  mediaName?: string;
  mediaSizeBytes?: number;
  mediaDurationSec?: number;
  createdAtMs: number;
  isPending?: boolean;
}

export const SENEGAL_REGIONS = [
  'Kolda',
  'Sédhiou',
  'Ziguinchor',
  'Tambacounda',
  'Kédougou',
  'Dakar',
  'Thiès',
  'Diourbel',
  'Kaolack',
  'Fatick',
  'Kaffrine',
  'Louga',
  'Saint-Louis',
  'Matam',
];

export const KOLDA_QUARTIERS = [
  'Doumassou, Kolda',
  "Château d'Eau, Kolda",
  'Zone Lycée, Kolda',
  'Médina Chérif, Kolda',
  'Médina Chérif AMA, Kolda',
  'Sikilo, Kolda',
  'Sikilo Nord, Kolda',
  'Sikilo Est, Kolda',
  'Sikilo Plateau, Kolda',
  'Sikilo Centre, Kolda',
  'Bel Air, Kolda',
  'Ilélé Complémentaire, Kolda',
  'Ndiobène (Ilélé Néma), Kolda',
  'Hilèle, Kolda',
  'Gadapara, Kolda',
  'Bantaguel, Kolda',
  'Bantancountou, Kolda',
  'Élevage, Kolda',
  'Saré Moussa, Kolda',
  'Sinthiang Tountourou, Kolda',
  'Bouna Kane, Kolda',
  'Sinthiang Idrissa, Kolda',
  'Saré Kémo 1, Kolda',
  'Saré Kémo 2, Kolda',
  'Saré Kémo, Kolda',
  'Tripano, Kolda',
  'Escale, Kolda',
  'Autre quartier',
];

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

export type VoiceCallStatus = 'ringing' | 'active' | 'ended' | 'declined' | 'missed';

export interface VoiceCallRecord {
  callId: string;
  memberUid: string;
  callerUid: string;
  callerRole: ChatSenderRole;
  callerName: string;
  calleeName: string;
  status: VoiceCallStatus;
  offerSdp: string;
  answerSdp?: string;
  roomTitle?: string;
  endedByRole?: ChatSenderRole;
  createdAtMs?: number;
  updatedAtMs?: number;
  endedAtMs?: number;
}
