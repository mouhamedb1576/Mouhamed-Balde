import { initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  setLogLevel,
  type Firestore,
} from 'firebase/firestore';
import {
  deleteObject,
  getDownloadURL,
  getStorage,
  ref as storageRef,
  uploadBytesResumable,
} from 'firebase/storage';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

// Suppress Firestore's noisy 10-second OnlineStateTracker console.error heuristic on slow mobile/proxy networks;
// actual operational errors are still surfaced via handleFirestoreError().
setLogLevel('silent');

function initDb(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        experimentalAutoDetectLongPolling: true,
        experimentalLongPollingOptions: { timeoutSeconds: 20 },
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = initDb();
export const storage = getStorage(app);
export const auth = getAuth(app);
auth.languageCode = 'fr';
export const googleProvider = new GoogleAuthProvider();

export async function uploadRoomVideoToStorage(
  blob: Blob,
  ownerUid: string,
  extension: string,
  onProgress?: (percent: number) => void
): Promise<string> {
  const safeExt = extension.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'mp4';
  const randBytes = new Uint8Array(6);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(randBytes);
  }
  const suffix = Array.from(randBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  const path = `rooms/${ownerUid}/${Date.now()}_${suffix}.${safeExt}`;
  const videoRef = storageRef(storage, path);

  const contentType = blob.type || (safeExt === 'webm' ? 'video/webm' : 'video/mp4');
  const task = uploadBytesResumable(videoRef, blob, { contentType });

  return new Promise<string>((resolve, reject) => {
    let lastActivity = Date.now();
    const stallTimer = window.setInterval(() => {
      if (Date.now() - lastActivity > 45000) {
        window.clearInterval(stallTimer);
        task.cancel();
        reject(new Error('STORAGE_TIMEOUT'));
      }
    }, 5000);

    task.on(
      'state_changed',
      (snapshot) => {
        lastActivity = Date.now();
        if (snapshot.totalBytes > 0 && onProgress) {
          onProgress(Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100));
        }
      },
      (err) => {
        window.clearInterval(stallTimer);
        reject(err);
      },
      async () => {
        window.clearInterval(stallTimer);
        try {
          const url = await getDownloadURL(task.snapshot.ref);
          resolve(url);
        } catch (err) {
          reject(err);
        }
      }
    );
  });
}

export async function deleteRoomVideoFromStorage(videoUrl?: string): Promise<void> {
  if (!videoUrl) return;
  try {
    const parsed = new URL(videoUrl);
    if (
      parsed.hostname !== 'firebasestorage.googleapis.com' &&
      !parsed.hostname.endsWith('.firebasestorage.app')
    ) {
      return;
    }
    await deleteObject(storageRef(storage, videoUrl));
  } catch {
    // Non-critical cleanup for removed listing media
  }
}

const SYNTHETIC_PHONE_DOMAIN = '@labyrinthe-kolda.app';

export function normalizePhoneDigits(raw: string): string {
  const cleaned = raw.replace(/[\s\-().]/g, '').replace(/^\+/, '');
  if (!cleaned) return '';
  const withoutZeroPrefix = cleaned.startsWith('00') ? cleaned.slice(2) : cleaned;
  const digits = withoutZeroPrefix.replace(/\D/g, '');
  if (digits.length === 9 && /^(7[05678]|3[03])/.test(digits)) {
    return `221${digits}`;
  }
  return digits;
}

export function normalizeE164Phone(raw: string): string {
  const digits = normalizePhoneDigits(raw);
  return digits ? `+${digits}` : '';
}

export function phoneToInternalEmail(phoneInput: string): string {
  const digits = normalizePhoneDigits(phoneInput);
  return `phone.${digits}${SYNTHETIC_PHONE_DOMAIN}`;
}

export function isPhoneAuthAccount(user: User | null): boolean {
  if (!user || !user.email) return false;
  return /^phone\.[0-9]{8,15}@labyrinthe-kolda\.app$/i.test(user.email);
}

export function getPublicDisplayEmail(user: User | null): string {
  if (!user || !user.email || isPhoneAuthAccount(user)) return '';
  return user.email;
}

