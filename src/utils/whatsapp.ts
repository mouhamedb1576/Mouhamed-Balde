import {
  COORDINATOR_WHATSAPP_DISPLAY,
  COORDINATOR_WHATSAPP_INTL,
  RENTAL_DURATION_LABELS,
  ROOM_CATEGORY_LABELS,
  type RentalInquiry,
  type Room,
  type UserNotification,
} from '../types';

export function formatFcfa(amount: number): string {
  return new Intl.NumberFormat('fr-FR').format(amount) + ' FCFA';
}

export function cleanPhoneDigits(raw: string): string {
  return raw.replace(/[^\d+]/g, '');
}

export function isValidPhone(raw: string): boolean {
  const digitsOnly = raw.replace(/\D/g, '');
  return digitsOnly.length >= 8 && digitsOnly.length <= 15 && /^[0-9+\-\s]{8,20}$/.test(raw.trim());
}

/**
 * Normalizes a phone number for wa.me links.
 * 9-digit Senegalese numbers (70, 75, 76, 77, 78, 30, 33) get prefixed with 221.
 */
export function normalizePhoneForWhatsapp(raw: string): string {
  const cleaned = cleanPhoneDigits(raw).replace(/^\+/, '');
  if (cleaned.startsWith('00')) {
    return cleaned.slice(2);
  }
  if (cleaned.length === 9 && /^(7[05678]|3[03])/.test(cleaned)) {
    return `221${cleaned}`;
  }
  return cleaned;
}

export function formatPhoneDisplay(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  const local = digits.startsWith('221') && digits.length === 12 ? digits.slice(3) : digits;
  if (local.length === 9) {
    return `${local.slice(0, 2)} ${local.slice(2, 5)} ${local.slice(5, 7)} ${local.slice(7, 9)}`;
  }
  return raw.trim();
}

export function buildTelHref(raw: string): string {
  const intl = normalizePhoneForWhatsapp(raw);
  return `tel:+${intl}`;
}

export function buildMapsUrl(room: Pick<Room, 'neighborhood' | 'locationDetails' | 'locationCoords'>): string {
  if (room.locationCoords && room.locationCoords.trim()) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(room.locationCoords.trim())}`;
  }
  const query = [room.locationDetails, room.neighborhood, 'Kolda, Sénégal']
    .filter((s) => Boolean(s && s.trim()))
    .join(', ');
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/**
 * Public WhatsApp share text for a room/house: always routes contact to 77 938 52 43
 * without exposing the landlord's personal phone or any commission details.
 */
export function buildRoomShareText(room: Room, appUrl: string): string {
  const nightLine =
    room.priceNightFcfa > 0 ? ` · ${formatFcfa(room.priceNightFcfa)} / nuit` : '';
  const statusLine = room.available ? 'Disponible maintenant' : 'Actuellement occupée';
  const locationLine = room.locationDetails
    ? `Localisation : ${room.neighborhood} (${room.locationDetails})`
    : `Localisation : ${room.neighborhood}`;
  const mapsLine =
    room.locationCoords || room.locationDetails
      ? `Position Maps : ${buildMapsUrl(room)}`
      : '';

  return [
    `*Le Labyrinthe Kolda — ${room.title}*`,
    `Catégorie : ${ROOM_CATEGORY_LABELS[room.category]}`,
    locationLine,
    mapsLine,
    `Tarif : ${formatFcfa(room.priceMonthFcfa)} / mois${nightLine}`,
    `Surface : ${room.surfaceM2} m² · Capacité : ${room.capacity} pers. · ${statusLine}`,
    room.amenities.length > 0 ? `Équipements : ${room.amenities.join(', ')}` : '',
    `Contacter pour visiter / louer : +221 ${COORDINATOR_WHATSAPP_DISPLAY}`,
    `Voir l'annonce : ${appUrl}`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildRoomShareUrl(room: Room, appUrl: string): string {
  return `https://wa.me/?text=${encodeURIComponent(buildRoomShareText(room, appUrl))}`;
}

export function buildSmsHref(raw: string, body: string): string {
  const intl = normalizePhoneForWhatsapp(raw);
  return `sms:+${intl}?body=${encodeURIComponent(body)}`;
}

