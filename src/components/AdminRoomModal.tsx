import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  Camera,
  Download,
  ImagePlus,
  Lock,
  MapPin,
  MessageCircle,
  Navigation,
  X,
} from 'lucide-react';
import {
  COORDINATOR_WHATSAPP_DISPLAY,
  ROOM_CATEGORY_LABELS,
  type Room,
  type RoomCategory,
} from '../types';
import {
  captureVideoFrame,
  compressImageFile,
  triggerPhotoDownload,
} from '../utils/media';
import {
  buildLandlordToCoordinatorUrl,
  formatPhoneDisplay,
  isValidPhone,
} from '../utils/whatsapp';

interface AdminRoomModalProps {
  open: boolean;
  user: User | null;
  onClose: () => void;
  onSignIn: () => Promise<void>;
  onCreateRoom: (room: Omit<Room, 'id' | 'inFirestore'>) => Promise<void>;
}

const IMAGE_PRESETS = [
  {
    label: 'Chambre Confort Climatisée',
    url: '/src/assets/images/room_chambre_confort_1797448418451.jpg',
  },
  {
    label: 'Studio Meublé',
    url: '/src/assets/images/room_studio_meuble_1797448420476.jpg',
  },
  {
    label: 'Maison / Suite Familiale',
    url: '/src/assets/images/room_suite_familiale_1797448419506.jpg',
  },
  {
    label: 'Chambre Ventilée',
    url: '/src/assets/images/room_chambre_ventilee_1797448419444.jpg',
  },
];

const KOLDA_QUARTIERS = [
  'Sikilo, Kolda',
  'Doumassou, Kolda',
  'Gadapara, Kolda',
  'Saré Kémo, Kolda',
  'Bouna Kane, Kolda',
  'Bantancountou, Kolda',
  'Médina Chérif, Kolda',
  'Hilèle, Kolda',
];

