import { useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  MessageCircle,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import {
  formatFirebaseAuthError,
  getPublicDisplayEmail,
  isUserVerified,
  normalizeE164Phone,
  reloadCurrentUser,
  resendCurrentUserVerificationEmail,
  sendPasswordResetToEmail,
  signInWithEmailPassword,
  signInWithPhonePassword,
  signUpWithEmailPassword,
  signUpWithPhoneWhatsapp,
} from '../firebase';
import {
  COORDINATOR_WHATSAPP_DISPLAY,
  HERO_IMAGE_PATH,
  KOLDA_QUARTIERS,
  SENEGAL_REGIONS,
  type UserAuthMethod,
  type UserRole,
} from '../types';
import {
  clampToMaxDigits,
  countDigits,
  hasTooManyDigits,
  MAX_ALLOWED_DIGITS,
} from '../utils/textGuard';
import {
  buildCoordinatorContactUrl,
  buildOwnWhatsappVerificationUrl,
  formatFcfa,
  formatPhoneDisplay,
  isValidPhone,
} from '../utils/whatsapp';
import { PWAInstallButton } from './PWAInstallButton';
import { SocialShareStrip } from './SocialShareStrip';

export interface ProfileRegistrationPayload {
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
}

interface WelcomeGateProps {
  user: User | null;
  needsProfileCompletion: boolean;
  availableCount: number;
  minPriceFcfa: number;
  appUrl?: string;
  authError: string | null;
  onSignInGoogle: (intent?: UserRole) => Promise<void>;
  onCompleteRegistration: (
    signedUser: User,
    profilePayload: ProfileRegistrationPayload
  ) => Promise<void>;
  onAuthSuccess: (user: User) => void;
  onSignOut: () => Promise<void>;
  onOpenPrivacy: () => void;
}

function splitDisplayName(displayName: string | null | undefined): {
  firstName: string;
  lastName: string;
} {
  const cleaned = (displayName || '').trim();
  if (!cleaned) return { firstName: '', lastName: '' };
  const parts = cleaned.split(/\s+/);
  if (parts.length === 1) return { firstName: parts[0], lastName: '' };
  return {
    firstName: parts[0],
    lastName: parts.slice(1).join(' '),
  };
}

export function WelcomeGate({
  user,
  needsProfileCompletion,
  availableCount,
  minPriceFcfa,
  appUrl,
  authError,
  onSignInGoogle,
  onCompleteRegistration,
  onAuthSuccess,
  onSignOut,
  onOpenPrivacy,
}: WelcomeGateProps) {
  const resolvedAppUrl =
    appUrl ||
    (typeof window !== 'undefined'
      ? window.location.origin
      : 'https://le-labyrinthe-kolda.vercel.app');
  const [mode, setMode] = useState<'login' | 'signup' | 'forgot'>('login');
  const [method, setMethod] = useState<'whatsapp' | 'email'>('whatsapp');
  const [recoveryMethod, setRecoveryMethod] = useState<'email' | 'whatsapp'>('email');
  const [roleIntent, setRoleIntent] = useState<UserRole>('locataire');

  // Sign-up / Unique Profile fields
  const initialNames = splitDisplayName(user?.displayName);
  const [firstName, setFirstName] = useState(initialNames.firstName);
  const [lastName, setLastName] = useState(initialNames.lastName);
  const [region, setRegion] = useState('Kolda');
  const [neighborhoodSelect, setNeighborhoodSelect] = useState('Sikilo, Kolda');
  const [customNeighborhood, setCustomNeighborhood] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [birthPlace, setBirthPlace] = useState('');

  // Credentials
  const [phoneInput, setPhoneInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Own-WhatsApp 6-digit verification state (NEVER routed to 779385243)
  const [waCodeGenerated, setWaCodeGenerated] = useState<string | null>(null);
  const [waPhoneTarget, setWaPhoneTarget] = useState('');
  const [waCodeInput, setWaCodeInput] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localSuccess, setLocalSuccess] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  const resetFeedback = () => {
    setLocalError(null);
    setLocalSuccess(null);
  };

  const resetWhatsappVerification = () => {
    setWaCodeGenerated(null);
    setWaPhoneTarget('');
    setWaCodeInput('');
  };

  const resolvedNeighborhood = (): string => {
    if (region !== 'Kolda' || neighborhoodSelect === 'Autre quartier') {
      return customNeighborhood.trim();
    }
    return neighborhoodSelect;
  };

  const validateProfileFields = (): string | null => {
    if (firstName.trim().length < 2) {
      return 'Veuillez saisir votre prénom (au moins 2 caractères).';
    }
    if (lastName.trim().length < 2) {
      return 'Veuillez saisir votre nom de famille.';
    }
    if (hasTooManyDigits(`${firstName.trim()}${lastName.trim()}`)) {
      return `Votre nom complet ne peut pas contenir plus de ${MAX_ALLOWED_DIGITS} chiffres (aucun numéro de téléphone autorisé).`;
    }
    if (!region.trim()) {
      return 'Veuillez sélectionner votre région.';
    }
    if (resolvedNeighborhood().length < 2) {
      return 'Veuillez préciser votre quartier de résidence.';
    }
    if (!birthDate || birthDate.trim().length < 4) {
      return 'Veuillez indiquer votre date de naissance.';
    }
    if (birthPlace.trim().length < 2) {
      return 'Veuillez indiquer votre lieu de naissance.';
    }
    return null;
  };

  const handleGenerateOwnWhatsappCode = (targetPhone: string, context: 'signup' | 'profile' | 'recovery') => {
    resetFeedback();
    if (context === 'signup') {
      const profileErr = validateProfileFields();
      if (profileErr) {
        setLocalError(profileErr);
        return;
      }
      if (passwordInput.length < 6) {
        setLocalError('Choisissez un mot de passe d’au moins 6 caractères avant de vérifier votre WhatsApp.');
        return;
      }
      if (passwordInput !== confirmPasswordInput) {
        setLocalError('Les deux mots de passe ne correspondent pas. Vérifiez votre saisie.');
        return;
      }
    }

    if (!isValidPhone(targetPhone)) {
      setLocalError('Numéro WhatsApp invalide. Exemple : 77 123 45 67 ou +221 77 123 45 67.');
      return;
    }

    const e164 = normalizeE164Phone(targetPhone);
    if (!/^\+[1-9]\d{7,14}$/.test(e164)) {
      setLocalError('Format de numéro non reconnu. Vérifiez les chiffres saisis.');
      return;
    }

    const randomBuffer = new Uint32Array(1);
    crypto.getRandomValues(randomBuffer);
    const generated = String(100000 + (randomBuffer[0] % 900000));
    setWaCodeGenerated(generated);
    setWaPhoneTarget(formatPhoneDisplay(targetPhone));
    setWaCodeInput('');
    setLocalSuccess(
      `Cliquez sur le bouton vert ci-dessous pour ouvrir votre code de confirmation à 6 chiffres dans VOTRE WhatsApp (${formatPhoneDisplay(targetPhone)}). La certification officielle du numéro est validée par l’équipe.`
    );
  };

  const handleConfirmWhatsappSignup = async (e: FormEvent) => {
    e.preventDefault();
    resetFeedback();

    const profileErr = validateProfileFields();
    if (profileErr) {
      setLocalError(profileErr);
      return;
    }
    if (passwordInput.length < 6) {
      setLocalError('Le mot de passe doit contenir au moins 6 caractères.');
      return;
    }
    if (passwordInput !== confirmPasswordInput) {
      setLocalError('Les deux mots de passe ne correspondent pas. Vérifiez votre saisie.');
      return;
    }
    if (!waCodeGenerated) {
      setLocalError('Générez d’abord votre code de vérification sur votre WhatsApp.');
      return;
    }
    if (waCodeInput.trim() !== waCodeGenerated) {
      setLocalError('Le code à 6 chiffres saisi ne correspond pas au code envoyé sur votre WhatsApp.');
      return;
    }

    setSubmitting(true);
    try {
      const fullName = `${firstName.trim()} ${lastName.trim()}`.trim();
      const createdUser = await signUpWithPhoneWhatsapp(
        phoneInput,
        passwordInput,
        fullName
      );
      await onCompleteRegistration(createdUser, {
        uid: createdUser.uid,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        region: region.trim(),
        neighborhood: resolvedNeighborhood(),
        birthDate: birthDate.trim(),
        birthPlace: birthPlace.trim(),
        phone: formatPhoneDisplay(phoneInput),
        email: '',
        authMethod: 'whatsapp',
        phoneVerified: false,
        photoUrl: '',
        role: roleIntent,
      });
      resetWhatsappVerification();
      onAuthSuccess(createdUser);
    } catch (err) {
      setLocalError(formatFirebaseAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleEmailSignup = async (e: FormEvent) => {
    e.preventDefault();
    resetFeedback();

    const profileErr = validateProfileFields();
    if (profileErr) {
      setLocalError(profileErr);
      return;
    }
    const trimmedEmail = emailInput.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setLocalError('Veuillez saisir une adresse Gmail ou e-mail valide.');
      return;
    }
    if (passwordInput.length < 6) {
      setLocalError('Le mot de passe doit contenir au moins 6 caractères.');
      return;
    }
    if (passwordInput !== confirmPasswordInput) {
      setLocalError('Les deux mots de passe ne correspondent pas. Vérifiez votre saisie.');
      return;
    }

    setSubmitting(true);
    try {
      const fullName = `${firstName.trim()} ${lastName.trim()}`.trim();
      const createdUser = await signUpWithEmailPassword(
        trimmedEmail,
        passwordInput,
        fullName
      );
      await onCompleteRegistration(createdUser, {
        uid: createdUser.uid,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        region: region.trim(),
        neighborhood: resolvedNeighborhood(),
        birthDate: birthDate.trim(),
        birthPlace: birthPlace.trim(),
        phone: isValidPhone(phoneInput) ? formatPhoneDisplay(phoneInput) : '',
        email: trimmedEmail,
        authMethod: 'email',
        phoneVerified: false,
        photoUrl: '',
        role: roleIntent,
      });
      setLocalSuccess(
        `Lien de confirmation envoyé à ${trimmedEmail}. Validez votre e-mail puis cliquez sur « J’ai validé mon e-mail ».`
      );
    } catch (err) {
      setLocalError(formatFirebaseAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleLoginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    resetFeedback();

    if (method === 'whatsapp') {
      if (!isValidPhone(phoneInput)) {
        setLocalError('Saisissez un numéro WhatsApp valide (ex: 77 123 45 67).');
        return;
      }
      if (passwordInput.length < 6) {
        setLocalError('Entrez votre mot de passe (6 caractères minimum).');
        return;
      }
      setSubmitting(true);
      try {
        const loggedUser = await signInWithPhonePassword(phoneInput, passwordInput);
        onAuthSuccess(loggedUser);
      } catch (err) {
        setLocalError(formatFirebaseAuthError(err));
      } finally {
        setSubmitting(false);
      }
    } else {
      const trimmedEmail = emailInput.trim();
      if (!trimmedEmail || !trimmedEmail.includes('@')) {
        setLocalError('Veuillez saisir une adresse Gmail ou e-mail valide.');
        return;
      }
      if (passwordInput.length < 6) {
        setLocalError('Entrez votre mot de passe (6 caractères minimum).');
        return;
      }
      setSubmitting(true);
      try {
        const loggedUser = await signInWithEmailPassword(trimmedEmail, passwordInput);
        onAuthSuccess(loggedUser);
      } catch (err) {
        setLocalError(formatFirebaseAuthError(err));
      } finally {
        setSubmitting(false);
      }
    }
  };

  const handleCompleteProfileForSignedUser = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    resetFeedback();

    const profileErr = validateProfileFields();
    if (profileErr) {
      setLocalError(profileErr);
      return;
    }

    if (phoneInput.trim() && !isValidPhone(phoneInput)) {
      setLocalError('Le numéro saisi est invalide (laissez vide ou entrez un numéro sénégalais/international).');
      return;
    }

    setSubmitting(true);
    try {
      const publicEmail = getPublicDisplayEmail(user);
      await onCompleteRegistration(user, {
        uid: user.uid,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        region: region.trim(),
        neighborhood: resolvedNeighborhood(),
        birthDate: birthDate.trim(),
        birthPlace: birthPlace.trim(),
        phone: isValidPhone(phoneInput) ? formatPhoneDisplay(phoneInput) : '',
        email: publicEmail,
        authMethod: publicEmail ? 'google' : 'whatsapp',
        phoneVerified: false,
        photoUrl: user.photoURL || '',
        role: roleIntent,
      });
      onAuthSuccess(user);
    } catch (err) {
      setLocalError(formatFirebaseAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendResetEmail = async (e: FormEvent) => {
    e.preventDefault();
    resetFeedback();
    const trimmedEmail = emailInput.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setLocalError('Entrez votre adresse Gmail ou e-mail pour recevoir le lien.');
      return;
    }

    setSubmitting(true);
    try {
      await sendPasswordResetToEmail(trimmedEmail);
      setLocalSuccess(
        `Un e-mail de réinitialisation vient d’être envoyé à ${trimmedEmail}. Vérifiez aussi vos spams.`
      );
    } catch (err) {
      setLocalError(formatFirebaseAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleAction = async () => {
    if (submitting) return;
    resetFeedback();
    setSubmitting(true);
    try {
      await onSignInGoogle(mode === 'signup' ? roleIntent : undefined);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckVerified = async () => {
    resetFeedback();
    setSubmitting(true);
    try {
      const updated = await reloadCurrentUser();
      if (updated && isUserVerified(updated)) {
        onAuthSuccess(updated);
      } else {
        setLocalError(
          'Adresse e-mail pas encore validée. Cliquez sur le lien reçu dans votre boîte Gmail puis réessayez.'
        );
      }
    } catch (err) {
      setLocalError(formatFirebaseAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    resetFeedback();
    setSubmitting(true);
    try {
      await resendCurrentUserVerificationEmail();
      setLocalSuccess('Nouvel e-mail de vérification envoyé ! Consultez votre boîte mail.');
    } catch (err) {
      setLocalError(formatFirebaseAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const displayedError = localError || authError;
  const awaitingEmailVerification = Boolean(user && !isUserVerified(user));
  const awaitingProfileSetup = Boolean(
    user && isUserVerified(user) && needsProfileCompletion
  );

  const ownWhatsappUrl =
    waCodeGenerated && phoneInput.trim()
      ? buildOwnWhatsappVerificationUrl(
          phoneInput,
          waCodeGenerated,
          `${firstName} ${lastName}`.trim()
        )
      : '';

  const recoveryToCoordinatorUrl =
    waCodeGenerated && waCodeInput.trim() === waCodeGenerated
      ? `https://wa.me/221779385243?text=${encodeURIComponent(
          `Bonjour Le Labyrinthe Kolda (${COORDINATOR_WHATSAPP_DISPLAY}), j'ai vérifié mon propre numéro WhatsApp (${waPhoneTarget}) et je souhaite réinitialiser mon mot de passe.`
        )}`
      : '';

  const renderIdentityFields = (idPrefix: string) => (
    <div className="space-y-2.5 sm:space-y-3">
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
        <div className="min-w-0">
          <label
            htmlFor={`${idPrefix}-firstname`}
            className="block text-[11px] sm:text-xs font-medium text-lk-ink mb-1 truncate"
          >
            Prénom
          </label>
          <input
            id={`${idPrefix}-firstname`}
            type="text"
            required
            value={firstName}
            onChange={(e) => {
              const remaining = Math.max(0, MAX_ALLOWED_DIGITS - countDigits(lastName));
              setFirstName(clampToMaxDigits(e.target.value, remaining));
            }}
            placeholder="Ex : Moussa"
            className="w-full min-w-0 px-2.5 sm:px-3 py-2 bg-lk-canvas-alt border border-lk-border focus:bg-lk-surface rounded-xl text-[13px] sm:text-sm text-lk-ink placeholder:text-lk-ink-subtle focus:outline-none focus:border-lk-accent-line"
          />
        </div>
        <div className="min-w-0">
          <label
            htmlFor={`${idPrefix}-lastname`}
            className="block text-[11px] sm:text-xs font-medium text-lk-ink mb-1 truncate"
          >
            Nom
          </label>
          <input
            id={`${idPrefix}-lastname`}
            type="text"
            required
            value={lastName}
            onChange={(e) => {
              const remaining = Math.max(0, MAX_ALLOWED_DIGITS - countDigits(firstName));
              setLastName(clampToMaxDigits(e.target.value, remaining));
            }}
            placeholder="Ex : Baldé"
            className="w-full min-w-0 px-2.5 sm:px-3 py-2 bg-lk-canvas-alt border border-lk-border focus:bg-lk-surface rounded-xl text-[13px] sm:text-sm text-lk-ink placeholder:text-lk-ink-subtle focus:outline-none focus:border-lk-accent-line"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
        <div className="min-w-0">
          <label
            htmlFor={`${idPrefix}-region`}
            className="block text-[11px] sm:text-xs font-medium text-lk-ink mb-1 truncate"
          >
            Région
          </label>
          <select
            id={`${idPrefix}-region`}
            value={region}
            onChange={(e) => setRegion(e.target.value)}
            className="w-full min-w-0 px-2 sm:px-3 py-2 bg-lk-canvas-alt border border-lk-border focus:bg-lk-surface rounded-xl text-[13px] sm:text-sm text-lk-ink focus:outline-none focus:border-lk-accent-line"
          >
            {SENEGAL_REGIONS.map((reg) => (
              <option key={reg} value={reg}>
                {reg}
              </option>
            ))}
          </select>
        </div>

        <div className="min-w-0">
          <label
            htmlFor={`${idPrefix}-neighborhood`}
            className="block text-[11px] sm:text-xs font-medium text-lk-ink mb-1 truncate"
          >
            Quartier
          </label>
          {region === 'Kolda' ? (
            <select
              id={`${idPrefix}-neighborhood`}
              value={neighborhoodSelect}
              onChange={(e) => setNeighborhoodSelect(e.target.value)}
              className="w-full min-w-0 px-2 sm:px-3 py-2 bg-lk-canvas-alt border border-lk-border focus:bg-lk-surface rounded-xl text-[13px] sm:text-sm text-lk-ink focus:outline-none focus:border-lk-accent-line"
            >
              {KOLDA_QUARTIERS.map((q) => (
                <option key={q} value={q}>
                  {q}
                </option>
              ))}
            </select>
          ) : (
            <input
              id={`${idPrefix}-neighborhood`}
              type="text"
              required
              value={customNeighborhood}
              onChange={(e) => setCustomNeighborhood(e.target.value)}
              placeholder="Votre quartier"
              className="w-full min-w-0 px-2.5 sm:px-3 py-2 bg-lk-canvas-alt border border-lk-border focus:bg-lk-surface rounded-xl text-[13px] sm:text-sm text-lk-ink placeholder:text-lk-ink-subtle focus:outline-none focus:border-lk-accent-line"
            />
          )}
        </div>
      </div>

      {region === 'Kolda' && neighborhoodSelect === 'Autre quartier' && (
        <div>
          <label
            htmlFor={`${idPrefix}-custom-neighborhood`}
            className="block text-[11px] sm:text-xs font-medium text-lk-ink mb-1"
          >
            Nom de votre quartier à Kolda
          </label>
          <input
            id={`${idPrefix}-custom-neighborhood`}
            type="text"
            required
            value={customNeighborhood}
            onChange={(e) => setCustomNeighborhood(e.target.value)}
            placeholder="Ex : Sinthiang Tountouroung, Kolda"
            className="w-full px-3 py-2 bg-lk-canvas-alt border border-lk-border focus:bg-lk-surface rounded-xl text-sm text-lk-ink placeholder:text-lk-ink-subtle focus:outline-none focus:border-lk-accent-line"
          />
        </div>
      )}

      <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
        <div className="min-w-0">
          <label
            htmlFor={`${idPrefix}-birthdate`}
            className="block text-[11px] sm:text-xs font-medium text-lk-ink mb-1 truncate"
          >
            Date de naissance
          </label>
          <input
            id={`${idPrefix}-birthdate`}
            type="date"
            required
            value={birthDate}
            onChange={(e) => setBirthDate(e.target.value)}
            className="w-full min-w-0 px-2 sm:px-3 py-2 bg-lk-canvas-alt border border-lk-border focus:bg-lk-surface rounded-xl text-[12px] sm:text-sm font-mono tabular-nums text-lk-ink focus:outline-none focus:border-lk-accent-line"
          />
        </div>
        <div className="min-w-0">
          <label
            htmlFor={`${idPrefix}-birthplace`}
            className="block text-[11px] sm:text-xs font-medium text-lk-ink mb-1 truncate"
          >
            Lieu de naissance
          </label>
          <input
            id={`${idPrefix}-birthplace`}
            type="text"
            required
            value={birthPlace}
            onChange={(e) => setBirthPlace(e.target.value)}
            placeholder="Ex : Kolda"
            className="w-full min-w-0 px-2.5 sm:px-3 py-2 bg-lk-canvas-alt border border-lk-border focus:bg-lk-surface rounded-xl text-[13px] sm:text-sm text-lk-ink placeholder:text-lk-ink-subtle focus:outline-none focus:border-lk-accent-line"
          />
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col bg-lk-canvas text-lk-ink">
      {/* Top Bar: single seamless full-width blurred official logo background */}
      <header className="sticky top-0 z-30 overflow-hidden bg-[#0B3A2C] border-b border-[#FDE68A]/25 shadow-sm">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden"
        >
          <img
            src="/logo-labyrinthe-kolda.png"
            alt=""
            className="w-full h-full object-cover object-[50%_42%] scale-125 blur-[4px] brightness-95 saturate-125 select-none"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#062118]/72 via-[#0F4C3A]/50 to-[#062118]/72" />
        </div>

        <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 h-16 sm:h-[72px] flex items-center justify-between gap-4 sm:gap-8">
          <div className="inline-flex items-center gap-2.5 font-display text-[1.18rem] sm:text-[1.42rem] font-bold tracking-[-0.025em] text-white whitespace-nowrap shrink-0 drop-shadow-[0_1px_4px_rgba(0,0,0,0.55)] animate-brand-brief">
            <em className="italic font-semibold text-[#FDE68A]">
              Le Labyrinthe
            </em>{' '}
            <span>Kolda</span>
          </div>

          <div className="hidden sm:flex items-center gap-4 text-xs font-medium text-white/90 drop-shadow-[0_1px_3px_rgba(0,0,0,0.45)]">
            <span>Kolda · Sénégal</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-[#FDE68A]">
              {availableCount} logements disponibles
            </span>
          </div>

          <a
            href={buildCoordinatorContactUrl()}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 bg-white/92 hover:bg-white text-[#0F4C3A] text-[11px] sm:text-xs font-semibold rounded-xl shadow-sm transition-colors whitespace-nowrap shrink-0 tabular-nums"
          >
            <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Liaison {COORDINATOR_WHATSAPP_DISPLAY}</span>
          </a>
        </div>
      </header>

      {/* Main Split Entry View */}
      <main className="flex-1 flex items-center">
        <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 py-7 sm:py-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
            {/* Left Dynamic Brand & Architectural Showcase */}
            <section className="lg:col-span-5 relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#082B20] via-[#0F4C3A] to-[#135E48] border border-[#1E6E56] text-white p-6 sm:p-8 flex flex-col justify-between shadow-[0_18px_45px_rgba(15,76,58,0.18)]">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -top-16 -left-12 w-72 h-72 rounded-full bg-[#F6D365]/20 blur-3xl animate-labyrinth-glow"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -bottom-20 right-0 w-80 h-80 rounded-full bg-lk-accent-line/18 blur-3xl animate-labyrinth-glow"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/12 to-transparent animate-brand-sheen"
              />
              <svg
                aria-hidden="true"
                viewBox="0 0 260 260"
                fill="none"
                className="pointer-events-none absolute -right-10 -top-10 w-64 h-64 opacity-15 animate-gentle-orbit"
              >
                <path
                  d="M20 40H240V220H70V85H190V175H115V125H150"
                  stroke="#FDE68A"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M20 95V240H240"
                  stroke="#A7F3D0"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>

              <div className="relative">
                <div className="flex items-center gap-4">
                  <div className="animate-emblem-float shrink-0 w-14 h-14 sm:w-16 sm:h-16 rounded-full overflow-hidden border-2 border-[#F6D365]/60 bg-[#F4EED6] shadow-[0_0_24px_rgba(246,211,101,0.28)]">
                    <img
                      src="/logo-labyrinthe-kolda.png"
                      alt="Logo Le Labyrinthe Kolda"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>

                  <div>
                    <p className="text-xs font-medium tracking-[0.04em] text-[#A7F3D0]">
                      Plateforme pour tous à Kolda
                    </p>
                    <div className="font-display text-[1.75rem] sm:text-[2.15rem] font-bold leading-[1.06] tracking-[-0.025em] brand-luminous-text">
                      <em className="italic font-semibold bg-gradient-to-r from-[#FDE68A] via-[#F6D365] to-[#FFFFFF] bg-clip-text text-transparent">
                        Le Labyrinthe
                      </em>{' '}
                      <span className="text-white">Kolda</span>
                    </div>
                  </div>
                </div>

                <h1 className="mt-6 font-display text-[1.7rem] sm:text-[2.1rem] font-semibold leading-[1.12] tracking-[-0.02em] text-balance text-white">
                  Votre espace personnel pour louer ou proposer une chambre à{' '}
                  <em className="italic font-medium text-[#FDE68A]">Kolda</em>.
                </h1>

                <p className="mt-3 text-sm text-white/85 leading-relaxed">
                  Loyers clairs dès{' '}
                  <span className="font-mono font-semibold text-[#FDE68A] tabular-nums">
                    {formatFcfa(minPriceFcfa)}
                  </span>
                  . Mise en relation sécurisée et visites organisées via la liaison{' '}
                  <span className="font-mono font-semibold text-[#FDE68A] tabular-nums">
                    {COORDINATOR_WHATSAPP_DISPLAY}
                  </span>
                  , avec paiement en liquide sur place après accord.
                </p>
              </div>

              <div className="relative mt-6">
                <div className="relative rounded-xl overflow-hidden border border-[#FDE68A]/35 bg-[#0B3A2C] shadow-md">
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 overflow-hidden"
                  >
                    <img
                      src="/logo-labyrinthe-kolda.png"
                      alt=""
                      className="w-full h-full object-cover object-[50%_42%] scale-125 blur-[4px] brightness-95 saturate-125 select-none"
                    />
                    <div className="absolute inset-0 bg-gradient-to-r from-[#062118]/72 via-[#0F4C3A]/50 to-[#062118]/72" />
                  </div>
                  {!imgFailed ? (
                    <div className="relative z-10">
                      <div className="p-2.5 sm:p-3">
                        <div className="aspect-video w-full rounded-lg overflow-hidden bg-[#F4EED6] shadow-md border border-[#FDE68A]/30">
                          <img
                            src={HERO_IMAGE_PATH}
                            alt="Carte épurée de la région de Kolda : Médina Yoro Foula, Kolda et Vélingara"
                            referrerPolicy="no-referrer"
                            onError={() => setImgFailed(true)}
                            className="w-full h-full object-contain"
                          />
                        </div>
                      </div>
                      <div className="px-3.5 py-2.5 border-t border-[#FDE68A]/25 drop-shadow-[0_1px_3px_rgba(0,0,0,0.45)]">
                        <div className="text-[11px] text-[#A7F3D0]">
                          Médina Yoro Foula · Kolda · Vélingara
                        </div>
                        <div className="text-xs font-medium text-white">
                          Profil unique · Alertes WhatsApp · Contact protégé
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="relative z-10 w-full h-full flex flex-col items-center justify-center p-6 text-white/80">
                      <Building2 className="w-8 h-8 mb-2 text-[#FDE68A]" />
                      <span className="font-display text-base">Le Labyrinthe Kolda</span>
                    </div>
                  )}
                </div>

                <div className="hidden lg:block mt-5 pt-5 border-t border-white/15">
                  <SocialShareStrip
                    appUrl={resolvedAppUrl}
                    availableCount={availableCount}
                    variant="dark"
                    showLogoDownload
                  />
                </div>
              </div>
            </section>

            {/* Right Authentication / Registration Card */}
            <section className="lg:col-span-7 flex flex-col justify-center">
              <div className="bg-lk-surface border border-lk-border rounded-2xl p-6 sm:p-8 shadow-[0_14px_38px_rgba(0,0,0,0.45)]">
                {awaitingEmailVerification && user ? (
                  <div className="space-y-4">
                    <div className="flex items-center gap-2 text-lk-accent">
                      <Mail className="w-5 h-5" aria-hidden="true" />
                      <h2 className="font-display text-xl font-semibold text-lk-ink">
                        Confirmez votre adresse Gmail / e-mail
                      </h2>
                    </div>

                    <p className="text-sm text-lk-ink-muted leading-relaxed">
                      Un lien de vérification vient d’être envoyé à{' '}
                      <strong className="text-lk-ink">{user.email}</strong>.
                      Ouvrez votre boîte mail, cliquez sur le lien reçu puis appuyez sur « J’ai validé mon e-mail ».
                    </p>

                    {displayedError && (
                      <p role="alert" className="p-3 rounded-lg bg-lk-danger-bg/75 border border-lk-danger-border/30 text-xs text-lk-danger-text">
                        {displayedError}
                      </p>
                    )}
                    {localSuccess && (
                      <p role="status" className="p-3 rounded-lg bg-lk-accent-tint/12 border border-lk-accent-line/25 text-xs text-lk-accent">
                        {localSuccess}
                      </p>
                    )}

                    <div className="space-y-2.5 pt-1">
                      <button
                        type="button"
                        onClick={handleCheckVerified}
                        disabled={submitting}
                        className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 bg-lk-primary text-white text-sm font-semibold rounded-xl hover:bg-lk-primary-hover border border-lk-accent-line/25 disabled:opacity-60 transition-colors cursor-pointer"
                      >
                        <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                        <span>{submitting ? 'Vérification...' : 'J’ai validé mon e-mail'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleResendVerification}
                        disabled={submitting}
                        className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-lk-track border border-lk-border text-lk-ink text-xs font-medium rounded-xl hover:bg-lk-border cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Renvoyer le lien de vérification</span>
                      </button>
                    </div>

                    <div className="pt-3 border-t border-lk-border flex items-center justify-end text-xs text-lk-ink-muted">
                      <button
                        type="button"
                        onClick={onSignOut}
                        className="hover:text-lk-ink underline underline-offset-4 cursor-pointer"
                      >
                        Utiliser un autre compte
                      </button>
                    </div>
                  </div>
                ) : awaitingProfileSetup && user ? (
                  <form onSubmit={handleCompleteProfileForSignedUser} className="space-y-4">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 text-lk-accent">
                        <UserCheck className="w-5 h-5" aria-hidden="true" />
                        <h2 className="font-display text-xl font-semibold text-lk-ink">
                          Finalisez votre profil unique
                        </h2>
                      </div>
                      <button
                        type="button"
                        onClick={onSignOut}
                        className="text-xs text-lk-ink-muted hover:text-lk-ink underline cursor-pointer"
                      >
                        Déconnexion
                      </button>
                    </div>

                    <p className="text-xs sm:text-sm text-lk-ink-muted">
                      Connecté avec <strong className="text-lk-ink">{getPublicDisplayEmail(user) || user.email}</strong>.
                      Complétez vos informations pour accéder à votre espace personnel.
                    </p>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setRoleIntent('locataire')}
                        className={`px-3 py-2 rounded-xl border text-left text-xs transition-colors cursor-pointer ${
                          roleIntent === 'locataire'
                            ? 'border-lk-accent-line bg-lk-accent-tint/12 text-lk-ink'
                            : 'border-lk-border bg-lk-canvas-alt text-lk-ink-muted'
                        }`}
                      >
                        <div className="font-semibold text-lk-ink">Je cherche un logement</div>
                        <div className="text-[11px] text-lk-ink-muted">Profil Locataire</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setRoleIntent('bailleur')}
                        className={`px-3 py-2 rounded-xl border text-left text-xs transition-colors cursor-pointer ${
                          roleIntent === 'bailleur'
                            ? 'border-lk-accent-line bg-lk-accent-tint/12 text-lk-ink'
                            : 'border-lk-border bg-lk-canvas-alt text-lk-ink-muted'
                        }`}
                      >
                        <div className="font-semibold text-lk-ink">Je propose une chambre</div>
                        <div className="text-[11px] text-lk-ink-muted">Profil Bailleur</div>
                      </button>
                    </div>

                    {renderIdentityFields('complete')}

                    <div>
                      <label htmlFor="complete-phone" className="block text-xs font-medium text-lk-ink mb-1">
                        Votre numéro WhatsApp personnel (recommandé pour vos alertes)
                      </label>
                      <input
                        id="complete-phone"
                        type="tel"
                        value={phoneInput}
                        onChange={(e) => {
                          setPhoneInput(e.target.value);
                        }}
                        placeholder="Ex : 77 123 45 67"
                        className="w-full px-3 py-2 bg-lk-canvas-alt border border-lk-border focus:bg-lk-surface rounded-xl text-sm font-mono tabular-nums text-lk-ink placeholder:text-lk-ink-subtle focus:outline-none focus:border-lk-accent-line"
                      />
                    </div>

                    {displayedError && (
                      <p role="alert" className="p-3 rounded-lg bg-lk-danger-bg/75 border border-lk-danger-border/30 text-xs text-lk-danger-text">
                        {displayedError}
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full px-5 py-3 bg-lk-primary text-white text-sm font-semibold rounded-xl hover:bg-lk-primary-hover border border-lk-accent-line/25 disabled:opacity-60 transition-colors cursor-pointer"
                    >
                      {submitting ? 'Enregistrement du profil...' : 'Créer mon espace et entrer'}
                    </button>
                  </form>
                ) : mode === 'forgot' ? (
                  <div>
                    <button
                      type="button"
                      onClick={() => {
                        resetFeedback();
                        resetWhatsappVerification();
                        setMode('login');
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-lk-ink-muted hover:text-lk-ink cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Retour à la connexion</span>
                    </button>

                    <h2 className="mt-3 font-display text-2xl font-semibold text-lk-ink tracking-[-0.015em]">
                      Récupérer votre mot de passe
                    </h2>
                    <p className="mt-1 text-sm text-lk-ink-muted">
                      Par e-mail Gmail ou en vérifiant votre propre numéro WhatsApp.
                    </p>

                    <div className="mt-4 grid grid-cols-2 gap-1 p-1 bg-lk-track rounded-xl">
                      <button
                        type="button"
                        onClick={() => {
                          resetFeedback();
                          resetWhatsappVerification();
                          setRecoveryMethod('email');
                        }}
                        className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                          recoveryMethod === 'email'
                            ? 'bg-lk-surface text-lk-ink shadow-sm'
                            : 'text-lk-ink-muted hover:text-lk-ink'
                        }`}
                      >
                        <Mail className="w-3.5 h-3.5 text-lk-accent" aria-hidden="true" />
                        <span>Via Gmail / E-mail</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          resetFeedback();
                          resetWhatsappVerification();
                          setRecoveryMethod('whatsapp');
                        }}
                        className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                          recoveryMethod === 'whatsapp'
                            ? 'bg-lk-surface text-lk-ink shadow-sm'
                            : 'text-lk-ink-muted hover:text-lk-ink'
                        }`}
                      >
                        <Smartphone className="w-3.5 h-3.5 text-lk-accent" aria-hidden="true" />
                        <span>Via mon WhatsApp</span>
                      </button>
                    </div>

                    {displayedError && (
                      <p role="alert" className="mt-4 p-3 rounded-lg bg-lk-danger-bg/75 border border-lk-danger-border/30 text-xs text-lk-danger-text">
                        {displayedError}
                      </p>
                    )}
                    {localSuccess && (
                      <p role="status" className="mt-4 p-3 rounded-lg bg-lk-accent-tint/12 border border-lk-accent-line/25 text-xs text-lk-accent">
                        {localSuccess}
                      </p>
                    )}

                    {recoveryMethod === 'email' ? (
                      <form onSubmit={handleSendResetEmail} className="mt-4 space-y-4">
                        <div>
                          <label htmlFor="reset-email" className="block text-xs font-medium text-lk-ink mb-1.5">
                            Votre adresse Gmail ou e-mail
                          </label>
                          <input
                            id="reset-email"
                            type="email"
                            required
                            value={emailInput}
                            onChange={(e) => setEmailInput(e.target.value)}
                            placeholder="exemple@gmail.com"
                            className="w-full px-3.5 py-2.5 bg-lk-canvas-alt border border-lk-border focus:bg-lk-surface rounded-xl text-sm text-lk-ink placeholder:text-lk-ink-subtle focus:outline-none focus:border-lk-accent-line"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={submitting}
                          className="w-full px-5 py-3 bg-lk-primary text-white text-sm font-semibold rounded-xl hover:bg-lk-primary-hover border border-lk-accent-line/25 disabled:opacity-60 transition-colors cursor-pointer"
                        >
                          {submitting ? 'Envoi en cours...' : 'Envoyer le lien de récupération'}
                        </button>
                      </form>
                    ) : (
                      <div className="mt-4 space-y-4">
                        <div>
                          <label htmlFor="reset-wa-phone" className="block text-xs font-medium text-lk-ink mb-1.5">
                            Votre numéro WhatsApp inscrit
                          </label>
                          <input
                            id="reset-wa-phone"
                            type="tel"
                            value={phoneInput}
                            onChange={(e) => {
                              setPhoneInput(e.target.value);
                              resetWhatsappVerification();
                            }}
                            placeholder="Ex : 77 123 45 67"
                            className="w-full px-3.5 py-2.5 bg-lk-canvas-alt border border-lk-border focus:bg-lk-surface rounded-xl text-sm font-mono tabular-nums text-lk-ink placeholder:text-lk-ink-subtle focus:outline-none focus:border-lk-accent-line"
                          />
                        </div>

                        {!waCodeGenerated ? (
                          <button
                            type="button"
                            onClick={() => handleGenerateOwnWhatsappCode(phoneInput, 'recovery')}
                            className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 bg-lk-primary text-white text-sm font-semibold rounded-xl hover:bg-lk-primary-hover border border-lk-accent-line/25 transition-colors cursor-pointer"
                          >
                            <MessageCircle className="w-4 h-4" aria-hidden="true" />
                            <span>Vérifier mon numéro sur WhatsApp</span>
                          </button>
                        ) : (
                          <div className="p-4 bg-lk-canvas-alt border border-lk-border rounded-xl space-y-3">
                            <p className="text-xs text-lk-ink-muted leading-relaxed">
                              Ouvrez <strong>votre propre WhatsApp</strong> ({waPhoneTarget}) pour récupérer le code à 6 chiffres :
                            </p>
                            <a
                              href={ownWhatsappUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#15803D] text-white text-xs font-semibold rounded-xl hover:bg-[#116430] transition-colors"
                            >
                              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Ouvrir mon WhatsApp ({waPhoneTarget})</span>
                            </a>

                            <div>
                              <label htmlFor="reset-wa-code" className="block text-xs font-medium text-lk-ink mb-1">
                                Code à 6 chiffres
                              </label>
                              <input
                                id="reset-wa-code"
                                type="text"
                                inputMode="numeric"
                                maxLength={6}
                                value={waCodeInput}
                                onChange={(e) => setWaCodeInput(e.target.value.replace(/\D/g, ''))}
                                placeholder="123456"
                                className="w-full px-3 py-2 bg-lk-surface border border-lk-border rounded-xl text-center font-mono text-base tracking-[0.25em] text-lk-ink"
                              />
                            </div>

                            {recoveryToCoordinatorUrl && (
                              <div className="p-3 bg-lk-surface-soft border border-lk-accent-line/30 rounded-xl space-y-2">
                                <p className="text-xs font-medium text-lk-accent">
                                  Code saisi pour {waPhoneTarget}. Contactez l’accueil pour vérifier votre identité et réinitialiser votre accès :
                                </p>
                                <a
                                  href={recoveryToCoordinatorUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 bg-lk-primary text-white text-xs font-medium rounded-lg hover:bg-lk-primary-hover"
                                >
                                  <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Réinitialiser via l’accueil ({COORDINATOR_WHATSAPP_DISPLAY})</span>
                                </a>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div>
                    {/* Mode Switch: Se connecter vs S'inscrire */}
                    <div
                      role="tablist"
                      aria-label="Choisir connexion ou inscription"
                      className="grid grid-cols-2 gap-1 p-1 bg-lk-track rounded-xl"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={mode === 'login'}
                        onClick={() => {
                          resetFeedback();
                          resetWhatsappVerification();
                          setMode('login');
                        }}
                        className={`inline-flex items-center justify-center gap-2 py-2.5 px-3 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                          mode === 'login'
                            ? 'bg-lk-surface text-lk-ink shadow-sm'
                            : 'text-lk-ink-muted hover:text-lk-ink'
                        }`}
                      >
                        <KeyRound className="w-3.5 h-3.5 text-lk-accent" aria-hidden="true" />
                        <span>Se connecter</span>
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={mode === 'signup'}
                        onClick={() => {
                          resetFeedback();
                          resetWhatsappVerification();
                          setMode('signup');
                        }}
                        className={`inline-flex items-center justify-center gap-2 py-2.5 px-3 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                          mode === 'signup'
                            ? 'bg-lk-surface text-lk-ink shadow-sm'
                            : 'text-lk-ink-muted hover:text-lk-ink'
                        }`}
                      >
                        <UserPlus className="w-3.5 h-3.5 text-lk-accent" aria-hidden="true" />
                        <span>S’inscrire</span>
                      </button>
                    </div>

                    <div className="mt-4">
                      <h2 className="font-display text-2xl font-semibold text-lk-ink tracking-[-0.015em]">
                        {mode === 'login'
                          ? 'Connexion à votre espace'
                          : 'Créer votre compte'}
                      </h2>
                      <p className="mt-1 text-xs sm:text-sm text-lk-ink-muted">
                        {mode === 'login'
                          ? 'Entrez avec votre numéro WhatsApp, votre adresse Gmail ou Google.'
                          : 'Remplissez vos informations puis vérifiez votre propre numéro WhatsApp ou votre Gmail.'}
                      </p>
                    </div>

                    {displayedError && (
                      <p role="alert" className="mt-3 p-3 rounded-lg bg-lk-danger-bg/75 border border-lk-danger-border/30 text-xs text-lk-danger-text">
                        {displayedError}
                      </p>
                    )}
                    {localSuccess && (
                      <p role="status" className="mt-3 p-3 rounded-lg bg-lk-accent-tint/12 border border-lk-accent-line/25 text-xs text-lk-accent">
                        {localSuccess}
                      </p>
                    )}

                    {mode === 'login' ? (
                      <div className="mt-4 space-y-4">
                        {/* Auth Method Tabs */}
                        <div className="grid grid-cols-2 gap-1 p-1 bg-lk-track border border-lk-border rounded-xl">
                          <button
                            type="button"
                            onClick={() => {
                              resetFeedback();
                              setMethod('whatsapp');
                            }}
                            className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                              method === 'whatsapp'
                                ? 'bg-lk-surface text-lk-ink shadow-sm'
                                : 'text-lk-ink-muted hover:text-lk-ink'
                            }`}
                          >
                            <MessageCircle className="w-3.5 h-3.5 text-lk-ok" aria-hidden="true" />
                            <span>Numéro WhatsApp</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              resetFeedback();
                              setMethod('email');
                            }}
                            className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                              method === 'email'
                                ? 'bg-lk-surface text-lk-ink shadow-sm'
                                : 'text-lk-ink-muted hover:text-lk-ink'
                            }`}
                          >
                            <Mail className="w-3.5 h-3.5 text-lk-accent" aria-hidden="true" />
                            <span>Gmail / E-mail</span>
                          </button>
                        </div>

                        <form onSubmit={handleLoginSubmit} className="space-y-3.5">
                          {method === 'whatsapp' ? (
                            <div>
                              <label htmlFor="login-phone" className="block text-xs font-medium text-lk-ink mb-1">
                                Votre numéro WhatsApp
                              </label>
                              <input
                                id="login-phone"
                                type="tel"
                                required
                                value={phoneInput}
                                onChange={(e) => setPhoneInput(e.target.value)}
                                placeholder="Ex : 77 123 45 67"
                                className="w-full px-3.5 py-2.5 bg-lk-canvas-alt border border-lk-border focus:bg-lk-surface rounded-xl text-sm font-mono tabular-nums text-lk-ink placeholder:text-lk-ink-subtle focus:outline-none focus:border-lk-accent-line"
                              />
                            </div>
                          ) : (
                            <div>
                              <label htmlFor="login-email" className="block text-xs font-medium text-lk-ink mb-1">
                                Adresse Gmail ou e-mail
                              </label>
                              <input
                                id="login-email"
                                type="email"
                                required
                                value={emailInput}
                                onChange={(e) => setEmailInput(e.target.value)}
                                placeholder="exemple@gmail.com"
                                className="w-full px-3.5 py-2.5 bg-lk-canvas-alt border border-lk-border focus:bg-lk-surface rounded-xl text-sm text-lk-ink placeholder:text-lk-ink-subtle focus:outline-none focus:border-lk-accent-line"
                              />
                            </div>
                          )}

                          <div>
                            <div className="flex items-center justify-between mb-1">
                              <label htmlFor="login-password" className="text-xs font-medium text-lk-ink">
                                Mot de passe
                              </label>
                              <button
                                type="button"
                                onClick={() => {
                                  resetFeedback();
                                  resetWhatsappVerification();
                                  setMode('forgot');
                                }}
                                className="text-xs font-medium text-lk-accent hover:underline cursor-pointer"
                              >
                                Mot de passe oublié ?
                              </button>
                            </div>
                            <div className="relative">
                              <input
                                id="login-password"
                                type={showPassword ? 'text' : 'password'}
                                required
                                minLength={6}
                                value={passwordInput}
                                onChange={(e) => setPasswordInput(e.target.value)}
                                placeholder="Votre mot de passe"
                                className="w-full pl-3.5 pr-10 py-2.5 bg-lk-canvas-alt border border-lk-border focus:bg-lk-surface rounded-xl text-sm text-lk-ink placeholder:text-lk-ink-subtle focus:outline-none focus:border-lk-accent-line"
                              />
                              <button
                                type="button"
                                onClick={() => setShowPassword((v) => !v)}
                                aria-label={showPassword ? 'Masquer' : 'Afficher'}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-lk-ink-muted hover:text-lk-ink cursor-pointer"
                              >
                                {showPassword ? (
                                  <EyeOff className="w-4 h-4" aria-hidden="true" />
                                ) : (
                                  <Eye className="w-4 h-4" aria-hidden="true" />
                                )}
                              </button>
                            </div>
                          </div>

                          <button
                            type="submit"
                            disabled={submitting}
                            className="w-full px-5 py-3 bg-lk-primary text-white text-sm font-semibold rounded-xl hover:bg-lk-primary-hover border border-lk-accent-line/25 disabled:opacity-60 transition-colors cursor-pointer"
                          >
                            {submitting ? 'Connexion...' : 'Entrer sur Le Labyrinthe Kolda'}
                          </button>
                        </form>
                      </div>
                    ) : (
                      /* Sign-Up Form with full required identity & WhatsApp/Gmail verification */
                      <div className="mt-4 space-y-4">
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setRoleIntent('locataire')}
                            className={`px-3 py-2 rounded-xl border text-left text-xs transition-colors cursor-pointer ${
                              roleIntent === 'locataire'
                                ? 'border-lk-accent-line bg-lk-accent-tint/12 text-lk-ink'
                                : 'border-lk-border bg-lk-canvas-alt text-lk-ink-muted hover:bg-lk-surface-soft'
                            }`}
                          >
                            <div className="font-semibold text-lk-ink">Locataire</div>
                            <div className="text-[11px] text-lk-ink-muted">Chercher une chambre</div>
                          </button>
                          <button
                            type="button"
                            onClick={() => setRoleIntent('bailleur')}
                            className={`px-3 py-2 rounded-xl border text-left text-xs transition-colors cursor-pointer ${
                              roleIntent === 'bailleur'
                                ? 'border-lk-accent-line bg-lk-accent-tint/12 text-lk-ink'
                                : 'border-lk-border bg-lk-canvas-alt text-lk-ink-muted hover:bg-lk-surface-soft'
                            }`}
                          >
                            <div className="font-semibold text-lk-ink">Propriétaire</div>
                            <div className="text-[11px] text-lk-ink-muted">Publier un logement</div>
                          </button>
                        </div>

                        {renderIdentityFields('signup')}

                        {/* Verification method: Own WhatsApp vs Gmail */}
                        <div>
                          <span className="block text-xs font-medium text-lk-ink mb-1.5">
                            Coordonnées de connexion & vérification
                          </span>
                          <div className="grid grid-cols-2 gap-1 p-1 bg-lk-track border border-lk-border rounded-xl">
                            <button
                              type="button"
                              onClick={() => {
                                resetFeedback();
                                resetWhatsappVerification();
                                setMethod('whatsapp');
                              }}
                              className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                                method === 'whatsapp'
                                  ? 'bg-lk-surface text-lk-ink shadow-sm'
                                  : 'text-lk-ink-muted hover:text-lk-ink'
                              }`}
                            >
                              <MessageCircle className="w-3.5 h-3.5 text-lk-ok" aria-hidden="true" />
                              <span>Mon WhatsApp</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                resetFeedback();
                                resetWhatsappVerification();
                                setMethod('email');
                              }}
                              className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                                method === 'email'
                                  ? 'bg-lk-surface text-lk-ink shadow-sm'
                                  : 'text-lk-ink-muted hover:text-lk-ink'
                              }`}
                            >
                              <Mail className="w-3.5 h-3.5 text-lk-accent" aria-hidden="true" />
                              <span>Mon Gmail / E-mail</span>
                            </button>
                          </div>
                        </div>

                        {method === 'whatsapp' ? (
                          <form onSubmit={handleConfirmWhatsappSignup} className="space-y-3">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div>
                                <label htmlFor="signup-phone" className="block text-xs font-medium text-lk-ink mb-1">
                                  Votre propre numéro WhatsApp
                                </label>
                                <input
                                  id="signup-phone"
                                  type="tel"
                                  required
                                  value={phoneInput}
                                  onChange={(e) => {
                                    setPhoneInput(e.target.value);
                                    resetWhatsappVerification();
                                  }}
                                  placeholder="Ex : 77 123 45 67"
                                  className="w-full px-3 py-2 bg-lk-canvas-alt border border-lk-border focus:bg-lk-surface rounded-xl text-sm font-mono tabular-nums text-lk-ink placeholder:text-lk-ink-subtle focus:outline-none focus:border-lk-accent-line"
                                />
                              </div>

                              <div>
                                <label htmlFor="signup-wa-password" className="block text-xs font-medium text-lk-ink mb-1">
                                  Mot de passe (6+ car.)
                                </label>
                                <div className="relative">
                                  <input
                                    id="signup-wa-password"
                                    type={showPassword ? 'text' : 'password'}
                                    required
                                    minLength={6}
                                    value={passwordInput}
                                    onChange={(e) => setPasswordInput(e.target.value)}
                                    placeholder="Minimum 6 caractères"
                                    className="w-full pl-3 pr-9 py-2 bg-lk-canvas-alt border border-lk-border focus:bg-lk-surface rounded-xl text-sm text-lk-ink placeholder:text-lk-ink-subtle focus:outline-none focus:border-lk-accent-line"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => setShowPassword((v) => !v)}
                                    aria-label={showPassword ? 'Masquer' : 'Afficher'}
                                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-lk-ink-muted cursor-pointer"
                                  >
                                    {showPassword ? (
                                      <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                                    ) : (
                                      <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                                    )}
                                  </button>
                                </div>
                              </div>

                              <div className="sm:col-span-2">
                                <label htmlFor="signup-wa-password-confirm" className="block text-xs font-medium text-lk-ink mb-1">
                                  Confirmer le mot de passe
                                </label>
                                <div className="relative">
                                  <input
                                    id="signup-wa-password-confirm"
                                    type={showConfirmPassword ? 'text' : 'password'}
                                    required
                                    minLength={6}
                                    value={confirmPasswordInput}
                                    onChange={(e) => setConfirmPasswordInput(e.target.value)}
                                    placeholder="Retapez le même mot de passe"
                                    className={`w-full pl-3 pr-9 py-2 bg-lk-canvas-alt focus:bg-lk-surface border rounded-xl text-sm text-lk-ink placeholder:text-lk-ink-subtle focus:outline-none ${
                                      confirmPasswordInput.length > 0 && confirmPasswordInput !== passwordInput
                                        ? 'border-lk-danger-border focus:border-lk-danger-border'
                                        : confirmPasswordInput.length >= 6 && confirmPasswordInput === passwordInput
                                          ? 'border-lk-ok focus:border-lk-ok'
                                          : 'border-lk-border focus:border-lk-accent-line'
                                    }`}
                                  />
                                  <button
                                    type="button"
                                    onClick={() => setShowConfirmPassword((v) => !v)}
                                    aria-label={showConfirmPassword ? 'Masquer' : 'Afficher'}
                                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-lk-ink-muted cursor-pointer"
                                  >
                                    {showConfirmPassword ? (
                                      <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                                    ) : (
                                      <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                                    )}
                                  </button>
                                </div>
                                {confirmPasswordInput.length > 0 && (
                                  <p
                                    className={`mt-1 text-[11px] font-medium ${
                                      confirmPasswordInput === passwordInput
                                        ? 'text-lk-ok'
                                        : 'text-lk-danger-text'
                                    }`}
                                  >
                                    {confirmPasswordInput === passwordInput
                                      ? 'Les deux mots de passe correspondent.'
                                      : 'Les deux mots de passe ne sont pas identiques.'}
                                  </p>
                                )}
                              </div>
                            </div>

                            {!waCodeGenerated ? (
                              <button
                                type="button"
                                onClick={() => handleGenerateOwnWhatsappCode(phoneInput, 'signup')}
                                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 bg-lk-primary text-white text-sm font-semibold rounded-xl hover:bg-lk-primary-hover border border-lk-accent-line/25 transition-colors cursor-pointer"
                              >
                                <MessageCircle className="w-4 h-4" aria-hidden="true" />
                                <span>Confirmer mon numéro sur mon WhatsApp</span>
                              </button>
                            ) : (
                              <div className="p-4 bg-lk-canvas-alt border border-lk-accent-line/30 rounded-xl space-y-3">
                                <p className="text-xs text-lk-ink-muted leading-relaxed">
                                  1. Ouvrez <strong>votre propre WhatsApp</strong> ({waPhoneTarget}) pour noter votre code anti-erreur à 6 chiffres (le badge vérifié est ensuite validé par l’administration) :
                                </p>
                                <a
                                  href={ownWhatsappUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#15803D] text-white text-xs font-semibold rounded-xl hover:bg-[#116430] transition-colors"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Ouvrir mon WhatsApp ({waPhoneTarget})</span>
                                </a>

                                <div>
                                  <label htmlFor="signup-wa-code" className="block text-xs font-medium text-lk-ink mb-1">
                                    2. Saisissez le code à 6 chiffres affiché dans votre WhatsApp :
                                  </label>
                                  <input
                                    id="signup-wa-code"
                                    type="text"
                                    inputMode="numeric"
                                    maxLength={6}
                                    required
                                    value={waCodeInput}
                                    onChange={(e) => setWaCodeInput(e.target.value.replace(/\D/g, ''))}
                                    placeholder="123456"
                                    className="w-full px-3 py-2 bg-lk-surface border border-lk-border rounded-xl text-center font-mono text-base tracking-[0.28em] text-lk-ink focus:outline-none focus:border-lk-accent-line"
                                  />
                                </div>

                                <div className="flex flex-col sm:flex-row gap-2">
                                  <button
                                    type="submit"
                                    disabled={submitting}
                                    className="flex-1 px-5 py-2.5 bg-lk-primary text-white text-xs sm:text-sm font-semibold rounded-xl hover:bg-lk-primary-hover border border-lk-accent-line/25 disabled:opacity-60 transition-colors cursor-pointer"
                                  >
                                    {submitting ? 'Création du profil...' : 'Valider le code et entrer'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={resetWhatsappVerification}
                                    className="px-3 py-2.5 bg-lk-surface-soft border border-lk-border text-xs text-lk-ink-muted rounded-xl hover:text-lk-ink cursor-pointer"
                                  >
                                    Changer numéro
                                  </button>
                                </div>
                              </div>
                            )}
                          </form>
                        ) : (
                          <form onSubmit={handleEmailSignup} className="space-y-3">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div>
                                <label htmlFor="signup-email" className="block text-xs font-medium text-lk-ink mb-1">
                                  Adresse Gmail / E-mail
                                </label>
                                <input
                                  id="signup-email"
                                  type="email"
                                  required
                                  value={emailInput}
                                  onChange={(e) => setEmailInput(e.target.value)}
                                  placeholder="exemple@gmail.com"
                                  className="w-full px-3 py-2 bg-lk-canvas-alt border border-lk-border focus:bg-lk-surface rounded-xl text-sm text-lk-ink placeholder:text-lk-ink-subtle focus:outline-none focus:border-lk-accent-line"
                                />
                              </div>
                              <div>
                                <label htmlFor="signup-email-password" className="block text-xs font-medium text-lk-ink mb-1">
                                  Mot de passe (6+ car.)
                                </label>
                                <div className="relative">
                                  <input
                                    id="signup-email-password"
                                    type={showPassword ? 'text' : 'password'}
                                    required
                                    minLength={6}
                                    value={passwordInput}
                                    onChange={(e) => setPasswordInput(e.target.value)}
                                    placeholder="Minimum 6 caractères"
                                    className="w-full pl-3 pr-9 py-2 bg-lk-canvas-alt border border-lk-border focus:bg-lk-surface rounded-xl text-sm text-lk-ink placeholder:text-lk-ink-subtle focus:outline-none focus:border-lk-accent-line"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => setShowPassword((v) => !v)}
                                    aria-label={showPassword ? 'Masquer' : 'Afficher'}
                                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-lk-ink-muted cursor-pointer"
                                  >
                                    {showPassword ? (
                                      <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                                    ) : (
                                      <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                                    )}
                                  </button>
                                </div>
                              </div>
                              <div className="sm:col-span-2">
                                <label htmlFor="signup-email-password-confirm" className="block text-xs font-medium text-lk-ink mb-1">
                                  Confirmer le mot de passe
                                </label>
                                <div className="relative">
                                  <input
                                    id="signup-email-password-confirm"
                                    type={showConfirmPassword ? 'text' : 'password'}
                                    required
                                    minLength={6}
                                    value={confirmPasswordInput}
                                    onChange={(e) => setConfirmPasswordInput(e.target.value)}
                                    placeholder="Retapez le même mot de passe"
                                    className={`w-full pl-3 pr-9 py-2 bg-lk-canvas-alt focus:bg-lk-surface border rounded-xl text-sm text-lk-ink placeholder:text-lk-ink-subtle focus:outline-none ${
                                      confirmPasswordInput.length > 0 && confirmPasswordInput !== passwordInput
                                        ? 'border-lk-danger-border focus:border-lk-danger-border'
                                        : confirmPasswordInput.length >= 6 && confirmPasswordInput === passwordInput
                                          ? 'border-lk-ok focus:border-lk-ok'
                                          : 'border-lk-border focus:border-lk-accent-line'
                                    }`}
                                  />
                                  <button
                                    type="button"
                                    onClick={() => setShowConfirmPassword((v) => !v)}
                                    aria-label={showConfirmPassword ? 'Masquer' : 'Afficher'}
                                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-lk-ink-muted cursor-pointer"
                                  >
                                    {showConfirmPassword ? (
                                      <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                                    ) : (
                                      <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                                    )}
                                  </button>
                                </div>
                                {confirmPasswordInput.length > 0 && (
                                  <p
                                    className={`mt-1 text-[11px] font-medium ${
                                      confirmPasswordInput === passwordInput
                                        ? 'text-lk-ok'
                                        : 'text-lk-danger-text'
                                    }`}
                                  >
                                    {confirmPasswordInput === passwordInput
                                      ? 'Les deux mots de passe correspondent.'
                                      : 'Les deux mots de passe ne sont pas identiques.'}
                                  </p>
                                )}
                              </div>
                            </div>

                            <div>
                              <label htmlFor="signup-email-phone" className="block text-xs font-medium text-lk-ink mb-1">
                                Numéro WhatsApp personnel (optionnel)
                              </label>
                              <input
                                id="signup-email-phone"
                                type="tel"
                                value={phoneInput}
                                onChange={(e) => setPhoneInput(e.target.value)}
                                placeholder="Ex : 77 123 45 67"
                                className="w-full px-3 py-2 bg-lk-canvas-alt border border-lk-border focus:bg-lk-surface rounded-xl text-sm font-mono tabular-nums text-lk-ink placeholder:text-lk-ink-subtle focus:outline-none focus:border-lk-accent-line"
                              />
                            </div>

                            <button
                              type="submit"
                              disabled={submitting}
                              className="w-full px-5 py-3 bg-lk-primary text-white text-sm font-semibold rounded-xl hover:bg-lk-primary-hover border border-lk-accent-line/25 disabled:opacity-60 transition-colors cursor-pointer"
                            >
                              {submitting ? 'Création du compte...' : 'Créer mon compte et vérifier mon Gmail'}
                            </button>
                          </form>
                        )}
                      </div>
                    )}

                    {/* Divider + Google 1-click */}
                    <div className="mt-5">
                      <div className="relative flex items-center justify-center">
                        <span className="border-t border-lk-border w-full" />
                        <span className="bg-lk-surface px-3 text-[11px] font-medium text-lk-ink-subtle whitespace-nowrap">
                          ou accès rapide Google
                        </span>
                        <span className="border-t border-lk-border w-full" />
                      </div>

                      <button
                        type="button"
                        onClick={handleGoogleAction}
                        disabled={submitting}
                        className="mt-4 w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 bg-lk-surface-soft border border-lk-border rounded-xl text-sm font-medium text-lk-ink hover:bg-lk-track disabled:opacity-60 transition-colors cursor-pointer"
                      >
                        <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                          <path
                            fill="#4285F4"
                            d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                          />
                          <path
                            fill="#34A853"
                            d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                          />
                          <path
                            fill="#FBBC05"
                            d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                          />
                          <path
                            fill="#EA4335"
                            d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                          />
                        </svg>
                        <span>Continuer avec Google</span>
                      </button>
                    </div>
                  </div>
                )}

                <div className="mt-5 pt-4 border-t border-lk-border space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 p-3 rounded-xl bg-gradient-to-br from-[#1C1C1E] via-[#252529] to-[#0F0F11] text-white border border-white/10">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white leading-snug">
                        Vous utilisez un iPhone ou iPad ?
                      </div>
                      <div className="text-[11px] text-white/70 leading-snug">
                        Installez gratuitement l’application via Safari en 3 étapes.
                      </div>
                    </div>
                    <PWAInstallButton
                      variant="apple"
                      defaultPlatform="ios"
                      forceGuideModal
                      showFallbackTrigger
                      label="Installer sur iPhone"
                      className="w-full sm:w-auto border-white/20 bg-white/12 hover:bg-white/20"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-lk-ink-muted">
                    <button
                      type="button"
                      onClick={onOpenPrivacy}
                      className="inline-flex items-center gap-1.5 hover:text-lk-ink underline underline-offset-4 cursor-pointer"
                    >
                      <ShieldCheck className="w-3.5 h-3.5 text-lk-accent" aria-hidden="true" />
                      <span>Confidentialité & Liaison 77 938 52 43</span>
                    </button>
                    <a
                      href="/logo-labyrinthe-kolda.png"
                      download="logo-le-labyrinthe-kolda.png"
                      className="inline-flex items-center gap-1 hover:text-lk-ink underline underline-offset-4"
                    >
                      <Download className="w-3.5 h-3.5 text-lk-accent" aria-hidden="true" />
                      <span>Télécharger le logo</span>
                    </a>
                  </div>
                </div>
              </div>

              {/* Mobile download & social share strip below login/signup form */}
              <div className="lg:hidden mt-4 bg-lk-surface border border-lk-border rounded-2xl p-5 shadow-[0_8px_24px_rgba(0,0,0,0.4)]">
                <SocialShareStrip
                  appUrl={resolvedAppUrl}
                  availableCount={availableCount}
                  variant="card"
                  showLogoDownload
                />
              </div>
            </section>
          </div>
        </div>
      </main>

      {/* Footer: single seamless full-width blurred official logo background */}
      <footer className="relative overflow-hidden border-t border-[#FDE68A]/25 bg-[#0B3A2C] py-7">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden"
        >
          <img
            src="/logo-labyrinthe-kolda.png"
            alt=""
            className="w-full h-full object-cover object-[50%_46%] scale-125 blur-[4px] brightness-95 saturate-125 select-none"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#062118]/76 via-[#0F4C3A]/56 to-[#062118]/76" />
        </div>

        <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs font-medium text-white/95 drop-shadow-[0_1px_3px_rgba(0,0,0,0.45)]">
          <div>
            Le Labyrinthe Kolda · Kolda, Sénégal
          </div>
          <div className="flex flex-wrap items-center justify-center gap-4">
            <a
              href={buildCoordinatorContactUrl()}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#FDE68A] hover:text-white hover:underline font-mono font-semibold tabular-nums"
            >
              WhatsApp {COORDINATOR_WHATSAPP_DISPLAY}
            </a>
            <button
              type="button"
              onClick={onOpenPrivacy}
              className="inline-flex items-center gap-1 text-white hover:text-[#FDE68A] underline underline-offset-4 cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-[#A7F3D0]" aria-hidden="true" />
              <span>Confidentialité</span>
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