/**
 * Formats the complete content of a listing/publication cleanly so it can be sent
 * in Direct Chat (under 1000 chars), WhatsApp, or SMS.
 */
export function buildFullListingMessage(
  room: Room,
  appUrl?: string,
  options?: { header?: string; footer?: string; maxLen?: number }
): string {
  const maxLen = options?.maxLen ?? 980;
  const nightLine =
    room.priceNightFcfa > 0 ? ` · ${formatFcfa(room.priceNightFcfa)} / nuit` : '';
  const statusLine = room.available ? 'Disponible' : 'Occupée';
  const locationLine = room.locationDetails
    ? `${room.neighborhood} (${room.locationDetails})`
    : room.neighborhood;
  const resolvedUrl = appUrl ? resolvePublicShareUrl(appUrl) : '';
  const mapsLine =
    room.locationCoords || room.locationDetails
      ? `Maps : ${buildMapsUrl(room)}`
      : '';

  const build = (descMax: number): string => {
    const cleanDesc = (room.description || '').replace(/\s+/g, ' ').trim();
    const descLine =
      cleanDesc && descMax > 0
        ? cleanDesc.length > descMax
          ? `${cleanDesc.slice(0, Math.max(0, descMax - 1)).trim()}…`
          : cleanDesc
        : '';

    return [
      options?.header || '',
      `📢 ${room.title}`,
      `Catégorie : ${ROOM_CATEGORY_LABELS[room.category]}`,
      `Quartier : ${locationLine}`,
      `Prix : ${formatFcfa(room.priceMonthFcfa)} / mois${nightLine}`,
      `Détails : ${room.surfaceM2} m² · ${room.capacity} pers. · ${statusLine}`,
      room.amenities.length > 0 ? `Équipements : ${room.amenities.join(', ')}` : '',
      descLine ? `Description : ${descLine}` : '',
      mapsLine,
      resolvedUrl ? `Lien : ${resolvedUrl}` : '',
      options?.footer || '',
    ]
      .filter(Boolean)
      .join('\n');
  };

  let text = build(420);
  if (text.length > maxLen) {
    text = build(180);
  }
  if (text.length > maxLen) {
    text = build(0);
  }
  return text.slice(0, maxLen);
}

/**
 * Routes any renter who clicks "Contacter" on a room directly to 77 938 52 43 first
 * with the ENTIRE listing content pre-filled.
 */
export function buildCoordinatorContactUrl(room?: Room, appUrl?: string): string {
  const text = room
    ? buildFullListingMessage(room, appUrl, {
        header: `Bonjour Le Labyrinthe Kolda, je suis intéressé(e) par cette annonce et je souhaite visiter :`,
        footer: `Merci de me confirmer la disponibilité.`,
        maxLen: 1800,
      })
    : `Bonjour Le Labyrinthe Kolda, je recherche une chambre ou une maison à louer à Kolda.`;
  return `https://wa.me/${COORDINATOR_WHATSAPP_INTL}?text=${encodeURIComponent(text)}`;
}

/**
 * For landlords/owners during publication/registration to contact the coordinator on WhatsApp.
 */
export function buildLandlordToCoordinatorUrl(roomTitle?: string, contactPhone?: string): string {
  const text = [
    `Bonjour Le Labyrinthe Kolda (${COORDINATOR_WHATSAPP_DISPLAY}), je souhaite proposer une chambre/maison à louer sur l'application.`,
    roomTitle ? `• Bien : ${roomTitle}` : '',
    contactPhone ? `• Mon numéro : ${formatPhoneDisplay(contactPhone)}` : '',
  ]
    .filter(Boolean)
    .join('\n');
  return `https://wa.me/${COORDINATOR_WHATSAPP_INTL}?text=${encodeURIComponent(text)}`;
}