export function isUserVerified(user: User | null): boolean {
  if (!user) return false;
  if (user.emailVerified) return true;
  if (isPhoneAuthAccount(user)) return true;
  if (user.phoneNumber && user.phoneNumber.trim().length >= 8) return true;
  return false;
}

export function formatFirebaseAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code: unknown }).code)
      : '';

  switch (code) {
    case 'auth/operation-not-allowed':
      return 'La connexion E-mail / Mot de passe doit être activée dans Firebase Console → Authentication → Méthodes de connexion.';
    case 'auth/email-already-in-use':
      return 'Un compte existe déjà avec ce numéro ou cette adresse e-mail. Connectez-vous ou utilisez « Mot de passe oublié ».';
    case 'auth/invalid-email':
      return 'Adresse e-mail ou numéro invalide.';
    case 'auth/weak-password':
      return 'Le mot de passe doit contenir au moins 6 caractères.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Identifiant ou mot de passe incorrect. Cliquez sur « Mot de passe oublié ? » pour récupérer votre accès.';
    case 'auth/too-many-requests':
      return 'Trop de tentatives. Patientez quelques minutes avant de réessayer.';
    case 'auth/popup-closed-by-user':
      return 'Connexion Google annulée avant la fin.';
    case 'auth/popup-blocked':
      return 'La fenêtre Google a été bloquée par le navigateur. Autorisez les pop-ups ou utilisez votre numéro WhatsApp / Gmail.';
    case 'auth/unauthorized-domain':
      return 'Domaine non autorisé dans Firebase Console → Authentication → Settings → Authorized domains.';
    default:
      return error instanceof Error
        ? error.message
        : 'Impossible de finaliser l’authentification.';
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  if (
    !firebaseConfig.projectId ||
    !firebaseConfig.apiKey ||
    !firebaseConfig.firestoreDatabaseId
  ) {
    console.error('Configuration Firebase incomplète.');
    return;
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return;
  }

  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('the client is offline')
    ) {
      try {
        const probeUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
          firebaseConfig.projectId
        )}/databases/${encodeURIComponent(
          firebaseConfig.firestoreDatabaseId
        )}/documents/rooms/healthcheck?key=${encodeURIComponent(firebaseConfig.apiKey)}`;
        const res = await fetch(probeUrl, { method: 'GET' });
        if (!res.ok && res.status !== 404 && res.status !== 403) {
          console.warn('Connexion Firestore instable (statut ' + res.status + ').');
        }
      } catch {
        console.warn('Connexion Firestore temporairement lente ou hors ligne.');
      }
    }
  }
}

testConnection();

export async function signInWithGooglePopup() {
  return signInWithPopup(auth, googleProvider);
}

export async function signUpWithPhoneWhatsapp(
  phoneInput: string,
  password: string,
  displayName?: string
): Promise<User> {
  const internalEmail = phoneToInternalEmail(phoneInput);
  const cred = await createUserWithEmailAndPassword(auth, internalEmail, password);
  if (displayName && displayName.trim()) {
    try {
      await updateProfile(cred.user, { displayName: displayName.trim() });
    } catch {
      // Non-critical display name update
    }
  }
  return cred.user;
}

export async function signInWithPhonePassword(
  phoneInput: string,
  password: string
): Promise<User> {
  const internalEmail = phoneToInternalEmail(phoneInput);
  const cred = await signInWithEmailAndPassword(auth, internalEmail, password);
  return cred.user;
}

export async function signUpWithEmailPassword(
  email: string,
  password: string,
  displayName?: string
): Promise<User> {
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  if (displayName && displayName.trim()) {
    try {
      await updateProfile(cred.user, { displayName: displayName.trim() });
    } catch {
      // Non-critical profile display update
    }
  }
  await sendEmailVerification(cred.user);
  return cred.user;
}

export async function signInWithEmailPassword(
  email: string,
  password: string
): Promise<User> {
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  return cred.user;
}

export async function resendCurrentUserVerificationEmail(): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('Aucun compte connecté.');
  }
  await sendEmailVerification(auth.currentUser);
}

export async function reloadCurrentUser(): Promise<User | null> {
  if (!auth.currentUser) return null;
  await auth.currentUser.reload();
  return auth.currentUser;
}

export async function sendPasswordResetToEmail(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

export async function signOutUser() {
  return signOut(auth);
}