export function AdminRoomModal({
  open,
  user,
  onClose,
  onSignIn,
  onCreateRoom,
}: AdminRoomModalProps) {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<RoomCategory>('chambre_climatisee');
  const [neighborhood, setNeighborhood] = useState('Sikilo, Kolda');
  const [locationDetails, setLocationDetails] = useState('');
  const [locationCoords, setLocationCoords] = useState('');
  const [locatingGps, setLocatingGps] = useState(false);

  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [priceMonthFcfa, setPriceMonthFcfa] = useState('45000');
  const [priceNightFcfa, setPriceNightFcfa] = useState('0');
  const [surfaceM2, setSurfaceM2] = useState('20');
  const [capacity, setCapacity] = useState('2');
  const [description, setDescription] = useState('');
  const [amenitiesText, setAmenitiesText] = useState('Climatisation, Salle d’eau privée, Wi-Fi');
  const [imageUrl, setImageUrl] = useState(IMAGE_PRESETS[0].url);
  const [isCustomPhoto, setIsCustomPhoto] = useState(false);
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);

  const [cameraOpen, setCameraOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraFileInputRef = useRef<HTMLInputElement | null>(null);
  const galleryFileInputRef = useRef<HTMLInputElement | null>(null);

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const stopCameraStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
  };

  useEffect(() => {
    if (!open) {
      stopCameraStream();
    }
    return () => {
      stopCameraStream();
    };
  }, [open]);

  if (!open) return null;

  const handleOpenCamera = async () => {
    setErrorMsg(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      cameraFileInputRef.current?.click();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      });
    } catch {
      cameraFileInputRef.current?.click();
    }
  };

  const handleSnapFromVideo = () => {
    if (!videoRef.current) return;
    try {
      const dataUrl = captureVideoFrame(videoRef.current);
      setImageUrl(dataUrl);
      setIsCustomPhoto(true);
      stopCameraStream();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur lors de la capture photo.');
    }
  };

  const handleFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    setProcessingPhoto(true);
    try {
      const compressed = await compressImageFile(file);
      setImageUrl(compressed);
      setIsCustomPhoto(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Impossible de charger l'image.");
    } finally {
      setProcessingPhoto(false);
    }
  };

  const handleDetectGps = () => {
    setErrorMsg(null);
    if (!navigator.geolocation) {
      setErrorMsg('La géolocalisation n’est pas disponible sur cet appareil.');
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude.toFixed(6);
        const lng = pos.coords.longitude.toFixed(6);
        setLocationCoords(`${lat},${lng}`);
        setLocatingGps(false);
      },
      () => {
        setErrorMsg('Position GPS refusée ou indisponible. Vous pouvez saisir le quartier et un repère.');
        setLocatingGps(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (title.trim().length < 3) {
      setErrorMsg('Le titre doit contenir au moins 3 caractères.');
      return;
    }
    if (contactName.trim().length < 2) {
      setErrorMsg('Veuillez saisir votre nom complet.');
      return;
    }
    if (!isValidPhone(contactPhone)) {
      setErrorMsg('Veuillez saisir un numéro WhatsApp / téléphone valide (ex: 77 123 45 67).');
      return;
    }
    if (neighborhood.trim().length < 2) {
      setErrorMsg('Veuillez indiquer le quartier ou la localisation à Kolda.');
      return;
    }
    if (description.trim().length < 10) {
      setErrorMsg('La description doit contenir au moins 10 caractères.');
      return;
    }
    if (!acceptedTerms) {
      setErrorMsg('Veuillez confirmer les conditions de mise en relation avant de publier.');
      return;
    }

    const month = Math.max(5000, parseInt(priceMonthFcfa, 10) || 45000);
    const night = Math.max(0, parseInt(priceNightFcfa, 10) || 0);
    const surface = Math.max(6, Math.min(1000, parseInt(surfaceM2, 10) || 18));
    const cap = Math.max(1, Math.min(20, parseInt(capacity, 10) || 2));
    const amenities = amenitiesText
      .split(',')
      .map((s) => s.trim().slice(0, 40))
      .filter(Boolean)
      .slice(0, 10);

    setSaving(true);
    try {
      await onCreateRoom({
        title: title.trim().slice(0, 100),
        category,
        neighborhood: neighborhood.trim().slice(0, 80),
        locationDetails: locationDetails.trim().slice(0, 200),
        locationCoords: locationCoords.trim().slice(0, 60),
        priceMonthFcfa: month,
        priceNightFcfa: night,
        surfaceM2: surface,
        capacity: cap,
        description: description.trim().slice(0, 800),
        amenities,
        imageUrl,
        available: true,
        contactName: contactName.trim().slice(0, 80),
        contactPhone: formatPhoneDisplay(contactPhone),
      });
      setTitle('');
      setLocationDetails('');
      setLocationCoords('');
      setContactName('');
      setContactPhone('');
      setDescription('');
      setImageUrl(IMAGE_PRESETS[0].url);
      setIsCustomPhoto(false);
      setAcceptedTerms(false);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur lors de la publication.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#14171A]/50 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-room-modal-title"
      onClick={onClose}
    >
      <div
        className="bg-white border border-[#E4E7E5] rounded-xl max-w-2xl w-full max-h-[92vh] overflow-y-auto p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-4 border-b border-[#E4E7E5]">
          <div>
            <h2 id="admin-room-modal-title" className="font-display text-xl font-semibold text-[#14171A]">
              Publier une chambre ou une maison (Espace Bailleur)
            </h2>
            <p className="text-xs text-[#525C58] mt-0.5">
              Photographiez votre bien et confiez la mise en relation à Le Labyrinthe Kolda ({COORDINATOR_WHATSAPP_DISPLAY}).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-[#525C58] hover:text-[#14171A] rounded-lg hover:bg-[#F1F3F2] cursor-pointer"
            aria-label="Fermer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {!user ? (
          <div className="py-6 space-y-5">
            <div className="p-4 bg-[#F7F8F7] border border-[#E4E7E5] rounded-xl space-y-2 text-xs text-[#525C58] leading-relaxed">
              <div className="font-semibold text-[#14171A] text-sm">
                Inscription & Mise en relation des bailleurs
              </div>
              <p>
                Lorsque vous publiez une chambre ou une maison sur Le Labyrinthe Kolda, votre numéro personnel reste confidentiel : les locataires intéressés contactent d’abord notre responsable au <strong className="font-mono text-[#14171A]">{COORDINATOR_WHATSAPP_DISPLAY}</strong> qui organise la visite et vous met en rapport avec les clients retenus.
              </p>
              <p>
                Une commission d’intermédiation (bénéfice de mise en relation convenu ensemble) s’applique uniquement lorsqu’une location est conclue grâce à la plateforme.
              </p>
            </div>

            <div className="text-center space-y-3">
              <Lock className="w-7 h-7 text-[#0F4C3A] mx-auto" aria-hidden="true" />
              <p className="text-sm font-medium text-[#14171A]">
                Connectez-vous en un clic pour photographier et publier votre chambre
              </p>
              <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={onSignIn}
                  className="px-5 py-2.5 bg-[#0F4C3A] text-white text-xs font-medium rounded-lg hover:bg-[#0B3A2C] transition-colors cursor-pointer"
                >
                  S’inscrire / Continuer avec Google
                </button>
                <a
                  href={buildLandlordToCoordinatorUrl()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#15803D] text-white text-xs font-medium rounded-lg hover:bg-[#116430] transition-colors"
                >
                  <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>WhatsApp Gestionnaire ({COORDINATOR_WHATSAPP_DISPLAY})</span>
                </a>
              </div>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-5 space-y-5">
            {/* 1. Photo Capture & Upload Section */}
            <div className="p-4 bg-[#F7F8F7] border border-[#E4E7E5] rounded-xl space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#14171A]">
                  1. Photo de la chambre ou de la maison
                </span>
                {isCustomPhoto && (
                  <button
                    type="button"
                    onClick={() => triggerPhotoDownload(imageUrl, `${title.trim() || 'logement-kolda'}.jpg`)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#0F4C3A] hover:underline cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Télécharger la photo</span>
                  </button>
                )}
              </div>

              <input
                ref={cameraFileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleFileSelected}
                className="hidden"
              />
              <input
                ref={galleryFileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileSelected}
                className="hidden"
              />

              {cameraOpen ? (
                <div className="space-y-3">
                  <div className="relative aspect-[4/3] w-full bg-[#14171A] rounded-lg overflow-hidden">
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      muted
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={stopCameraStream}
                      className="px-4 py-2 bg-white border border-[#E4E7E5] text-xs font-medium rounded-lg hover:bg-[#F1F3F2] cursor-pointer"
                    >
                      Fermer la caméra
                    </button>
                    <button
                      type="button"
                      onClick={handleSnapFromVideo}
                      className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0F4C3A] text-white text-xs font-medium rounded-lg hover:bg-[#0B3A2C] cursor-pointer"
                    >
                      <Camera className="w-4 h-4" aria-hidden="true" />
                      <span>Capturer la photo</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                  <div className="sm:col-span-5 aspect-[4/3] bg-[#E4E7E5] rounded-lg overflow-hidden border border-[#E4E7E5]">
                    <img
                      src={imageUrl}
                      alt="Aperçu du logement"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="sm:col-span-7 flex flex-col gap-2.5">
                    <button
                      type="button"
                      disabled={processingPhoto}
                      onClick={handleOpenCamera}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#0F4C3A] text-white text-xs font-medium rounded-lg hover:bg-[#0B3A2C] transition-colors cursor-pointer"
                    >
                      <Camera className="w-4 h-4" aria-hidden="true" />
                      <span>
                        {processingPhoto ? 'Traitement...' : 'Photographier la chambre'}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={processingPhoto}
                      onClick={() => galleryFileInputRef.current?.click()}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-white border border-[#E4E7E5] text-[#14171A] text-xs font-medium rounded-lg hover:bg-[#F1F3F2] transition-colors cursor-pointer"
                    >
                      <ImagePlus className="w-4 h-4 text-[#0F4C3A]" aria-hidden="true" />
                      <span>Importer depuis mon téléphone</span>
                    </button>

                    <select
                      aria-label="Ou choisir une photo type"
                      value={isCustomPhoto ? '' : imageUrl}
                      onChange={(e) => {
                        if (e.target.value) {
                          setImageUrl(e.target.value);
                          setIsCustomPhoto(false);
                        }
                      }}
                      className="px-3 py-2 bg-white border border-[#E4E7E5] rounded-lg text-xs text-[#525C58]"
                    >
                      <option value="">
                        {isCustomPhoto ? 'Photo personnelle chargée' : 'Ou choisir un aperçu modèle'}
                      </option>
                      {IMAGE_PRESETS.map((p) => (
                        <option key={p.url} value={p.url}>
                          Modèle : {p.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </div>

            {/* 2. Landlord Confidential Contact */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#14171A] mb-1">
                  Votre nom (confidentiel, pour le gestionnaire)
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder="Ex: Amadou Baldé"
                  className="w-full px-3 py-2 border border-[#E4E7E5] rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#14171A] mb-1">
                  Votre numéro WhatsApp / Tél (confidentiel)
                </label>
                <input
                  type="tel"
                  required
                  maxLength={20}
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  placeholder="Ex: 77 123 45 67"
                  className="w-full px-3 py-2 border border-[#E4E7E5] rounded-lg font-mono text-sm tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#14171A] mb-1">
                  Titre de la chambre ou maison
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ex: Maison 3 pièces ou Chambre climatisée"
                  className="w-full px-3 py-2 border border-[#E4E7E5] rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#14171A] mb-1">Type de bien</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as RoomCategory)}
                  className="w-full px-3 py-2 border border-[#E4E7E5] rounded-lg text-sm"
                >
                  {Object.entries(ROOM_CATEGORY_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* 3. Location Section */}
            <div className="p-4 bg-[#F7F8F7] border border-[#E4E7E5] rounded-xl space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#14171A]">
                  <MapPin className="w-3.5 h-3.5 text-[#0F4C3A]" aria-hidden="true" />
                  <span>Localisation de la chambre ou maison</span>
                </span>
                <button
                  type="button"
                  onClick={handleDetectGps}
                  disabled={locatingGps}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#E4E7E5] text-xs font-medium text-[#0F4C3A] rounded-lg hover:bg-[#F1F3F2] cursor-pointer"
                >
                  <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{locatingGps ? 'Localisation...' : 'Ma position GPS'}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#14171A] mb-1">
                    Quartier à Kolda
                  </label>
                  <input
                    type="text"
                    list="kolda-quartiers"
                    required
                    value={neighborhood}
                    onChange={(e) => setNeighborhood(e.target.value)}
                    placeholder="Ex: Sikilo, Kolda"
                    className="w-full px-3 py-2 bg-white border border-[#E4E7E5] rounded-lg text-sm"
                  />
                  <datalist id="kolda-quartiers">
                    {KOLDA_QUARTIERS.map((q) => (
                      <option key={q} value={q} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#14171A] mb-1">
                    Repère précis / Adresse
                  </label>
                  <input
                    type="text"
                    maxLength={200}
                    value={locationDetails}
                    onChange={(e) => setLocationDetails(e.target.value)}
                    placeholder="Ex: Derrière la station, 2e rue à gauche"
                    className="w-full px-3 py-2 bg-white border border-[#E4E7E5] rounded-lg text-sm"
                  />
                </div>
              </div>

              {locationCoords && (
                <div className="text-xs text-[#0F4C3A] font-mono tabular-nums flex items-center justify-between gap-2">
                  <span>Position GPS enregistrée : {locationCoords}</span>
                  <button
                    type="button"
                    onClick={() => setLocationCoords('')}
                    className="font-sans text-[#525C58] hover:text-[#14171A] underline cursor-pointer"
                  >
                    Effacer
                  </button>
                </div>
              )}
            </div>

            {/* 4. Price & Specs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#14171A] mb-1">Prix / mois (FCFA)</label>
                <input
                  type="number"
                  min={5000}
                  required
                  value={priceMonthFcfa}
                  onChange={(e) => setPriceMonthFcfa(e.target.value)}
                  className="w-full px-3 py-2 border border-[#E4E7E5] rounded-lg font-mono text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#14171A] mb-1">Prix / nuit (FCFA)</label>
                <input
                  type="number"
                  min={0}
                  value={priceNightFcfa}
                  onChange={(e) => setPriceNightFcfa(e.target.value)}
                  className="w-full px-3 py-2 border border-[#E4E7E5] rounded-lg font-mono text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#14171A] mb-1">Surface (m²)</label>
                <input
                  type="number"
                  min={6}
                  max={1000}
                  value={surfaceM2}
                  onChange={(e) => setSurfaceM2(e.target.value)}
                  className="w-full px-3 py-2 border border-[#E4E7E5] rounded-lg font-mono text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#14171A] mb-1">Personnes</label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={capacity}
                  onChange={(e) => setCapacity(e.target.value)}
                  className="w-full px-3 py-2 border border-[#E4E7E5] rounded-lg font-mono text-sm tabular-nums"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#14171A] mb-1">
                Équipements (séparés par des virgules)
              </label>
              <input
                type="text"
                value={amenitiesText}
                onChange={(e) => setAmenitiesText(e.target.value)}
                className="w-full px-3 py-2 border border-[#E4E7E5] rounded-lg text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#14171A] mb-1">
                Description complète de la chambre ou maison
              </label>
              <textarea
                rows={3}
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Décrivez l'état du logement, eau/électricité, cour, accès et conditions de location..."
                className="w-full px-3 py-2 border border-[#E4E7E5] rounded-lg text-sm resize-none"
              />
            </div>

            {/* 5. Landlord Brokerage Terms & Direct WhatsApp */}
            <div className="p-4 bg-[#F7F8F7] border border-[#E4E7E5] rounded-xl space-y-3">
              <div className="text-xs font-semibold text-[#14171A]">
                Conditions de mise en relation (réservé aux propriétaires)
              </div>
              <p className="text-xs text-[#525C58] leading-relaxed">
                Les locataires contactent d’abord le gestionnaire au{' '}
                <strong className="font-mono text-[#14171A]">{COORDINATOR_WHATSAPP_DISPLAY}</strong> pour vérifier le besoin et planifier la visite. Une commission d’intermédiation (bénéfice de mise en relation convenu) s’applique lorsque la location est conclue.
              </p>
              <label className="flex items-start gap-2.5 text-xs text-[#14171A] cursor-pointer">
                <input
                  type="checkbox"
                  checked={acceptedTerms}
                  onChange={(e) => setAcceptedTerms(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#0F4C3A] rounded"
                />
                <span>
                  J’accepte la mise en relation via Le Labyrinthe Kolda ({COORDINATOR_WHATSAPP_DISPLAY}) et les conditions de commission sur location réussie.
                </span>
              </label>
              <div>
                <a
                  href={buildLandlordToCoordinatorUrl(title.trim(), contactPhone.trim())}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#15803D] hover:underline"
                >
                  <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Discuter d’abord avec le gestionnaire sur WhatsApp ({COORDINATOR_WHATSAPP_DISPLAY})</span>
                </a>
              </div>
            </div>

            {errorMsg && (
              <p className="text-xs font-medium text-[#8C3B2B]" role="alert">
                {errorMsg}
              </p>
            )}

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 bg-[#F1F3F2] text-[#14171A] text-xs font-medium rounded-lg hover:bg-[#E4E7E5] cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={saving || processingPhoto}
                className="px-5 py-2.5 bg-[#0F4C3A] text-white text-xs font-medium rounded-lg hover:bg-[#0B3A2C] disabled:opacity-60 cursor-pointer"
              >
                {saving ? 'Publication...' : 'Publier sur l’application'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