function getLandlordPropertyPhrase(category: Room['category']): string {
  switch (category) {
    case 'chambre_simple':
      return 'votre chambre simple';
    case 'chambre_ventilee':
      return 'votre chambre ventilée';
    case 'chambre_climatisee':
      return 'votre chambre climatisée';
    case 'studio_meuble':
      return 'votre studio meublé';
    case 'suite_familiale':
      return 'votre suite familiale';
    case 'maison':
      return 'votre maison / appartement';
    default:
      return 'votre logement';
  }
}

/**
 * Admin-only: direct WhatsApp link to the room owner sending the ENTIRE listing.
 * Always reminds owner to route clients through Le Labyrinthe Kolda (77 938 52 43).
 */
export function buildAdminToLandlordWhatsappUrl(room: Room, appUrl?: string): string {
  const intl = normalizePhoneForWhatsapp(room.contactPhone);
  const greeting = room.contactName?.trim()
    ? `Bonjour ${room.contactName.trim()}`
    : 'Bonjour';
  const propertyPhrase = getLandlordPropertyPhrase(room.category);
  const text = buildFullListingMessage(room, appUrl, {
    header: `${greeting}, ici Le Labyrinthe Kolda (${COORDINATOR_WHATSAPP_DISPLAY}). Une personne est intéressée par ${propertyPhrase} ci-dessous :`,
    footer: `Merci de passer uniquement par notre numéro officiel ${COORDINATOR_WHATSAPP_DISPLAY} pour organiser la visite.`,
    maxLen: 1800,
  });
  return `https://wa.me/${intl}?text=${encodeURIComponent(text)}`;
}

/**
 * Admin-only: direct SMS link to the room owner sending the ENTIRE listing.
 */
export function buildAdminToLandlordSmsUrl(room: Room, appUrl?: string): string {
  const greeting = room.contactName?.trim()
    ? `Bonjour ${room.contactName.trim()}`
    : 'Bonjour';
  const propertyPhrase = getLandlordPropertyPhrase(room.category);
  const text = buildFullListingMessage(room, appUrl, {
    header: `${greeting}, ici Le Labyrinthe Kolda (${COORDINATOR_WHATSAPP_DISPLAY}). Une personne est intéressée par ${propertyPhrase} ci-dessous :`,
    footer: `Merci de passer uniquement par notre numéro officiel ${COORDINATOR_WHATSAPP_DISPLAY} pour organiser la visite.`,
    maxLen: 1200,
  });
  return buildSmsHref(room.contactPhone, text);
}

/**
 * Admin-only: full listing message sent automatically in Direct Chat to the listing creator/owner.
 */
export function buildAdminToLandlordChatMessage(room: Room, appUrl?: string): string {
  const displayName = (room.contactName || room.ownerName || '').trim();
  const greeting = displayName ? `Bonjour ${displayName}` : 'Bonjour';
  const propertyPhrase = getLandlordPropertyPhrase(room.category);
  return buildFullListingMessage(room, appUrl, {
    header: `${greeting}, ici Le Labyrinthe Kolda (${COORDINATOR_WHATSAPP_DISPLAY}). Une personne est intéressée par ${propertyPhrase} ci-dessous :`,
    footer: `Merci de me confirmer la disponibilité (tout échange reste centralisé via le ${COORDINATOR_WHATSAPP_DISPLAY}).`,
    maxLen: 980,
  });
}

export interface AdminLandlordTemplate {
  id: string;
  label: string;
  text: string;
}

/**
 * Admin-only reusable quick-reply templates for coordinating visits with landlords in Direct Chat.
 */
export function buildAdminLandlordTemplates(
  ownerName?: string,
  roomTitle?: string
): AdminLandlordTemplate[] {
  const cleanName = (ownerName || '').trim();
  const safeName =
    cleanName && cleanName.toLowerCase() !== 'membre' ? cleanName : '';
  const greeting = safeName ? `Bonjour ${safeName}` : 'Bonjour';
  const cleanRoom = (roomTitle || '').trim();
  const roomPart = cleanRoom ? ` de « ${cleanRoom} »` : '';
  const propertyRef = cleanRoom ? `« ${cleanRoom} »` : 'votre logement';
  const propertySubject = cleanRoom ? `« ${cleanRoom} »` : 'Votre logement';

  return [
    {
      id: 'dispo_visite',
      label: 'Dispo visite',
      text: `${greeting}, si vous êtes disponible pour une visite${roomPart}, merci de me faire signe ici dans le chat, sur WhatsApp ou par appel direct au ${COORDINATOR_WHATSAPP_DISPLAY}. Merci d’avance !`,
    },
    {
      id: 'client_interesse',
      label: 'Client intéressé',
      text: `${greeting}, une personne est intéressée par ${propertyRef}. Pouvez-vous me confirmer s’il est toujours disponible ? Merci de me répondre ici, sur WhatsApp ou par appel au ${COORDINATOR_WHATSAPP_DISPLAY}.`,
    },
    {
      id: 'confirmation_visite',
      label: 'Confirmation visite',
      text: `${greeting}, je reviens vers vous pour confirmer votre disponibilité pour la visite${roomPart}. En cas d’empêchement, merci de me prévenir ici ou au ${COORDINATOR_WHATSAPP_DISPLAY}.`,
    },
    {
      id: 'toujours_libre',
      label: 'Toujours libre ?',
      text: `${greeting}, ${propertySubject} est-il toujours libre ? Si oui, faites-moi signe ici, sur WhatsApp ou par appel direct au ${COORDINATOR_WHATSAPP_DISPLAY} pour organiser la suite.`,
    },
  ];
}

/**
 * Generates a WhatsApp link targeting the USER'S OWN WhatsApp number (never 779385243)
 * so they send/confirm their 6-digit verification code on their own WhatsApp account.
 */
export function buildOwnWhatsappVerificationUrl(
  ownPhone: string,
  code: string,
  fullName?: string
): string {
  const targetIntl = normalizePhoneForWhatsapp(ownPhone);
  const identityLine = fullName?.trim() ? ` pour ${fullName.trim()}` : '';
  const text = `Code de vérification Le Labyrinthe Kolda${identityLine} : ${code}\nSaisissez ce code sur l'application pour confirmer votre numéro (${formatPhoneDisplay(ownPhone)}).`;
  return `https://wa.me/${targetIntl}?text=${encodeURIComponent(text)}`;
}

/**
 * Allows a landlord to respond to an interest alert by messaging ONLY the coordinator (77 938 52 43),
 * keeping renter and landlord separated until the coordinator arranges the visit.
 */
export function buildCoordinatorInterestResponseUrl(notif: UserNotification): string {
  const durationLabel =
    notif.rentalDuration === 'info'
      ? ''
      : RENTAL_DURATION_LABELS[notif.rentalDuration];
  const text = [
    `Bonjour Le Labyrinthe Kolda (${COORDINATOR_WHATSAPP_DISPLAY}), je réponds à la notification sur mon espace :`,
    `• Logement : ${notif.roomTitle}`,
    `• Demandeur intéressé : ${notif.renterFirstName}`,
    durationLabel ? `• Formule : ${durationLabel}` : '',
    `Mon bien est disponible pour organiser une visite via votre intermédiaire.`,
  ]
    .filter(Boolean)
    .join('\n');
  return `https://wa.me/${COORDINATOR_WHATSAPP_INTL}?text=${encodeURIComponent(text)}`;
}

/**
 * Sends a copy of an anonymized interest alert to the user's OWN WhatsApp number
 * without exposing any renter phone number.
 */
export function buildOwnWhatsappAlertCopyUrl(
  ownPhone: string,
  notif: UserNotification
): string {
  const targetIntl = normalizePhoneForWhatsapp(ownPhone);
  const durationLabel =
    notif.rentalDuration === 'info'
      ? 'Information'
      : RENTAL_DURATION_LABELS[notif.rentalDuration];
  const text = [
    `*Alerte Le Labyrinthe Kolda*`,
    `Logement : ${notif.roomTitle}`,
    `Personne intéressée : ${notif.renterFirstName} (${durationLabel})`,
    `Important : Passez par la liaison Le Labyrinthe Kolda (${COORDINATOR_WHATSAPP_DISPLAY}) pour la mise en relation.`,
  ].join('\n');
  return `https://wa.me/${targetIntl}?text=${encodeURIComponent(text)}`;
}

/**
 * Renter sends their own inquiry + phone number directly to 77 938 52 43.
 */
export function buildInquiryToCoordinatorUrl(inquiry: {
  renterName: string;
  renterPhone: string;
  roomTitle: string;
  rentalDuration: RentalInquiry['rentalDuration'];
  moveInNote: string;
}): string {
  const text = [
    `Bonjour Le Labyrinthe Kolda, je souhaite louer un logement :`,
    `• Nom : ${inquiry.renterName}`,
    `• Mon numéro : ${formatPhoneDisplay(inquiry.renterPhone)}`,
    `• Logement : ${inquiry.roomTitle}`,
    `• Durée : ${RENTAL_DURATION_LABELS[inquiry.rentalDuration]}`,
    inquiry.moveInNote.trim() ? `• Précisions : ${inquiry.moveInNote.trim()}` : '',
  ]
    .filter(Boolean)
    .join('\n');
  return `https://wa.me/${COORDINATOR_WHATSAPP_INTL}?text=${encodeURIComponent(text)}`;
}

export function buildShareInquiryUrl(inquiry: RentalInquiry): string {
  const text = [
    `*Demande de location — Le Labyrinthe Kolda*`,
    `Personne intéressée : ${inquiry.renterName}`,
    `Numéro WhatsApp / Tél : ${formatPhoneDisplay(inquiry.renterPhone)}`,
    `Logement souhaité : ${inquiry.roomTitle}`,
    `Formule : ${RENTAL_DURATION_LABELS[inquiry.rentalDuration]}`,
    inquiry.moveInNote ? `Note : ${inquiry.moveInNote}` : '',
  ]
    .filter(Boolean)
    .join('\n');
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function buildReplyToRenterUrl(inquiry: RentalInquiry): string {
  const targetIntl = normalizePhoneForWhatsapp(inquiry.renterPhone);
  const text = `Bonjour ${inquiry.renterName}, ici Le Labyrinthe Kolda (${COORDINATOR_WHATSAPP_DISPLAY}). Nous avons bien reçu votre demande pour "${inquiry.roomTitle}". Quand êtes-vous disponible pour une visite ?`;
  return `https://wa.me/${targetIntl}?text=${encodeURIComponent(text)}`;
}

export const PUBLIC_APP_URL = 'https://le-labyrinthe-kolda.vercel.app';
export const PUBLIC_APK_URL =
  'https://drive.usercontent.google.com/download?id=1EBBTqSWl842PRn2ecz1kLvXttKldI7j8&export=download&confirm=t';

export function resolvePublicShareUrl(appUrl: string): string {
  const trimmed = (appUrl || '').trim();
  if (/^https:\/\/(?!localhost|127\.0\.0\.1|ais-dev-|ais-pre-)/i.test(trimmed)) {
    return trimmed;
  }
  return PUBLIC_APP_URL;
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below for Android WebViews / restricted contexts
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function buildAppPromoShareText(appUrl: string, availableRoomsCount: number): string {
  const shareUrl = resolvePublicShareUrl(appUrl);
  return [
    `Le Labyrinthe Kolda — Chambres & Maisons à louer`,
    `${availableRoomsCount} logement${availableRoomsCount > 1 ? 's' : ''} disponible${availableRoomsCount > 1 ? 's' : ''} à Kolda (chambres, studios meublés et maisons vérifiées).`,
    `Site / Web App : ${shareUrl}`,
    `Télécharger l'APK Android : ${PUBLIC_APK_URL}`,
    `Liaison & visites WhatsApp : +221 ${COORDINATOR_WHATSAPP_DISPLAY}`,
  ].join('\n');
}

export function buildCatalogShareUrl(appUrl: string, availableRoomsCount: number): string {
  const text = buildAppPromoShareText(appUrl, availableRoomsCount);
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function buildFacebookShareUrl(appUrl: string, availableRoomsCount: number): string {
  const shareUrl = resolvePublicShareUrl(appUrl);
  const quote = buildAppPromoShareText(shareUrl, availableRoomsCount);
  return `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}&quote=${encodeURIComponent(quote)}`;
}
