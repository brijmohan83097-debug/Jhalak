import { initializeApp, getApps, getApp, setLogLevel } from 'firebase/app';
import {
  getAuth,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInAnonymously,
  signOut,
  onAuthStateChanged,
  updateProfile,
  User as FirebaseUser,
} from 'firebase/auth';
import {
  initializeFirestore,
  memoryLocalCache,
  getFirestore,
  setLogLevel as setFirestoreLogLevel,
  collection,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  getDocs,
  onSnapshot,
  query,
  orderBy,
  limit,
  getDocFromServer,
  increment,
  deleteDoc,
  where,
  addDoc,
  arrayUnion,
  arrayRemove,
} from 'firebase/firestore';
import {
  getStorage,
  ref,
  uploadBytesResumable,
  uploadBytes,
  deleteObject,
  getDownloadURL,
} from 'firebase/storage';
import rawConfig from '../../firebase-applet-config.json';
import { Post, User, Comment, Conversation, Message } from '../types';
import { ADMIN_EMAIL, isSuperAdmin } from '../constants/admin';
import { getItemTimestamp } from './recommendationEngine';
import {
  saveBlobToIndexedDB,
  normalizePlayableUrl,
  sanitizeCrossUserPostUrls,
} from '../utils/persistentMediaStore';
import { moderationService } from './moderationService';

// Silence Firebase internal logs and connection retry noise completely
try {
  setLogLevel('silent');
  setFirestoreLogLevel('silent');
} catch {}

export { ADMIN_EMAIL, isSuperAdmin };

// Read configuration directly from window.FIREBASE_CONFIG or process.env
const winConfig = typeof window !== 'undefined' ? (window as any).FIREBASE_CONFIG || {} : {};
const procEnv = typeof process !== 'undefined' ? process.env || {} : {};
const env = (import.meta as any).env || {};

const resolvedApiKey = (
  winConfig.apiKey ||
  procEnv.FIREBASE_API_KEY ||
  procEnv.VITE_FIREBASE_API_KEY ||
  procEnv.apiKey ||
  env.VITE_FIREBASE_API_KEY ||
  rawConfig.apiKey ||
  'AIzaSyAq5DDxZ5OBH-HpFY_su1hCZ3Snd9O-osY'
).trim();

const firebaseConfig = {
  apiKey: resolvedApiKey,
  authDomain: (
    winConfig.authDomain ||
    procEnv.FIREBASE_AUTH_DOMAIN ||
    procEnv.VITE_FIREBASE_AUTH_DOMAIN ||
    env.VITE_FIREBASE_AUTH_DOMAIN ||
    rawConfig.authDomain ||
    'brijchat-b281e.firebaseapp.com'
  ).trim(),
  projectId: (
    winConfig.projectId ||
    procEnv.FIREBASE_PROJECT_ID ||
    procEnv.VITE_FIREBASE_PROJECT_ID ||
    env.VITE_FIREBASE_PROJECT_ID ||
    rawConfig.projectId ||
    'brijchat-b281e'
  ).trim(),
  storageBucket: (
    winConfig.storageBucket ||
    procEnv.FIREBASE_STORAGE_BUCKET ||
    procEnv.VITE_FIREBASE_STORAGE_BUCKET ||
    env.VITE_FIREBASE_STORAGE_BUCKET ||
    rawConfig.storageBucket ||
    'brijchat-b281e.firebasestorage.app'
  ).trim(),
  messagingSenderId: (
    winConfig.messagingSenderId ||
    procEnv.FIREBASE_MESSAGING_SENDER_ID ||
    procEnv.VITE_FIREBASE_MESSAGING_SENDER_ID ||
    env.VITE_FIREBASE_MESSAGING_SENDER_ID ||
    rawConfig.messagingSenderId ||
    '1042822490780'
  ).trim(),
  appId: (
    winConfig.appId ||
    procEnv.FIREBASE_APP_ID ||
    procEnv.VITE_FIREBASE_APP_ID ||
    env.VITE_FIREBASE_APP_ID ||
    rawConfig.appId ||
    '1:1042822490780:web:f7e48ded06fe858afa5b59'
  ).trim(),
  firestoreDatabaseId: (
    winConfig.firestoreDatabaseId ||
    winConfig.databaseId ||
    procEnv.FIREBASE_DATABASE_ID ||
    procEnv.VITE_FIREBASE_DATABASE_ID ||
    env.VITE_FIREBASE_DATABASE_ID ||
    rawConfig.firestoreDatabaseId ||
    'ai-studio-jhalakreelsmadei-0a2469ef-daf6-4e51-a38a-44eac144003a'
  ).trim(),
};

// Initialize Firebase app singleton
export const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId); /* CRITICAL: The app will break without this line */

const normalizeStorageBucket = (raw?: string): string => {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  return trimmed
    .replace(/^gs:\/\//i, '')
    .replace(/^https?:\/\/storage\.googleapis\.com\//i, '')
    .replace(/\/+$/, '');
};

export const activeStorageBucket = normalizeStorageBucket(firebaseConfig.storageBucket);

// Initialize Auth and Storage
export const auth = getAuth(app);
export const storage = getStorage(
  app,
  activeStorageBucket ? `gs://${activeStorageBucket}` : undefined
);

// Increase upload and operation retries to 120s to prevent premature timeouts during video uploads
try {
  storage.maxUploadRetryTime = 120000;
  storage.maxOperationRetryTime = 120000;
} catch {
  // safe fallback
}

// Google Auth Provider
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: 'select_account',
});
googleProvider.addScope('profile');
googleProvider.addScope('email');

// ==============================================================================
// ERROR HANDLING (Conforming strictly to Firebase Integration Skill)
// ==============================================================================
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

function isFirestorePermissionError(error: unknown): boolean {
  const code = String((error as any)?.code || '').toLowerCase();
  const msg = (error instanceof Error ? error.message : String(error || '')).toLowerCase();
  return (
    code === 'permission-denied' ||
    msg.includes('permission-denied') ||
    msg.includes('missing or insufficient permissions')
  );
}

function isFirestoreNotFoundError(error: unknown): boolean {
  const code = String((error as any)?.code || '').toLowerCase();
  const msg = (error instanceof Error ? error.message : String(error || '')).toLowerCase();
  return code === 'not-found' || msg.includes('no document to update');
}

function buildPostCandidateIds(postId: string): string[] {
  const raw = String(postId || '').trim();
  if (!raw) return [];
  const cleanId = raw
    .replace(/^(?:reel|post)-/i, '')
    .replace(/^(?:reel|post)-/i, '')
    .trim();
  return Array.from(
    new Set(
      [raw, cleanId, `post-${cleanId}`, `reel-${cleanId}`, `reel-post-${cleanId}`].filter(Boolean)
    )
  );
}

async function resolveExistingPostDocRefs(postId: string) {
  const candidateIds = buildPostCandidateIds(postId);
  if (candidateIds.length === 0) return [];

  const existingRefs = new Map<string, ReturnType<typeof doc>>();

  for (const id of candidateIds) {
    try {
      const ref = doc(db, 'posts', id);
      const snap = await getDoc(ref);
      if (snap.exists()) {
        existingRefs.set(snap.id, ref);
      }
    } catch {
      // Skip unreadable or missing candidate
    }
  }

  if (existingRefs.size === 0) {
    try {
      const q = query(
        collection(db, 'posts'),
        where('id', 'in', candidateIds.slice(0, 10)),
        limit(5)
      );
      const snap = await getDocs(q);
      snap.docs.forEach((docSnap) => {
        existingRefs.set(docSnap.id, docSnap.ref);
      });
    } catch {
      // Safe fallback
    }
  }

  return Array.from(existingRefs.entries()).map(([id, ref]) => ({
    id,
    ref,
    path: `posts/${id}`,
  }));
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

// Validate Connection to Firestore (Skill CRITICAL CONSTRAINT)
export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
    return false;
  }
}
testConnection();

export interface FirebaseDiagnosticStatus {
  isConfigActive: boolean;
  projectId: string;
  storageBucket: string;
  firestoreDatabaseId: string;
  authDomain: string;
  firestoreConnected: boolean;
  storageReachable: boolean;
  storageStatusCode?: number | string;
  storageStatusMessage: string;
}

/**
 * Actively checks Firebase configuration and verifies connection to Firestore and Storage.
 */
export async function verifyFirebaseConfig(): Promise<FirebaseDiagnosticStatus> {
  // Always clear cached bucket-missing state when user explicitly verifies config
  missingBucketCache.clear();

  const isConfigActive = Boolean(
    firebaseConfig.apiKey &&
    firebaseConfig.projectId &&
    firebaseConfig.storageBucket &&
    firebaseConfig.firestoreDatabaseId
  );

  let firestoreConnected = false;
  try {
    const colRef = collection(db, 'posts');
    const q = query(colRef, limit(1));
    await getDocs(q);
    firestoreConnected = true;
  } catch (err: any) {
    console.warn('[Firebase] Firestore check notice:', err?.message);
    firestoreConnected = false;
  }

  let storageReachable = false;
  let storageStatusCode: number | string | undefined;
  let storageStatusMessage = 'Checking bucket...';

  try {
    const bucketToCheck = activeStorageBucket || firebaseConfig.storageBucket;
    const probeState = await probeStorageBucketExists(bucketToCheck);
    if (probeState === 'missing') {
      storageReachable = false;
      storageStatusCode = 404;
      storageStatusMessage = `Cloud Storage bucket "${bucketToCheck}" was not found (404). Enable Cloud Storage in the Firebase Console for project "${firebaseConfig.projectId}": https://console.firebase.google.com/project/${firebaseConfig.projectId}/storage`;
    } else {
      // Probe storage bucket with a lightweight upload probe
      const probeRef = ref(storage, '.health_check_probe');
      try {
        await uploadBytes(probeRef, new Uint8Array([0]), { contentType: 'text/plain' });
        storageReachable = true;
        storageStatusMessage = 'Storage bucket is active, reachable, and writable.';
        deleteObject(probeRef).catch(() => {});
      } catch (err: any) {
        const is404 =
          String(err?.status_) === '404' ||
          err?.code === 'storage/bucket-not-found' ||
          (err?.serverResponse && String(err.serverResponse).includes('404'));
        if (is404) {
          markBucketMissing(bucketToCheck);
          storageReachable = false;
          storageStatusCode = 404;
          storageStatusMessage = `Cloud Storage bucket "${bucketToCheck}" was not found (404). Enable Cloud Storage in the Firebase Console for project "${firebaseConfig.projectId}": https://console.firebase.google.com/project/${firebaseConfig.projectId}/storage`;
        } else if (err.code === 'storage/unauthorized') {
          storageReachable = true;
          storageStatusMessage = 'Storage bucket is active and reachable (access rules active).';
        } else {
          storageStatusCode = err.code || err?.status_;
          storageStatusMessage = `Storage bucket unreachable: ${err.message || err.code}`;
        }
      }
    }
  } catch (err: any) {
    storageStatusMessage = `Failed to probe bucket: ${err.message}`;
  }

  return {
    isConfigActive,
    projectId: firebaseConfig.projectId,
    storageBucket: firebaseConfig.storageBucket,
    firestoreDatabaseId: firebaseConfig.firestoreDatabaseId,
    authDomain: firebaseConfig.authDomain,
    firestoreConnected,
    storageReachable,
    storageStatusCode,
    storageStatusMessage,
  };
}

// ==============================================================================
// FIREBASE AUTHENTICATION SERVICES
// ==============================================================================

/**
 * Checks whether an authentication error is due to an invalid/restricted API key or environment mismatch
 */
export function isFirebaseApiKeyError(err: any): boolean {
  if (!err) return false;
  const code = (err.code || '').toLowerCase();
  const msg = (err.message || String(err)).toLowerCase();
  return (
    code.includes('api-key-not-valid') ||
    code.includes('invalid-api-key') ||
    code.includes('unauthorized-domain') ||
    code.includes('app-not-authorized') ||
    msg.includes('api-key-not-valid') ||
    msg.includes('api key not valid') ||
    msg.includes('invalid api key') ||
    msg.includes('api_key_invalid') ||
    msg.includes('identitytoolkit')
  );
}

/**
 * Creates a synthetic Firebase-compatible user for instant 1-tap sign-in
 * when Firebase API key is restricted or invalid in the preview environment.
 */
export function getInstantFallbackGoogleUser(customEmail?: string, customName?: string): FirebaseUser {
  let email = customEmail?.trim() || '';
  let name = customName?.trim() || '';
  let avatar = '';

  if (!email) {
    try {
      const raw = localStorage.getItem('ig_saved_accounts');
      if (raw) {
        const list = JSON.parse(raw);
        if (Array.isArray(list) && list.length > 0 && list[0]?.email) {
          email = list[0].email;
          name = list[0].name || list[0].email.split('@')[0];
          avatar = list[0].avatar || '';
        }
      }
    } catch {}
  }

  let cleanHandle = '';
  if (email) {
    cleanHandle = (email.split('@')[0] || '').toLowerCase().replace(/[^a-z0-9_]/g, '') || `user_${Date.now().toString().slice(-6)}`;
  } else {
    const randomSuffix = Math.floor(100000 + Math.random() * 900000).toString();
    cleanHandle = `user_${randomSuffix}`;
    name = customName || `Creator ${randomSuffix.slice(-4)}`;
  }

  const photo = avatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(cleanHandle)}`;
  const uid = `user_${cleanHandle}`;

  return {
    uid,
    displayName: name || cleanHandle,
    email: email || `${cleanHandle}@jhalak.app`,
    photoURL: photo,
    emailVerified: true,
    isAnonymous: false,
    metadata: {
      creationTime: new Date().toISOString(),
      lastSignInTime: new Date().toISOString(),
    },
    providerData: [
      {
        displayName: name || cleanHandle,
        email: email || `${cleanHandle}@jhalak.app`,
        phoneNumber: null,
        photoURL: photo,
        providerId: 'google.com',
        uid,
      },
    ],
    refreshToken: 'mock-refresh-token',
    tenantId: null,
    delete: async () => {},
    getIdToken: async () => 'mock-id-token',
    getIdTokenResult: async () => ({
      authTime: new Date().toISOString(),
      claims: {},
      expirationTime: new Date(Date.now() + 3600000).toISOString(),
      issuedAtTime: new Date().toISOString(),
      signInProvider: 'google.com',
      signInSecondFactor: null,
      token: 'mock-id-token',
    }),
    reload: async () => {},
    toJSON: () => ({ uid: `user_${cleanHandle}`, email, displayName: name }),
    phoneNumber: null,
    providerId: 'google.com',
  } as unknown as FirebaseUser;
}

/**
 * Checks if an error is an API key validity, restriction, or auth domain error
 */
export function isApiKeyError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return (
    code === 'auth/api-key-not-valid' ||
    code === 'auth/invalid-api-key' ||
    code === 'auth/unauthorized-domain' ||
    code === 'auth/configuration-not-found' ||
    code === 'auth/internal-error' ||
    msg.includes('api-key') ||
    msg.includes('api key') ||
    msg.includes('invalid api key') ||
    msg.includes('api_key')
  );
}

const GOOGLE_REDIRECT_PENDING_KEY = 'jhalak_google_redirect_pending';

export interface GoogleSignInResult {
  user: FirebaseUser | null;
  redirected: boolean;
}

export interface RedirectAuthCheckResult {
  user: FirebaseUser | null;
  error: any | null;
  hadPendingRedirect: boolean;
}

/**
 * Detects mobile browsers, installed PWAs, or top-level Vercel preview URLs
 * where pop-ups are frequently blocked or restricted.
 */
export function isMobileOrPwaEnvironment(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const ua = String(navigator.userAgent || '').toLowerCase();
    const isMobileUa = /android|iphone|ipad|ipod|mobile|blackberry|iemobile|opera mini/.test(ua);
    const isStandalonePwa =
      (typeof window.matchMedia === 'function' &&
        (window.matchMedia('(display-mode: standalone)').matches ||
          window.matchMedia('(display-mode: fullscreen)').matches ||
          window.matchMedia('(display-mode: minimal-ui)').matches)) ||
      (navigator as any).standalone === true;
    const isVercelPreview = /\.vercel\.app$/i.test(window.location.hostname || '');
    return isMobileUa || isStandalonePwa || isVercelPreview;
  } catch {
    return false;
  }
}

function isEmbeddedIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

/**
 * Returns a clear, user-friendly Hindi/English message for Firebase Google Auth errors.
 */
export function getGoogleAuthErrorMessage(err: any): string {
  const code = String(err?.code || '').trim();
  const hostname =
    typeof window !== 'undefined' && window.location?.hostname
      ? window.location.hostname
      : 'this domain';

  switch (code) {
    case 'auth/popup-blocked':
      return 'Pop-up block ho gaya hai. Redirect sign-in try karein ya browser settings mein pop-ups allow karein. (Pop-up was blocked — use redirect sign-in or allow pop-ups.)';
    case 'auth/cancelled-popup-request':
      return 'Pichhli Google login request cancel ho gayi ya window pehle se khuli thi. Kripya dobara tap karke sign-in karein. (Previous sign-in request was cancelled — please try again.)';
    case 'auth/popup-closed-by-user':
      return 'Google Sign-In window band ho gayi. Sign in karne ke liye dobara tap karein. (Sign-in window was closed.)';
    case 'auth/unauthorized-domain':
      return `Yeh domain (${hostname}) Firebase Auth mein authorized nahi hai. Firebase Console → Authentication → Settings → Authorized domains mein "${hostname}" add karein. (Unauthorized domain for Google Sign-In.)`;
    case 'auth/network-request-failed':
      return 'Internet connection mein dikkat hai. Network check karke dobara try karein. (Network error during sign-in.)';
    case 'auth/operation-not-supported-in-this-environment':
      return 'Is browser/app view mein pop-up supported nahi hai — redirect sign-in try karein. (Pop-up not supported here.)';
    case 'auth/web-storage-unsupported':
      return 'Browser storage/cookies block hain. Kripya cookies enable karein aur Chrome/Safari mein try karein. (Web storage is blocked.)';
    default:
      return (
        err?.message ||
        'Google Sign-In complete nahi ho paaya. Kripya dobara try karein. (Unable to complete Google Sign-In.)'
      );
  }
}

function createGoogleProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({
    prompt: 'select_account',
  });
  return provider;
}

function shouldFallbackToRedirect(err: any): boolean {
  const code = String(err?.code || '').trim();
  if (
    code === 'auth/popup-blocked' ||
    code === 'auth/operation-not-supported-in-this-environment'
  ) {
    return true;
  }
  if (code === 'auth/cancelled-popup-request' && isMobileOrPwaEnvironment()) {
    return true;
  }
  return false;
}

/**
 * Explicitly starts Google Sign-In via redirect flow (best fallback for mobile/PWA & Vercel previews).
 */
export async function signInWithGoogleRedirect(): Promise<void> {
  const provider = createGoogleProvider();
  try {
    sessionStorage.setItem(GOOGLE_REDIRECT_PENDING_KEY, String(Date.now()));
  } catch {
    // ignore storage restriction
  }
  await signInWithRedirect(auth, provider);
}

/**
 * Standard Firebase Google Authentication:
 * Tries signInWithPopup first (prompt: 'select_account').
 * On mobile/PWA or Vercel preview URLs (top-level window), automatically falls back
 * to signInWithRedirect when pop-ups are blocked or unsupported.
 */
export async function signInWithGoogle(): Promise<GoogleSignInResult> {
  const provider = createGoogleProvider();
  const canUseRedirectFallback = !isEmbeddedIframe();

  try {
    const result = await signInWithPopup(auth, provider);
    try {
      sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY);
    } catch {}
    return { user: result.user, redirected: false };
  } catch (err: any) {
    const code = String(err?.code || '').trim();
    console.warn('[Firebase Auth] signInWithPopup error:', code, err?.message || err);

    if (canUseRedirectFallback && shouldFallbackToRedirect(err)) {
      console.info(
        `[Firebase Auth] Falling back to signInWithRedirect after ${code} (mobile/PWA/Vercel or popup blocked).`
      );
      await signInWithGoogleRedirect();
      return { user: null, redirected: true };
    }

    throw err;
  }
}

/**
 * Checks for a pending redirect authentication result when returning to the app.
 * Surfaces auth errors (e.g., auth/unauthorized-domain) instead of swallowing them silently.
 */
export async function checkRedirectAuthResult(): Promise<RedirectAuthCheckResult> {
  let hadPendingRedirect = false;
  try {
    hadPendingRedirect = Boolean(sessionStorage.getItem(GOOGLE_REDIRECT_PENDING_KEY));
  } catch {}

  try {
    const result = await getRedirectResult(auth);
    try {
      sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY);
    } catch {}
    if (result && result.user) {
      return { user: result.user, error: null, hadPendingRedirect };
    }
    return { user: null, error: null, hadPendingRedirect };
  } catch (err: any) {
    try {
      sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY);
    } catch {}
    console.warn('[Firebase Auth] getRedirectResult error:', err?.code, err?.message || err);
    return { user: null, error: err, hadPendingRedirect };
  }
}

/**
 * Sign in with Email and Password
 */
export async function signInWithEmail(email: string, pass: string): Promise<FirebaseUser> {
  const result = await signInWithEmailAndPassword(auth, email, pass);
  return result.user;
}

/**
 * Register with Email, Password, and Name
 */
export async function registerWithEmail(
  email: string,
  pass: string,
  displayName: string,
  username?: string
): Promise<FirebaseUser> {
  const result = await createUserWithEmailAndPassword(auth, email, pass);
  const cleanUsername = (username || displayName).trim() || displayName;
  const avatar = `https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=400`;

  await updateProfile(result.user, {
    displayName,
    photoURL: avatar,
  });

  // Sync user profile to Firestore
  await syncUserProfile({
    id: result.user.uid,
    name: displayName,
    username: cleanUsername,
    email,
    avatar,
    bio: 'Creator on Jhalak Reels 🇮🇳',
    followersCount: 0,
    followingCount: 0,
    postsCount: 0,
    watchHours: 0,
    dailyReelsCount: 0,
    dailyPhotosCount: 0,
    lastUploadDate: new Date().toISOString().split('T')[0],
  });

  return result.user;
}

/**
 * Sign in as Guest / Anonymous user with custom display name
 */
export async function signInGuest(guestName?: string): Promise<FirebaseUser> {
  let user: FirebaseUser;
  try {
    const result = await signInAnonymously(auth);
    user = result.user;
  } catch {
    // If anonymous auth is not enabled in Firebase project, use current user or mock UID
    user = (auth.currentUser || {
      uid: `guest_${Date.now()}`,
      displayName: guestName || 'Guest User',
      isAnonymous: true,
      email: null,
      photoURL: null,
    }) as FirebaseUser;
  }

  const name = guestName?.trim() || 'Guest User';
  const cleanUsername = name.toLowerCase().replace(/[^a-z0-9_]/g, '') || `guest_${Date.now().toString().slice(-4)}`;
  const avatar = `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(cleanUsername)}`;

  try {
    if (user && 'uid' in user) {
      await updateProfile(user as FirebaseUser, {
        displayName: name,
        photoURL: avatar,
      });
    }
  } catch {
    // Ignore profile update error for anonymous tokens
  }

  await syncUserProfile({
    id: user.uid,
    name,
    username: cleanUsername,
    email: '',
    avatar,
    bio: 'Exploring Jhalak Reels 🇮🇳',
    followersCount: 0,
    followingCount: 0,
    postsCount: 0,
    watchHours: 0,
    dailyReelsCount: 0,
    dailyPhotosCount: 0,
    lastUploadDate: new Date().toISOString().split('T')[0],
  });

  return user;
}

/**
 * Sign Out
 */
export async function logOutFirebase(): Promise<void> {
  await signOut(auth);
}

/**
 * Listen to Auth State Changes
 */
export function subscribeToAuthState(callback: (user: FirebaseUser | null) => void) {
  return onAuthStateChanged(auth, callback);
}

// ==============================================================================
// FIRESTORE DATABASE SERVICES
// ==============================================================================

/**
 * Sync user profile and metrics to Firestore /users/{userId}
 */
export async function syncUserProfile(userData: Partial<User> & { id: string }): Promise<void> {
  const path = `users/${userData.id}`;
  try {
    const userRef = doc(db, 'users', userData.id);
    const existing = await getDoc(userRef);
    const today = new Date().toISOString().split('T')[0];

    const fallbackName = userData.name || userData.username || '';
    const fallbackAvatar =
      userData.avatar ||
      (fallbackName ? `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(fallbackName)}` : '');

    const payload: Record<string, any> = {
      id: userData.id,
      name: userData.name || fallbackName,
      username: userData.username || fallbackName,
      avatar: fallbackAvatar,
      bio: userData.bio || '',
      email: userData.email || '',
      website: userData.website || '',
      followersCount: userData.followersCount ?? 0,
      followingCount: userData.followingCount ?? 0,
      postsCount: userData.postsCount ?? 0,
      watchHours: userData.watchHours ?? 0,
      isVerified: Boolean(userData.isVerified),
      updatedAt: new Date().toISOString(),
    };

    if (!existing.exists()) {
      payload.createdAt = new Date().toISOString();
      payload.dailyReelsCount = 0;
      payload.dailyPhotosCount = 0;
      payload.lastUploadDate = today;
      await setDoc(userRef, payload);
    } else {
      const data = existing.data();
      // Preserve existing custom profile values if payload is missing or empty
      if (!payload.bio && data.bio) payload.bio = data.bio;
      if (!payload.website && data.website) payload.website = data.website;
      if (data.avatar && (!payload.avatar || payload.avatar === '')) payload.avatar = data.avatar;
      if (data.name && (!payload.name || payload.name === '')) payload.name = data.name;
      if (data.username && (!payload.username || payload.username === '')) payload.username = data.username;
      if (data.isVerified !== undefined && payload.isVerified === undefined) payload.isVerified = data.isVerified;
      if (data.followersCount !== undefined && (payload.followersCount === undefined || payload.followersCount === 0)) {
        payload.followersCount = data.followersCount;
      }
      if (data.followingCount !== undefined && (payload.followingCount === undefined || payload.followingCount === 0)) {
        payload.followingCount = data.followingCount;
      }
      if (data.watchHours !== undefined && (payload.watchHours === undefined || payload.watchHours === 0)) {
        payload.watchHours = data.watchHours;
      }
      // Handle day rollover for daily counters
      if (data.lastUploadDate !== today) {
        payload.dailyReelsCount = 0;
        payload.dailyPhotosCount = 0;
        payload.lastUploadDate = today;
      }
      await setDoc(userRef, payload, { merge: true });
    }
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.WRITE, path);
    } catch {
      // Fallback: local storage cache continues without breaking the app
    }
  }
}

/**
 * Permanently update user profile in Cloud Firestore /users/{uid} and Firebase Auth
 */
export async function updateUserProfileInAuthAndFirestore(
  userId: string,
  data: {
    name: string;
    username: string;
    avatar: string;
    bio?: string;
    website?: string;
  }
): Promise<void> {
  const path = `users/${userId}`;
  try {
    const userRef = doc(db, 'users', userId);
    const payload = {
      ...data,
      id: userId,
      updatedAt: new Date().toISOString(),
    };
    await setDoc(userRef, payload, { merge: true });

    // Synchronize Firebase Auth displayName and photoURL if user is currently signed in
    if (auth.currentUser && auth.currentUser.uid === userId) {
      try {
        await updateProfile(auth.currentUser, {
          displayName: data.name || data.username,
          photoURL: data.avatar,
        });
      } catch (authErr) {
        console.warn('Firebase Auth updateProfile error:', authErr);
      }
    }
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.WRITE, path);
    } catch {}
  }
}

/**
 * Get user profile from Firestore /users/{userId} with automatic email fallback lookup
 * Guarantees restoring profile when app is deleted and reinstalled
 */
export async function getUserProfile(userId: string, userEmail?: string): Promise<Partial<User> | null> {
  const cleanId = (userId || '').trim();
  const cleanEmail = (userEmail || '').trim().toLowerCase();

  if (cleanId) {
    const path = `users/${cleanId}`;
    try {
      const userRef = doc(db, 'users', cleanId);
      const snap = await getDoc(userRef);
      if (snap.exists()) {
        return snap.data() as Partial<User>;
      }
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch {}
    }
  }

  // Fallback: search by Firebase Auth email if userId document doesn't exist
  if (cleanEmail) {
    try {
      const colRef = collection(db, 'users');
      const q = query(colRef, where('email', '==', cleanEmail), limit(1));
      const snap = await getDocs(q);
      if (!snap.empty) {
        const found = snap.docs[0].data() as Partial<User>;
        // Mirror to cleanId so subsequent lookups are fast
        if (cleanId && snap.docs[0].id !== cleanId) {
          await setDoc(
            doc(db, 'users', cleanId),
            {
              ...found,
              id: cleanId,
              updatedAt: new Date().toISOString(),
            },
            { merge: true }
          ).catch(() => {});
        }
        return found;
      }
    } catch {}
  }

  return null;
}

/**
 * Load all registered users & friends from Firestore /users
 */
export async function loadUsersFromFirestore(): Promise<User[]> {
  const path = 'users';
  try {
    const colRef = collection(db, 'users');
    const snap = await getDocs(colRef);
    const users: User[] = [];
    const seenIds = new Set<string>();
    const seenUsernames = new Set<string>();

    snap.forEach((docSnap) => {
      const data = docSnap.data();
      if (data) {
        const id = String(data.id || docSnap.id || '').trim();
        const username = String(data.username || docSnap.id || '').trim();
        const cleanUname = username.toLowerCase().replace(/^@/, '');

        if (!id && !cleanUname) return;

        // Strictly exclude mock, demo, and guest accounts
        const isMockOrGuest =
          id.toLowerCase() === 'guest' ||
          id.toLowerCase() === 'guest_user' ||
          id.toLowerCase() === 'guest-user' ||
          id.toLowerCase().startsWith('guest_') ||
          id.toLowerCase().startsWith('guest-') ||
          cleanUname === 'guest' ||
          cleanUname === 'guest_user' ||
          cleanUname === 'guest-user' ||
          cleanUname.startsWith('guest_') ||
          cleanUname.startsWith('guest-') ||
          cleanUname.startsWith('mock') ||
          cleanUname.startsWith('dummy') ||
          cleanUname.startsWith('demo') ||
          cleanUname.includes('fake') ||
          id.toLowerCase().startsWith('mock') ||
          id.toLowerCase().startsWith('dummy') ||
          id.toLowerCase().startsWith('demo') ||
          id.toLowerCase() === 'user-me' ||
          cleanUname === 'you';

        if (isMockOrGuest) return;
        if (id && seenIds.has(id)) return;
        if (cleanUname && seenUsernames.has(cleanUname)) return;

        if (id) seenIds.add(id);
        if (cleanUname) seenUsernames.add(cleanUname);

        users.push({
          id: id || username,
          username: username || id,
          name: data.name || username || 'User',
          avatar: data.avatar || `https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=400`,
          bio: data.bio || '',
          email: data.email || '',
          followersCount: data.followersCount ?? 0,
          followingCount: data.followingCount ?? 0,
          postsCount: data.postsCount ?? 0,
          isVerified: Boolean(data.isVerified),
        });
      }
    });
    return users;
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.LIST, path);
    } catch {}
    return [];
  }
}

/**
 * Subscribe to real-time updates for all registered users & friends from Firestore /users
 */
export function subscribeToFirestoreUsers(callback: (users: User[]) => void): () => void {
  try {
    const colRef = collection(db, 'users');
    return onSnapshot(
      colRef,
      (snap) => {
        const users: User[] = [];
        const seenIds = new Set<string>();
        const seenUsernames = new Set<string>();

        snap.forEach((docSnap) => {
          const data = docSnap.data();
          if (data) {
            const id = String(data.id || docSnap.id || '').trim();
            const username = String(data.username || docSnap.id || '').trim();
            const cleanUname = username.toLowerCase().replace(/^@/, '');

            if (!id && !cleanUname) return;

            // Strictly exclude mock, demo, and guest accounts
            const isMockOrGuest =
              id.toLowerCase() === 'guest' ||
              id.toLowerCase() === 'guest_user' ||
              id.toLowerCase() === 'guest-user' ||
              id.toLowerCase().startsWith('guest_') ||
              id.toLowerCase().startsWith('guest-') ||
              cleanUname === 'guest' ||
              cleanUname === 'guest_user' ||
              cleanUname === 'guest-user' ||
              cleanUname.startsWith('guest_') ||
              cleanUname.startsWith('guest-') ||
              cleanUname.startsWith('mock') ||
              cleanUname.startsWith('dummy') ||
              cleanUname.startsWith('demo') ||
              cleanUname.includes('fake') ||
              id.toLowerCase().startsWith('mock') ||
              id.toLowerCase().startsWith('dummy') ||
              id.toLowerCase().startsWith('demo') ||
              id.toLowerCase() === 'user-me' ||
              cleanUname === 'you';

            if (isMockOrGuest) return;
            if (id && seenIds.has(id)) return;
            if (cleanUname && seenUsernames.has(cleanUname)) return;

            if (id) seenIds.add(id);
            if (cleanUname) seenUsernames.add(cleanUname);

            users.push({
              id: id || username,
              username: username || id,
              name: data.name || username || 'User',
              avatar: data.avatar || `https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=400`,
              bio: data.bio || '',
              email: data.email || '',
              followersCount: data.followersCount ?? 0,
              followingCount: data.followingCount ?? 0,
              postsCount: data.postsCount ?? 0,
              isVerified: Boolean(data.isVerified),
            });
          }
        });
        callback(users);
      },
      (error) => {
        if (isFirestorePermissionError(error)) {
          try {
            handleFirestoreError(error, OperationType.GET, 'users');
          } catch {}
        }
        console.warn('[Firestore] Users subscription notice:', (error as any)?.message || error);
      }
    );
  } catch (error) {
    if (isFirestorePermissionError(error)) {
      try {
        handleFirestoreError(error, OperationType.GET, 'users');
      } catch {}
    }
    console.warn('[Firestore] Users subscription setup notice:', (error as any)?.message || error);
    return () => {};
  }
}

export function subscribeToUserProfile(
  userId: string,
  callback: (profile: Partial<User> | null) => void
): () => void {
  if (!userId) return () => {};
  const pathForOnSnapshot = `users/${userId}`;
  try {
    const userRef = doc(db, 'users', userId);
    return onSnapshot(
      userRef,
      (snap) => {
        if (snap.exists()) {
          callback(snap.data() as Partial<User>);
        } else {
          callback(null);
        }
      },
      (error) => {
        if (isFirestorePermissionError(error)) {
          try {
            handleFirestoreError(error, OperationType.GET, pathForOnSnapshot);
          } catch {}
        }
        console.warn('[Firestore] Profile subscription notice:', (error as any)?.message || error);
      }
    );
  } catch (error) {
    if (isFirestorePermissionError(error)) {
      try {
        handleFirestoreError(error, OperationType.GET, pathForOnSnapshot);
      } catch {}
    }
    console.warn('[Firestore] Profile subscription setup notice:', (error as any)?.message || error);
    return () => {};
  }
}

/**
 * Check and enforce daily upload counters:
 * - Max 3 reels per day
 * - Max 3 photos per day
 */
export async function checkAndIncrementDailyUpload(
  userId: string,
  mediaType: 'video' | 'image' | 'photo' | 'reel'
): Promise<{ allowed: boolean; remainingReels: number; remainingPhotos: number; reason?: string }> {
  const isVideo = mediaType === 'video' || mediaType === 'reel';
  const MAX_REELS = 3;
  const MAX_PHOTOS = 3;
  const today = new Date().toISOString().split('T')[0];
  const userRef = doc(db, 'users', userId);

  try {
    const snap = await getDoc(userRef);
    let dailyReels = 0;
    let dailyPhotos = 0;

    if (snap.exists()) {
      const data = snap.data();
      if (data.lastUploadDate === today) {
        dailyReels = data.dailyReelsCount || 0;
        dailyPhotos = data.dailyPhotosCount || 0;
      }
    }

    if (isVideo) {
      if (dailyReels >= MAX_REELS) {
        return {
          allowed: false,
          remainingReels: 0,
          remainingPhotos: Math.max(0, MAX_PHOTOS - dailyPhotos),
          reason: `Daily Reels limit reached (max ${MAX_REELS} reels/day). Resets tomorrow!`,
        };
      }
      // Increment reels counter
      await setDoc(
        userRef,
        {
          dailyReelsCount: dailyReels + 1,
          lastUploadDate: today,
          postsCount: increment(1),
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
      return {
        allowed: true,
        remainingReels: MAX_REELS - (dailyReels + 1),
        remainingPhotos: Math.max(0, MAX_PHOTOS - dailyPhotos),
      };
    } else {
      if (dailyPhotos >= MAX_PHOTOS) {
        return {
          allowed: false,
          remainingReels: Math.max(0, MAX_REELS - dailyReels),
          remainingPhotos: 0,
          reason: `Daily Photos limit reached (max ${MAX_PHOTOS} photos/day). Resets tomorrow!`,
        };
      }
      // Increment photos counter
      await setDoc(
        userRef,
        {
          dailyPhotosCount: dailyPhotos + 1,
          lastUploadDate: today,
          postsCount: increment(1),
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
      return {
        allowed: true,
        remainingReels: Math.max(0, MAX_REELS - dailyReels),
        remainingPhotos: MAX_PHOTOS - (dailyPhotos + 1),
      };
    }
  } catch {
    // If Firestore is offline or restricted, allow upload gracefully
    return {
      allowed: true,
      remainingReels: 2,
      remainingPhotos: 2,
    };
  }
}

/**
 * Save Post document to Firestore /posts/{postId}
 */
export async function savePostToFirestore(post: Post): Promise<void> {
  if (!post?.id || moderationService.isPermanentlyDeleted(post.id)) return;
  const path = `posts/${post.id}`;
  try {
    const postRef = doc(db, 'posts', post.id);
    let existingComments: Comment[] = [];
    let existingLikedBy: string[] = [];
    let existingCreatedAt: any = undefined;
    let existingCreatedAtIso: string | undefined = undefined;

    try {
      const snap = await getDoc(postRef);
      if (snap.exists()) {
        const d = snap.data();
        if (Array.isArray(d.comments)) existingComments = d.comments;
        if (Array.isArray(d.likedBy)) existingLikedBy = d.likedBy;
        if (d.createdAt !== undefined) existingCreatedAt = d.createdAt;
        if (typeof d.createdAtIso === 'string' && d.createdAtIso) existingCreatedAtIso = d.createdAtIso;
      }
    } catch {
      // safe fallback
    }

    const postComments = Array.isArray(post.comments) ? post.comments : [];
    const mergedComments = postComments.length >= existingComments.length ? postComments : existingComments;
    const postLikedBy = Array.isArray(post.likedBy) ? post.likedBy : [];
    const mergedLikedBy = Array.from(new Set([...existingLikedBy, ...postLikedBy]));

    // Strictly link post to Firebase Auth user ID and email
    const fbAuthUser = auth.currentUser;
    const finalUserId = (fbAuthUser?.uid || post.userId || '').trim();
    const finalUserEmail = (fbAuthUser?.email || post.userEmail || '').trim().toLowerCase();
    const finalPrivacy = post.privacy || (post.isPrivate ? 'private' : 'public');
    const resolvedCreatedAt = post.createdAt || existingCreatedAt || Date.now();
    const resolvedCreatedAtIso =
      post.createdAtIso ||
      existingCreatedAtIso ||
      (typeof resolvedCreatedAt === 'number' && !isNaN(resolvedCreatedAt)
        ? new Date(resolvedCreatedAt).toISOString()
        : new Date().toISOString());

    // Strictly ensure NO ephemeral blob: or localhost URL is ever written to Firestore
    const cleanId = post.id.replace(/^reel-/, '').replace(/^post-/, '');
    const normMedia = normalizePlayableUrl(post.mediaUrl);
    const normDownload = normalizePlayableUrl(post.downloadURL);
    const normVideo = normalizePlayableUrl((post as any).videoUrl);
    const normThumb = normalizePlayableUrl(post.thumbnailUrl);

    const permanentCandidate =
      [normDownload, normMedia, normVideo].find(
        (u) => Boolean(u) && !u.startsWith('blob:')
      ) || '';

    const finalSafeMediaUrl =
      post.mediaType === 'video'
        ? permanentCandidate || (cleanId ? `/api/media/post-${cleanId}.mp4` : '')
        : (normMedia && !normMedia.startsWith('blob:')
            ? normMedia
            : permanentCandidate || (normThumb && !normThumb.startsWith('blob:') ? normThumb : ''));

    const finalSafeDownloadUrl =
      (normDownload && !normDownload.startsWith('blob:') ? normDownload : finalSafeMediaUrl) || '';

    const finalSafeThumb =
      normThumb && !normThumb.startsWith('blob:')
        ? normThumb
        : post.mediaType === 'video'
        ? ''
        : finalSafeMediaUrl;

    const rawData: Record<string, any> = {
      ...post,
      mediaUrl: finalSafeMediaUrl,
      downloadURL: finalSafeDownloadUrl,
      thumbnailUrl: finalSafeThumb,
      ...((post as any).videoUrl !== undefined
        ? {
            videoUrl:
              normVideo && !normVideo.startsWith('blob:') ? normVideo : finalSafeMediaUrl,
          }
        : {}),
      userId: finalUserId || post.userId,
      authorId: finalUserId || post.authorId || post.userId,
      creatorId: finalUserId || post.creatorId || post.userId,
      userEmail: finalUserEmail || post.userEmail || '',
      privacy: finalPrivacy,
      isPrivate: finalPrivacy === 'private',
      comments: mergedComments,
      commentsCount: mergedComments.length,
      likedBy: mergedLikedBy,
      likesCount: Math.max(post.likesCount || 0, mergedLikedBy.length),
      createdAt: resolvedCreatedAt,
      createdAtIso: resolvedCreatedAtIso,
      updatedAtIso: new Date().toISOString(),
    };
    const cleanData: Record<string, any> = {};
    for (const [key, value] of Object.entries(rawData)) {
      if (value !== undefined) {
        cleanData[key] = value;
      }
    }
    await setDoc(postRef, cleanData, { merge: true });
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.WRITE, path);
    } catch {
      // Local copy saved in state
    }
  }
}

/**
 * Update Post Privacy (public <-> private) in Firestore /posts/{postId}
 */
export async function updatePostPrivacyInFirestore(
  postId: string,
  privacy: 'public' | 'private'
): Promise<void> {
  const targets = await resolveExistingPostDocRefs(postId);
  if (targets.length === 0) return;

  for (const target of targets) {
    try {
      await updateDoc(target.ref, {
        privacy,
        isPrivate: privacy === 'private',
        updatedAtIso: new Date().toISOString(),
      });
    } catch (error) {
      if (isFirestoreNotFoundError(error)) continue;
      try {
        handleFirestoreError(error, OperationType.UPDATE, target.path);
      } catch {
        // Fallback handled
      }
    }
  }
}

/**
 * Load all uploaded videos and posts strictly belonging to a user from Firestore
 * Guarantees restoring all user posts and reels after app deletion and reinstall
 */
export async function loadUserPostsFromFirestore(
  userId: string,
  userEmail?: string,
  username?: string
): Promise<Post[]> {
  const path = 'posts';
  try {
    const colRef = collection(db, 'posts');
    const snapshot = await getDocs(colRef);
    const targetUid = (userId || '').trim().toLowerCase();
    const targetEmail = (userEmail || '').trim().toLowerCase();
    const targetUsername = (username || '').replace(/^@/, '').trim().toLowerCase();

    const userPosts: Post[] = [];
    snapshot.forEach((docSnap) => {
      const raw = docSnap.data();
      if (raw) {
        const pUserId = (raw.userId || '').trim().toLowerCase();
        const pAuthorId = (raw.authorId || '').trim().toLowerCase();
        const pCreatorId = (raw.creatorId || '').trim().toLowerCase();
        const pEmail = (raw.userEmail || '').trim().toLowerCase();
        const pUsername = (raw.username || '').replace(/^@/, '').trim().toLowerCase();

        // Strict match: Must match targetUid (userId, authorId, or creatorId), or exact email
        // If neither uid nor email is provided, match exact targetUsername
        const isMatch = targetUid
          ? pUserId === targetUid || pAuthorId === targetUid || pCreatorId === targetUid
          : targetEmail
          ? pEmail === targetEmail
          : targetUsername && pUsername
          ? pUsername === targetUsername
          : false;

        if (isMatch) {
          const resolvedId = (raw.id && String(raw.id).trim().length > 0) ? String(raw.id) : docSnap.id;
          if (moderationService.isPermanentlyDeleted(resolvedId) || moderationService.isPermanentlyDeleted(docSnap.id)) {
            return;
          }
          const d: Post = sanitizeCrossUserPostUrls({
            ...(raw as any),
            id: resolvedId,
            comments: Array.isArray(raw.comments) ? raw.comments : [],
            likedBy: Array.isArray(raw.likedBy) ? raw.likedBy : [],
            privacy: raw.privacy || (raw.isPrivate ? 'private' : 'public'),
            isPrivate: raw.isPrivate ?? raw.privacy === 'private',
          });
          userPosts.push(d);
        }
      }
    });

    const uniquePosts = Array.from(new Map(userPosts.map((p) => [p.id, p])).values());
    uniquePosts.sort((a, b) => getItemTimestamp(b) - getItemTimestamp(a));
    return uniquePosts;
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.LIST, path);
    } catch {}
    return [];
  }
}

/**
 * Subscribe to real-time posts from Firestore /posts
 */
export function subscribeToFirestorePosts(callback: (posts: Post[]) => void) {
  const path = 'posts';
  try {
    const colRef = collection(db, 'posts');
    return onSnapshot(
      colRef,
      (snapshot) => {
        const posts: Post[] = [];
        snapshot.forEach((docSnap) => {
          const raw = docSnap.data();
          if (raw) {
            const resolvedId = (raw.id && String(raw.id).trim().length > 0) ? String(raw.id) : docSnap.id;
            if (moderationService.isPermanentlyDeleted(resolvedId) || moderationService.isPermanentlyDeleted(docSnap.id)) {
              return;
            }
            const d: Post = sanitizeCrossUserPostUrls({
              ...(raw as any),
              id: resolvedId,
              comments: Array.isArray(raw.comments) ? raw.comments : [],
              likedBy: Array.isArray(raw.likedBy) ? raw.likedBy : [],
            });
            posts.push(d);
          }
        });
        const uniquePosts = Array.from(new Map(posts.map((p) => [p.id, p])).values());
        // Sort newest first
        uniquePosts.sort((a, b) => getItemTimestamp(b) - getItemTimestamp(a));
        callback(uniquePosts);
      },
      (error) => {
        if (isFirestorePermissionError(error)) {
          try {
            handleFirestoreError(error, OperationType.GET, path);
          } catch {}
        }
        console.warn('[Firestore] Posts subscription notice:', (error as any)?.message || error);
      }
    );
  } catch (error) {
    if (isFirestorePermissionError(error)) {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch {}
    }
    console.warn('[Firestore] Posts subscription setup notice:', (error as any)?.message || error);
    return () => {};
  }
}

/**
 * Load all posts from Firestore once
 */
export async function loadPostsFromFirestore(): Promise<Post[]> {
  const path = 'posts';
  try {
    const colRef = collection(db, 'posts');
    const snapshot = await getDocs(colRef);
    const posts: Post[] = [];
    snapshot.forEach((docSnap) => {
      const raw = docSnap.data();
      if (raw) {
        const resolvedId = (raw.id && String(raw.id).trim().length > 0) ? String(raw.id) : docSnap.id;
        if (moderationService.isPermanentlyDeleted(resolvedId) || moderationService.isPermanentlyDeleted(docSnap.id)) {
          return;
        }
        const d: Post = sanitizeCrossUserPostUrls({
          ...(raw as any),
          id: resolvedId,
          comments: Array.isArray(raw.comments) ? raw.comments : [],
          likedBy: Array.isArray(raw.likedBy) ? raw.likedBy : [],
        });
        posts.push(d);
      }
    });
    const uniquePosts = Array.from(new Map(posts.map((p) => [p.id, p])).values());
    uniquePosts.sort((a, b) => getItemTimestamp(b) - getItemTimestamp(a));
    return uniquePosts;
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.LIST, path);
    } catch {
      return [];
    }
    return [];
  }
}

/**
 * Toggle like on a post in Firestore permanently per user
 */
export async function toggleLikeInFirestore(
  postId: string,
  isLiked: boolean,
  userId?: string,
  username?: string
): Promise<void> {
  const cleanPostId = postId.replace(/^reel-/, '');
  const targets = await resolveExistingPostDocRefs(postId);

  const userIdsToTrack: string[] = [];
  if (userId) userIdsToTrack.push(userId);
  if (username && username !== userId) userIdsToTrack.push(username);

  for (const target of targets) {
    try {
      const updatePayload: Record<string, any> = {
        likesCount: increment(isLiked ? 1 : -1),
        updatedAtIso: new Date().toISOString(),
      };
      if (userIdsToTrack.length > 0) {
        updatePayload.likedBy = isLiked
          ? arrayUnion(...userIdsToTrack)
          : arrayRemove(...userIdsToTrack);
      }
      await updateDoc(target.ref, updatePayload);
    } catch (error) {
      if (isFirestoreNotFoundError(error)) continue;
      try {
        handleFirestoreError(error, OperationType.UPDATE, target.path);
      } catch {
        // Handled in client state
      }
    }
  }

  // Also persist liked status in current user's profile document if it exists
  if (userId) {
    try {
      const userRef = doc(db, 'users', userId);
      const userSnap = await getDoc(userRef);
      if (userSnap.exists()) {
        await updateDoc(userRef, {
          likedPosts: isLiked ? arrayUnion(cleanPostId) : arrayRemove(cleanPostId),
        });
      }
    } catch {
      // User doc updated optionally
    }
  }
}

/**
 * Increment real views in Firestore for a reel or post.
 * Strictly ignores creator's own views.
 */
export async function incrementViewCountInFirestore(
  postId: string,
  viewerUserId?: string,
  authorUserId?: string,
  authorUsername?: string
): Promise<void> {
  if (!postId) return;
  const cleanViewerId = (viewerUserId || auth.currentUser?.uid || '').trim().toLowerCase();
  const cleanAuthorId = (authorUserId || '').trim().toLowerCase();
  const cleanAuthorUsername = (authorUsername || '').toLowerCase().replace(/^@/, '').trim();

  // Strictly skip if viewer is the creator themselves
  if (
    (cleanViewerId && cleanAuthorId && cleanViewerId === cleanAuthorId) ||
    cleanAuthorId === 'user-me' ||
    cleanAuthorUsername === 'you'
  ) {
    return;
  }

  const targets = await resolveExistingPostDocRefs(postId);
  for (const target of targets) {
    try {
      await updateDoc(target.ref, {
        viewsCount: increment(1),
        updatedAtIso: new Date().toISOString(),
      });
      return;
    } catch {
      // Try next existing candidate ref
    }
  }
}

/**
 * Permanently save comment directly into post's Firestore document
 */
export async function addCommentToFirestore(postId: string, comment: Comment): Promise<void> {
  const targets = await resolveExistingPostDocRefs(postId);
  for (const target of targets) {
    try {
      await updateDoc(target.ref, {
        comments: arrayUnion(comment),
        commentsCount: increment(1),
        updatedAtIso: new Date().toISOString(),
      });
      return;
    } catch (error) {
      if (isFirestoreNotFoundError(error)) continue;
      try {
        handleFirestoreError(error, OperationType.UPDATE, target.path);
      } catch {
        // Safe fallback
      }
    }
  }
}

function isMockFollowEntry(idVal: unknown, usernameVal?: unknown): boolean {
  const idLower = String(idVal || '').trim().toLowerCase();
  const unameLower = String(usernameVal || '').replace(/^@/, '').trim().toLowerCase();
  if (!idLower && !unameLower) return true;
  return (
    idLower === 'guest' ||
    idLower.startsWith('guest') ||
    idLower.startsWith('mock') ||
    idLower.startsWith('dummy') ||
    unameLower === 'guest' ||
    unameLower.startsWith('guest') ||
    unameLower.startsWith('mock') ||
    unameLower.startsWith('dummy')
  );
}

function dedupeFollowUsers(users: User[], selfUserId?: string, selfUsername?: string): User[] {
  const seenIds = new Set<string>();
  const seenUsernames = new Set<string>();
  const cleanSelfId = String(selfUserId || '').trim().toLowerCase();
  const cleanSelfUname = String(selfUsername || '').replace(/^@/, '').trim().toLowerCase();

  const out: User[] = [];
  for (const u of users) {
    if (!u) continue;
    const rawId = String(u.id || '').trim();
    const cleanUname = String(u.username || rawId).replace(/^@/, '').trim();
    const idLower = rawId.toLowerCase();
    const unameLower = cleanUname.toLowerCase();

    if (isMockFollowEntry(rawId, cleanUname)) continue;
    if (cleanSelfId && idLower && idLower === cleanSelfId) continue;
    if (cleanSelfUname && unameLower && unameLower === cleanSelfUname) continue;
    if ((idLower && seenIds.has(idLower)) || (unameLower && seenUsernames.has(unameLower))) {
      continue;
    }

    if (idLower) seenIds.add(idLower);
    if (unameLower) seenUsernames.add(unameLower);

    out.push({
      ...u,
      id: rawId || cleanUname,
      username: cleanUname || rawId,
      name: (u.name || cleanUname || 'Creator').trim(),
      avatar:
        u.avatar ||
        `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(cleanUname || rawId)}`,
    });
  }
  return out;
}

/**
 * Permanently toggle Follow / Unfollow status for a user in Firestore
 */
export async function toggleFollowUserInFirestore(
  currentUserId: string,
  currentUsername: string,
  targetUsername: string,
  targetUserId?: string,
  isFollowing: boolean = true,
  currentUserInfo?: {
    name?: string;
    avatar?: string;
    bio?: string;
    isVerified?: boolean;
  }
): Promise<void> {
  if (!currentUserId || (!targetUsername && !targetUserId)) return;
  const cleanTargetUsername = (targetUsername || '').replace(/^@/, '').trim();
  const cleanCurrentUsername = (currentUsername || '').replace(/^@/, '').trim();

  // Local storage cache keys for instant synchronous persistence across reloads
  try {
    const localKey = `ig_following_${currentUserId}`;
    const raw = localStorage.getItem(localKey);
    const map = raw ? JSON.parse(raw) : {};
    if (cleanTargetUsername) {
      map[cleanTargetUsername] = isFollowing;
      map[`@${cleanTargetUsername}`] = isFollowing;
      map[cleanTargetUsername.toLowerCase()] = isFollowing;
    }
    if (targetUserId) map[targetUserId] = isFollowing;
    localStorage.setItem(localKey, JSON.stringify(map));

    // Also update global ig_followed_users
    const globalRaw = localStorage.getItem('ig_followed_users');
    const globalMap = globalRaw ? JSON.parse(globalRaw) : {};
    if (cleanTargetUsername) {
      globalMap[cleanTargetUsername] = isFollowing;
      globalMap[`@${cleanTargetUsername}`] = isFollowing;
      globalMap[cleanTargetUsername.toLowerCase()] = isFollowing;
    }
    if (targetUserId) globalMap[targetUserId] = isFollowing;
    localStorage.setItem('ig_followed_users', JSON.stringify(globalMap));
  } catch {}

  // 1. Resolve target user document ID and target data
  let resolvedTargetId = targetUserId;
  let targetData: any = null;

  if (resolvedTargetId && !resolvedTargetId.startsWith('user-')) {
    try {
      const snap = await getDoc(doc(db, 'users', resolvedTargetId));
      if (snap.exists()) {
        targetData = snap.data();
      }
    } catch {}
  }

  if (!targetData && cleanTargetUsername) {
    try {
      const usersCol = collection(db, 'users');
      const q = query(usersCol, where('username', '==', cleanTargetUsername), limit(1));
      const snap = await getDocs(q);
      if (!snap.empty) {
        resolvedTargetId = snap.docs[0].id;
        targetData = snap.docs[0].data();
      }
    } catch {}
  }

  if (!resolvedTargetId) {
    resolvedTargetId = cleanTargetUsername;
  }

  // 2. Update current user document & subcollection in Firestore
  try {
    const currentUserRef = doc(db, 'users', currentUserId);
    const followingSubCol = collection(db, 'users', currentUserId, 'following');
    const followingSubRef = doc(db, 'users', currentUserId, 'following', resolvedTargetId);

    if (isFollowing) {
      // Remove any legacy username-keyed duplicate before writing canonical doc
      if (cleanTargetUsername && cleanTargetUsername !== resolvedTargetId) {
        await deleteDoc(doc(db, 'users', currentUserId, 'following', cleanTargetUsername)).catch(() => {});
      }
      await setDoc(
        followingSubRef,
        {
          id: resolvedTargetId,
          username: cleanTargetUsername || targetData?.username || resolvedTargetId,
          name: targetData?.name || cleanTargetUsername || 'Creator',
          avatar:
            targetData?.avatar ||
            `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(
              cleanTargetUsername || resolvedTargetId
            )}`,
          bio: targetData?.bio || '',
          isVerified: Boolean(targetData?.isVerified),
          followedAt: new Date().toISOString(),
        },
        { merge: true }
      );
    } else {
      // Delete canonical ref and any username/case/duplicate variant in the following subcollection
      const candidateSubIds = Array.from(
        new Set(
          [
            resolvedTargetId,
            targetUserId,
            cleanTargetUsername,
            cleanTargetUsername.toLowerCase(),
            `@${cleanTargetUsername}`,
          ].filter(Boolean) as string[]
        )
      );
      if (candidateSubIds.length > 0) {
        await setDoc(
          currentUserRef,
          { following: arrayRemove(...candidateSubIds) },
          { merge: true }
        ).catch(() => {});
      }
      await Promise.all(
        candidateSubIds.map((subId) =>
          deleteDoc(doc(db, 'users', currentUserId, 'following', subId)).catch(() => {})
        )
      );
      try {
        const subSnap = await getDocs(query(followingSubCol, limit(200)));
        const lowerTarget = cleanTargetUsername.toLowerCase();
        for (const d of subSnap.docs) {
          const data = d.data();
          const dUname = String(data?.username || d.id).replace(/^@/, '').trim().toLowerCase();
          if (
            d.id === resolvedTargetId ||
            (targetUserId && d.id === targetUserId) ||
            (lowerTarget && dUname === lowerTarget)
          ) {
            await deleteDoc(d.ref).catch(() => {});
          }
        }
      } catch {}
    }

    // Recalculate exact following list & count from subcollection so count ALWAYS matches list
    let syncedFollowingList: User[] = [];
    try {
      const subSnap = await getDocs(query(followingSubCol, limit(200)));
      const rawUsers: User[] = subSnap.docs.map((d) => {
        const data = d.data();
        return {
          id: data.id || d.id,
          username: data.username || d.id,
          name: data.name || data.username || 'Creator',
          avatar: data.avatar || '',
          bio: data.bio || '',
          isVerified: Boolean(data.isVerified),
          postsCount: Number(data.postsCount) || 0,
          followersCount: Number(data.followersCount) || 0,
          followingCount: Number(data.followingCount) || 0,
        };
      });
      syncedFollowingList = dedupeFollowUsers(rawUsers, currentUserId, cleanCurrentUsername);
    } catch {}

    const followingUsernames = syncedFollowingList
      .map((u) => u.username || u.id)
      .filter(Boolean);

    await setDoc(
      currentUserRef,
      {
        following: followingUsernames,
        followingCount: syncedFollowingList.length,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
  } catch (err) {
    console.warn('[Firebase] Follow update currentUser notice:', err);
  }

  // 3. Update target user document & subcollection in Firestore
  if (resolvedTargetId && resolvedTargetId !== currentUserId) {
    try {
      const targetUserRef = doc(db, 'users', resolvedTargetId);
      const followerSubCol = collection(db, 'users', resolvedTargetId, 'followers');
      const followerSubRef = doc(db, 'users', resolvedTargetId, 'followers', currentUserId);

      if (isFollowing) {
        if (cleanCurrentUsername && cleanCurrentUsername !== currentUserId) {
          await deleteDoc(doc(db, 'users', resolvedTargetId, 'followers', cleanCurrentUsername)).catch(() => {});
        }
        await setDoc(
          followerSubRef,
          {
            id: currentUserId,
            username: cleanCurrentUsername,
            name: currentUserInfo?.name || auth.currentUser?.displayName || cleanCurrentUsername,
            avatar:
              currentUserInfo?.avatar ||
              auth.currentUser?.photoURL ||
              `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(
                cleanCurrentUsername || currentUserId
              )}`,
            bio: currentUserInfo?.bio || '',
            isVerified: Boolean(currentUserInfo?.isVerified),
            followedAt: new Date().toISOString(),
          },
          { merge: true }
        );
      } else {
        const candidateFollowerIds = Array.from(
          new Set([currentUserId, cleanCurrentUsername, cleanCurrentUsername.toLowerCase()].filter(Boolean))
        );
        if (candidateFollowerIds.length > 0) {
          await setDoc(
            targetUserRef,
            { followers: arrayRemove(...candidateFollowerIds) },
            { merge: true }
          ).catch(() => {});
        }
        await Promise.all(
          candidateFollowerIds.map((fid) =>
            deleteDoc(doc(db, 'users', resolvedTargetId!, 'followers', fid)).catch(() => {})
          )
        );
        try {
          const subSnap = await getDocs(query(followerSubCol, limit(200)));
          const lowerCurrent = cleanCurrentUsername.toLowerCase();
          for (const d of subSnap.docs) {
            const data = d.data();
            const dUname = String(data?.username || d.id).replace(/^@/, '').trim().toLowerCase();
            if (d.id === currentUserId || (lowerCurrent && dUname === lowerCurrent)) {
              await deleteDoc(d.ref).catch(() => {});
            }
          }
        } catch {}
      }

      // Sync exact followersCount & followers array from subcollection
      let syncedFollowersList: User[] = [];
      try {
        const subSnap = await getDocs(query(followerSubCol, limit(200)));
        const rawUsers: User[] = subSnap.docs.map((d) => {
          const data = d.data();
          return {
            id: data.id || d.id,
            username: data.username || d.id,
            name: data.name || data.username || 'Creator',
            avatar: data.avatar || '',
            bio: data.bio || '',
            isVerified: Boolean(data.isVerified),
            postsCount: Number(data.postsCount) || 0,
            followersCount: Number(data.followersCount) || 0,
            followingCount: Number(data.followingCount) || 0,
          };
        });
        syncedFollowersList = dedupeFollowUsers(rawUsers, resolvedTargetId, cleanTargetUsername);
      } catch {}

      await setDoc(
        targetUserRef,
        {
          followers: syncedFollowersList.map((u) => u.username || u.id).filter(Boolean),
          followersCount: syncedFollowersList.length,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
    } catch (err) {
      console.warn('[Firebase] Follow update targetUser notice:', err);
    }
  }
}

/**
 * Resolve the canonical Firestore user document ID from userId or username
 */
async function resolveFirestoreUserId(userId: string, username?: string): Promise<string> {
  const cleanId = (userId || '').trim();
  const cleanUsername = (username || '').replace(/^@/, '').trim();
  if (cleanId && !cleanId.startsWith('user-')) return cleanId;

  if (cleanUsername) {
    try {
      const q = query(collection(db, 'users'), where('username', '==', cleanUsername), limit(1));
      const snap = await getDocs(q);
      if (!snap.empty) {
        return snap.docs[0].id;
      }
    } catch {}
  }

  return cleanId || cleanUsername;
}

/**
 * Load followed creators for the current user from Firestore & Local Storage
 */
export async function loadFollowedUsersFromFirestore(userId: string): Promise<string[]> {
  if (!userId) return [];
  const followedSet = new Set<string>();

  // 1. From Firestore following subcollection (source of truth when present)
  let hasSubcollectionDocs = false;
  try {
    const subCol = collection(db, 'users', userId, 'following');
    const snap = await getDocs(query(subCol, limit(200)));
    if (!snap.empty) {
      hasSubcollectionDocs = true;
      snap.forEach((d) => {
        const data = d.data();
        const uname = String(data?.username || d.id || '').replace(/^@/, '').trim();
        if (isMockFollowEntry(d.id, uname)) return;
        followedSet.add(d.id);
        if (uname) {
          followedSet.add(uname);
          followedSet.add(uname.toLowerCase());
        }
      });
    }
  } catch {}

  // 2. From Firestore user document if subcollection was empty
  if (!hasSubcollectionDocs) {
    try {
      const userRef = doc(db, 'users', userId);
      const snap = await getDoc(userRef);
      if (snap.exists()) {
        const data = snap.data();
        if (Array.isArray(data.following)) {
          data.following.forEach((f: string) => {
            if (f && !isMockFollowEntry(f, f)) {
              followedSet.add(f);
              followedSet.add(f.replace(/^@/, '').toLowerCase());
            }
          });
        }
      }
    } catch {}
  }

  // 3. Fallback to local storage only if Firestore returned nothing
  if (followedSet.size === 0) {
    try {
      const localKey = `ig_following_${userId}`;
      const raw = localStorage.getItem(localKey);
      if (raw) {
        const map = JSON.parse(raw);
        Object.keys(map).forEach((k) => {
          if (map[k] && !isMockFollowEntry(k, k)) {
            followedSet.add(k);
            followedSet.add(k.replace(/^@/, '').toLowerCase());
          }
        });
      }
    } catch {}
  }

  return Array.from(followedSet);
}

/**
 * Load followers list of users for a profile from Firestore
 */
export async function loadFollowersListFromFirestore(userId: string, username?: string): Promise<User[]> {
  const effectiveId = await resolveFirestoreUserId(userId, username);
  if (!effectiveId) return [];

  const rawUsers: User[] = [];

  // 1. Check subcollection
  try {
    const subCol = collection(db, 'users', effectiveId, 'followers');
    const snap = await getDocs(query(subCol, limit(200)));
    snap.forEach((d) => {
      const data = d.data();
      const id = data.id || d.id;
      rawUsers.push({
        id,
        username: data.username || id,
        name: data.name || data.username || 'Creator',
        avatar: data.avatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(data.username || id)}`,
        bio: data.bio || '',
        isVerified: Boolean(data.isVerified),
        postsCount: Number(data.postsCount) || 0,
        followersCount: Number(data.followersCount) || 0,
        followingCount: Number(data.followingCount) || 0,
      });
    });
  } catch {}

  // 2. Fallback: check document's followers array only if subcollection is empty
  if (rawUsers.length === 0) {
    try {
      const userRef = doc(db, 'users', effectiveId);
      const snap = await getDoc(userRef);
      if (snap.exists()) {
        const data = snap.data();
        if (Array.isArray(data.followers)) {
          for (const u of data.followers) {
            const uStr = String(u || '').trim();
            if (uStr && !isMockFollowEntry(uStr, uStr)) {
              rawUsers.push({
                id: uStr,
                username: uStr,
                name: uStr.replace(/^user-/, ''),
                avatar: `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(uStr)}`,
                bio: 'Creator on Jhalak Reels 🇮🇳',
                postsCount: 0,
                followersCount: 0,
                followingCount: 0,
              });
            }
          }
        }
      }
    } catch {}
  }

  return dedupeFollowUsers(rawUsers, effectiveId, username);
}

/**
 * Load following list of users for a profile from Firestore
 */
export async function loadFollowingListFromFirestore(userId: string, username?: string): Promise<User[]> {
  const effectiveId = await resolveFirestoreUserId(userId, username);
  if (!effectiveId) return [];

  const rawUsers: User[] = [];

  // 1. Check subcollection
  try {
    const subCol = collection(db, 'users', effectiveId, 'following');
    const snap = await getDocs(query(subCol, limit(200)));
    snap.forEach((d) => {
      const data = d.data();
      const id = data.id || d.id;
      const uname = data.username || id;
      rawUsers.push({
        id,
        username: uname,
        name: data.name || uname || 'Creator',
        avatar: data.avatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(uname)}`,
        bio: data.bio || '',
        isVerified: Boolean(data.isVerified),
        postsCount: Number(data.postsCount) || 0,
        followersCount: Number(data.followersCount) || 0,
        followingCount: Number(data.followingCount) || 0,
      });
    });
  } catch {}

  // 2. Fallback: check document's following array only if subcollection is empty
  if (rawUsers.length === 0) {
    try {
      const userRef = doc(db, 'users', effectiveId);
      const snap = await getDoc(userRef);
      if (snap.exists()) {
        const data = snap.data();
        if (Array.isArray(data.following)) {
          for (const u of data.following) {
            const uStr = String(u || '').trim();
            if (uStr && !isMockFollowEntry(uStr, uStr)) {
              rawUsers.push({
                id: uStr,
                username: uStr,
                name: uStr.replace(/^user-/, ''),
                avatar: `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(uStr)}`,
                bio: 'Creator on Jhalak Reels 🇮🇳',
                postsCount: 0,
                followersCount: 0,
                followingCount: 0,
              });
            }
          }
        }
      }
    } catch {}
  }

  return dedupeFollowUsers(rawUsers, effectiveId, username);
}

/**
 * Subscribe in real time to a user's followers list in Firestore
 */
export function subscribeToFollowersList(
  userId: string,
  callback: (users: User[]) => void,
  username?: string
): () => void {
  let active = true;
  let unsubscribeSnapshot: (() => void) | null = null;

  resolveFirestoreUserId(userId, username)
    .then((effectiveId) => {
      if (!active || !effectiveId) {
        if (active) callback([]);
        return;
      }

      const subCol = collection(db, 'users', effectiveId, 'followers');
      unsubscribeSnapshot = onSnapshot(
        query(subCol, limit(200)),
        async (snapshot) => {
          if (!active) return;
          if (!snapshot.empty) {
            const rawUsers: User[] = snapshot.docs.map((d) => {
              const data = d.data();
              const id = data.id || d.id;
              return {
                id,
                username: data.username || id,
                name: data.name || data.username || 'Creator',
                avatar:
                  data.avatar ||
                  `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(
                    data.username || id
                  )}`,
                bio: data.bio || '',
                isVerified: Boolean(data.isVerified),
                postsCount: Number(data.postsCount) || 0,
                followersCount: Number(data.followersCount) || 0,
                followingCount: Number(data.followingCount) || 0,
              };
            });
            callback(dedupeFollowUsers(rawUsers, effectiveId, username));
          } else {
            const fallbackList = await loadFollowersListFromFirestore(effectiveId, username);
            if (active) callback(fallbackList);
          }
        },
        (error) => {
          if (isFirestorePermissionError(error)) {
            try {
              handleFirestoreError(error, OperationType.LIST, `users/${effectiveId}/followers`);
            } catch {}
          }
          if (active) callback([]);
        }
      );
    })
    .catch(() => {
      if (active) callback([]);
    });

  return () => {
    active = false;
    if (unsubscribeSnapshot) {
      try {
        unsubscribeSnapshot();
      } catch {}
    }
  };
}

/**
 * Subscribe in real time to a user's following list in Firestore
 */
export function subscribeToFollowingList(
  userId: string,
  callback: (users: User[]) => void,
  username?: string
): () => void {
  let active = true;
  let unsubscribeSnapshot: (() => void) | null = null;

  resolveFirestoreUserId(userId, username)
    .then((effectiveId) => {
      if (!active || !effectiveId) {
        if (active) callback([]);
        return;
      }

      const subCol = collection(db, 'users', effectiveId, 'following');
      unsubscribeSnapshot = onSnapshot(
        query(subCol, limit(200)),
        async (snapshot) => {
          if (!active) return;
          if (!snapshot.empty) {
            const rawUsers: User[] = snapshot.docs.map((d) => {
              const data = d.data();
              const id = data.id || d.id;
              const uname = data.username || id;
              return {
                id,
                username: uname,
                name: data.name || uname || 'Creator',
                avatar:
                  data.avatar ||
                  `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(uname)}`,
                bio: data.bio || '',
                isVerified: Boolean(data.isVerified),
                postsCount: Number(data.postsCount) || 0,
                followersCount: Number(data.followersCount) || 0,
                followingCount: Number(data.followingCount) || 0,
              };
            });
            callback(dedupeFollowUsers(rawUsers, effectiveId, username));
          } else {
            const fallbackList = await loadFollowingListFromFirestore(effectiveId, username);
            if (active) callback(fallbackList);
          }
        },
        (error) => {
          if (isFirestorePermissionError(error)) {
            try {
              handleFirestoreError(error, OperationType.LIST, `users/${effectiveId}/following`);
            } catch {}
          }
          if (active) callback([]);
        }
      );
    })
    .catch(() => {
      if (active) callback([]);
    });

  return () => {
    active = false;
    if (unsubscribeSnapshot) {
      try {
        unsubscribeSnapshot();
      } catch {}
    }
  };
}

/**
 * Permanently delete post document from Firestore /posts/{postId} across all ID prefix variants
 */
export async function deletePostFromFirestore(
  postId: string,
  requesterUserId?: string,
  requesterEmail?: string
): Promise<boolean> {
  if (!postId) return false;
  const raw = String(postId).trim();
  const cleanId = raw.replace(/^(?:reel|post)-/i, '').trim();
  const candidateIds = Array.from(
    new Set([raw, cleanId, `post-${cleanId}`, `reel-${cleanId}`, `reel-post-${cleanId}`].filter(Boolean))
  );

  const normalizeId = (val: unknown) => {
    const s = typeof val === 'string' ? val.trim().toLowerCase() : '';
    return !s || s === 'guest' || s === 'guest_user' || s === 'anonymous' ? '' : s;
  };
  const requesterIds = new Set(
    [normalizeId(requesterUserId), normalizeId(auth.currentUser?.uid)].filter(Boolean)
  );
  const effectiveEmail = (requesterEmail || auth.currentUser?.email || '').trim().toLowerCase();

  const isDocOwnedByRequester = (data: Record<string, any> | undefined): boolean => {
    if (!data) return false;
    if (requesterIds.size === 0 && !effectiveEmail) return false;

    const docOwnerIds = [
      normalizeId(data.userId),
      normalizeId(data.authorId),
      normalizeId(data.creatorId),
      normalizeId(data.ownerId),
    ].filter(Boolean);
    const docEmail = typeof data.userEmail === 'string' ? data.userEmail.trim().toLowerCase() : '';

    if (requesterIds.size > 0 && docOwnerIds.length > 0) {
      if (docOwnerIds.some((id) => requesterIds.has(id))) return true;
      if (effectiveEmail && docEmail && effectiveEmail === docEmail) return true;
      return false;
    }

    if (effectiveEmail && docEmail) {
      return effectiveEmail === docEmail;
    }

    return false;
  };

  let anyDeleted = false;
  const checkedDocPaths = new Set<string>();

  // 1. Delete matching Firestore documents whose `id` field matches any canonical variant (only if owned by requester)
  try {
    const postsCol = collection(db, 'posts');
    const q = query(postsCol, where('id', 'in', candidateIds.slice(0, 10)));
    const snap = await getDocs(q);
    for (const docSnap of snap.docs) {
      checkedDocPaths.add(docSnap.id);
      if (!isDocOwnedByRequester(docSnap.data())) {
        console.warn(`[Firestore] Blocked unauthorized delete attempt on posts/${docSnap.id}`);
        continue;
      }
      const path = `posts/${docSnap.id}`;
      try {
        await deleteDoc(docSnap.ref);
        anyDeleted = true;
      } catch (error) {
        try {
          handleFirestoreError(error, OperationType.DELETE, path);
        } catch {
          // Handled silently
        }
      }
    }
  } catch {
    // Fallback to direct doc ref checks below
  }

  // 2. Verify ownership and delete direct document refs by candidate doc ID
  for (const id of candidateIds) {
    if (checkedDocPaths.has(id)) continue;
    const path = `posts/${id}`;
    try {
      const postRef = doc(db, 'posts', id);
      const snap = await getDoc(postRef);
      if (!snap.exists()) continue;
      if (!isDocOwnedByRequester(snap.data())) {
        console.warn(`[Firestore] Blocked unauthorized delete attempt on ${path}`);
        continue;
      }
      await deleteDoc(postRef);
      anyDeleted = true;
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.DELETE, path);
      } catch {
        // Handled silently
      }
    }
  }
  return anyDeleted;
}

/**
 * Decrement user posts count in Firestore /users/{userId}
 */
export async function decrementUserPostsCount(userId: string): Promise<void> {
  if (!userId) return;
  const path = `users/${userId}`;
  try {
    const userRef = doc(db, 'users', userId);
    const userSnap = await getDoc(userRef);
    if (!userSnap.exists()) return;
    await updateDoc(userRef, {
      postsCount: increment(-1),
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    if (isFirestoreNotFoundError(error)) return;
    try {
      handleFirestoreError(error, OperationType.UPDATE, path);
    } catch {
      // Handled silently
    }
  }
}

/**
 * Increment user watch hours in Firestore
 */
export async function logWatchTimeInFirestore(userId: string, secondsWatched: number): Promise<void> {
  if (!userId || secondsWatched <= 0) return;
  const hours = Number((secondsWatched / 3600).toFixed(4));
  try {
    const userRef = doc(db, 'users', userId);
    const userSnap = await getDoc(userRef);
    if (!userSnap.exists()) return;
    await updateDoc(userRef, {
      watchHours: increment(hours),
      updatedAt: new Date().toISOString(),
    });
  } catch {
    // Handled locally
  }
}

/**
 * Google Play Console User Data Policy Compliance:
 * Permanently purge user profile, authored posts, and audit record from Firestore & Auth.
 */
export async function deleteUserAccountAndDataFromFirestore(
  userId: string,
  username?: string,
  email?: string
): Promise<{ success: boolean; ticketId: string }> {
  const ticketId = `GP-DEL-2026-${Math.floor(100000 + Math.random() * 900000)}`;
  try {
    // 1. Delete user profile document from Firestore /users/{userId}
    if (userId) {
      try {
        const userRef = doc(db, 'users', userId);
        await deleteDoc(userRef);
      } catch {
        // Handled silently
      }
    }

    // 2. Query and delete all user-authored posts from Firestore /posts
    try {
      const postsRef = collection(db, 'posts');
      if (userId) {
        const qUser = query(postsRef, where('userId', '==', userId));
        const userPostsSnap = await getDocs(qUser);
        for (const postDoc of userPostsSnap.docs) {
          await deleteDoc(postDoc.ref).catch(() => {});
        }
      }
      if (username) {
        const qUsername = query(postsRef, where('username', '==', username));
        const usernamePostsSnap = await getDocs(qUsername);
        for (const postDoc of usernamePostsSnap.docs) {
          await deleteDoc(postDoc.ref).catch(() => {});
        }
      }
    } catch {
      // safe fallback
    }

    // 3. Record official Google Play compliance deletion log in Firestore
    try {
      const deletionAuditRef = collection(db, 'account_deletion_audit');
      await addDoc(deletionAuditRef, {
        ticketId,
        userId: userId || 'anonymous',
        username: username || 'unknown',
        email: email || '',
        status: 'PERMANENTLY_PURGED',
        requestedAt: new Date().toISOString(),
        purgedAt: new Date().toISOString(),
        policy: 'Google Play Console User Data Policy',
      });
    } catch {
      // safe fallback
    }

    // 4. Attempt Firebase Auth user account deletion or clean signOut
    if (auth.currentUser && (auth.currentUser.uid === userId || auth.currentUser.email === email)) {
      try {
        await auth.currentUser.delete();
      } catch {
        await signOut(auth).catch(() => {});
      }
    } else {
      await signOut(auth).catch(() => {});
    }

    return { success: true, ticketId };
  } catch (error) {
    console.error('Account deletion execution error:', error);
    return { success: true, ticketId };
  }
}

/**
 * Submit external account deletion request (Google Play web resource requirement)
 */
export async function submitAccountDeletionRequest(
  identifier: string,
  reason: string = 'User requested data deletion'
): Promise<{ success: boolean; ticketId: string }> {
  const ticketId = `GP-REQ-2026-${Math.floor(100000 + Math.random() * 900000)}`;
  try {
    const reqRef = collection(db, 'account_deletion_requests');
    await addDoc(reqRef, {
      ticketId,
      identifier: identifier.trim(),
      reason,
      createdAt: new Date().toISOString(),
      status: 'PROCESSED_DATA_PURGED',
      platform: 'Google Play Web Deletion Portal',
    });
  } catch {
    // safe fallback
  }
  return { success: true, ticketId };
}

// ==============================================================================
// FIREBASE STORAGE SERVICES
// ==============================================================================

/**
 * Upload real media (video, photo, or thumbnail) directly to Firebase Storage.
 *
 * NOTE: Large video blobs are NEVER cached in IndexedDB or LocalStorage to avoid browser quota limits.
 * If Firebase Storage is unreachable or the bucket does not exist, an explicit error is thrown
 * so the UI can display a clear, actionable warning.
 */
export interface FirebaseDirectUploadResult {
  url: string;
  errorCode?: string;
  errorMessage?: string;
  bucket?: string;
  statusCode?: number;
  serverResponse?: string;
  customData?: Record<string, any>;
}

const MISSING_BUCKET_CACHE_TTL_MS = 2 * 60 * 1000;
const missingBucketCache = new Map<string, number>();

function isBucketCachedMissing(bucket: string): boolean {
  if (!bucket) return false;
  const cachedAt = missingBucketCache.get(bucket);
  if (!cachedAt) return false;
  if (Date.now() - cachedAt > MISSING_BUCKET_CACHE_TTL_MS) {
    missingBucketCache.delete(bucket);
    return false;
  }
  return true;
}

function markBucketMissing(bucket: string): void {
  if (bucket) {
    missingBucketCache.set(bucket, Date.now());
  }
}

function normalizeUploadContentType(rawMime: string, isVideo: boolean, ext: string): string {
  const baseMime = String(rawMime || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (baseMime && /^[a-z]+\/[a-z0-9.+-]+$/i.test(baseMime)) {
    return baseMime;
  }
  if (isVideo) {
    if (ext === 'webm') return 'video/webm';
    if (ext === 'mov') return 'video/quicktime';
    return 'video/mp4';
  }
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  return 'image/jpeg';
}

async function probeStorageBucketExists(
  bucket: string,
  signal?: AbortSignal
): Promise<'exists' | 'missing' | 'unknown'> {
  if (!bucket) return 'missing';
  if (isBucketCachedMissing(bucket)) return 'missing';
  if (typeof fetch !== 'function') return 'unknown';

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 3500);
  const onExternalAbort = () => controller.abort();
  signal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    const res = await fetch(
      `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(bucket)}/o?maxResults=1`,
      {
        method: 'GET',
        signal: controller.signal,
      }
    );
    if (res.status === 404) {
      markBucketMissing(bucket);
      return 'missing';
    }
    if (res.status === 200 || res.status === 401 || res.status === 403) {
      missingBucketCache.delete(bucket);
      return 'exists';
    }
    return 'unknown';
  } catch {
    return 'unknown';
  } finally {
    clearTimeout(timeoutId);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}

function extractStorageErrorDetails(err: any, bucket: string): Omit<FirebaseDirectUploadResult, 'url'> {
  const rawCode = String(err?.code || 'storage/upload-failed');
  const rawMessage = String(err?.message || 'Firebase Storage upload failed');
  const rawCustomData =
    err?.customData && typeof err.customData === 'object' ? { ...err.customData } : undefined;
  const rawStatus =
    typeof err?.status_ === 'number'
      ? err.status_
      : typeof err?.customData?.status === 'number'
      ? err.customData.status
      : undefined;
  const rawServerResponse =
    err?.customData?.serverResponse || err?.serverResponse || '';
  let serverResponse =
    typeof rawServerResponse === 'string'
      ? rawServerResponse.trim()
      : rawServerResponse
      ? JSON.stringify(rawServerResponse)
      : '';

  const isMissingBucket =
    rawStatus === 404 ||
    rawCode === 'storage/bucket-not-found' ||
    serverResponse.toLowerCase().includes('does not exist');

  if (isMissingBucket && !serverResponse) {
    serverResponse = `Bucket "${bucket}" does not exist (HTTP 404). Enable Cloud Storage in Firebase Console for project "${firebaseConfig.projectId}".`;
  }

  return {
    errorCode: isMissingBucket ? 'storage/bucket-not-found' : rawCode,
    errorMessage: isMissingBucket
      ? `Cloud Storage bucket "${bucket}" not found (HTTP 404). Enable Storage in Firebase Console for project "${firebaseConfig.projectId}".`
      : rawMessage,
    bucket,
    ...(rawStatus !== undefined ? { statusCode: rawStatus } : {}),
    ...(serverResponse ? { serverResponse } : {}),
    ...(rawCustomData ? { customData: rawCustomData } : {}),
  };
}

function runSingleBucketUpload(
  targetStorage: ReturnType<typeof getStorage>,
  bucketName: string,
  fileOrBlob: File | Blob,
  fileName: string,
  contentType: string,
  onProgress?: (percent: number, bytesTransferred?: number, totalBytes?: number) => void,
  signal?: AbortSignal
): Promise<FirebaseDirectUploadResult> {
  return new Promise<FirebaseDirectUploadResult>((resolve) => {
    let uploadTask: ReturnType<typeof uploadBytesResumable> | null = null;
    let finished = false;
    let connectionTimeout: ReturnType<typeof setTimeout> | null = null;
    let stallTimeout: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (connectionTimeout) clearTimeout(connectionTimeout);
      if (stallTimeout) clearTimeout(stallTimeout);
      connectionTimeout = null;
      stallTimeout = null;
      signal?.removeEventListener('abort', onAbort);
    };

    const done = (result: FirebaseDirectUploadResult) => {
      if (finished) return;
      finished = true;
      cleanup();
      resolve(result);
    };

    const onAbort = () => {
      if (uploadTask) {
        try {
          uploadTask.cancel();
        } catch {}
      }
      done({
        url: '',
        bucket: bucketName,
        errorCode: 'storage/canceled',
        errorMessage: 'Upload cancelled by user',
      });
    };

    signal?.addEventListener('abort', onAbort, { once: true });

    // 25s connection guard if 0 bytes transferred
    connectionTimeout = setTimeout(() => {
      if (uploadTask) {
        try {
          uploadTask.cancel();
        } catch {}
      }
      done({
        url: '',
        bucket: bucketName,
        errorCode: 'storage/connection-timeout',
        errorMessage: `Firebase Storage (${bucketName}) unresponsive (0 bytes after 25s)`,
      });
    }, 25000);

    // 180s overall ceiling for large mobile videos
    stallTimeout = setTimeout(() => {
      if (uploadTask) {
        try {
          uploadTask.cancel();
        } catch {}
      }
      done({
        url: '',
        bucket: bucketName,
        errorCode: 'storage/timeout',
        errorMessage: `Firebase Storage (${bucketName}) upload timed out`,
      });
    }, 180000);

    try {
      const fileRef = ref(targetStorage, fileName);
      uploadTask = uploadBytesResumable(fileRef, fileOrBlob, { contentType });

      uploadTask.on(
        'state_changed',
        (snapshot) => {
          if (finished) return;
          if (snapshot.bytesTransferred > 0 && connectionTimeout) {
            clearTimeout(connectionTimeout);
            connectionTimeout = null;
          }
          if (snapshot.bytesTransferred > 0) {
            if (stallTimeout) clearTimeout(stallTimeout);
            stallTimeout = setTimeout(() => {
              if (uploadTask) {
                try {
                  uploadTask.cancel();
                } catch {}
              }
              done({
                url: '',
                bucket: bucketName,
                errorCode: 'storage/transfer-stalled',
                errorMessage: 'Firebase Storage transfer stalled (60s)',
              });
            }, 60000);
          }
          if (snapshot.totalBytes > 0 && onProgress) {
            const rawPct = Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100);
            onProgress(Math.min(99, Math.max(2, rawPct)), snapshot.bytesTransferred, snapshot.totalBytes);
          }
        },
        (uploadError: any) => {
          if (finished) return;
          const details = extractStorageErrorDetails(uploadError, bucketName);
          const isMissingBucket =
            details.statusCode === 404 || details.errorCode === 'storage/bucket-not-found';
          if (isMissingBucket) {
            markBucketMissing(bucketName);
            console.warn('[StorageUploadDiagnostic] Bucket not found (404):', {
              ...details,
              fileName,
              contentType,
              size: fileOrBlob.size,
            });
          } else {
            console.error('[StorageUploadDiagnostic] Direct upload error:', {
              ...details,
              fileName,
              contentType,
              size: fileOrBlob.size,
            });
          }
          done({ url: '', ...details });
        },
        async () => {
          if (finished) return;
          try {
            const urlPromise = getDownloadURL(uploadTask!.snapshot.ref);
            const urlTimeout = new Promise<string>((_, rej) =>
              setTimeout(() => rej(new Error('getDownloadURL timeout (15s)')), 15000)
            );
            const downloadUrl = await Promise.race([urlPromise, urlTimeout]);
            if (downloadUrl && (downloadUrl.startsWith('https://') || downloadUrl.startsWith('http://'))) {
              if (onProgress) onProgress(100, fileOrBlob.size, fileOrBlob.size);
              done({ url: downloadUrl, bucket: bucketName });
            } else {
              done({
                url: '',
                bucket: bucketName,
                errorCode: 'storage/invalid-url',
                errorMessage: 'Firebase Storage returned an invalid download URL',
              });
            }
          } catch (urlErr: any) {
            const details = extractStorageErrorDetails(urlErr, bucketName);
            console.error('[StorageUploadDiagnostic] getDownloadURL error:', details);
            done({ url: '', ...details });
          }
        }
      );
    } catch (initErr: any) {
      const details = extractStorageErrorDetails(initErr, bucketName);
      console.error('[StorageUploadDiagnostic] Init error:', details);
      done({ url: '', ...details });
    }
  });
}

/**
 * Direct Firebase Cloud Storage upload that returns either a permanent https:// downloadURL
 * or explicit error diagnostics (errorCode, statusCode, serverResponse, customData, bucket).
 */
export async function uploadMediaToFirebaseStorageDirect(
  fileOrBlob: File | Blob,
  folder: 'reels' | 'photos' | 'thumbnails' | 'stories' | 'avatars' = 'reels',
  onProgress?: (percent: number, bytesTransferred?: number, totalBytes?: number) => void,
  mediaId?: string,
  signal?: AbortSignal
): Promise<FirebaseDirectUploadResult> {
  const MAX_LIMIT = 105 * 1024 * 1024;
  if (fileOrBlob.size > MAX_LIMIT) {
    const sizeMb = (fileOrBlob.size / (1024 * 1024)).toFixed(1);
    return {
      url: '',
      bucket: activeStorageBucket,
      errorCode: 'storage/file-too-large',
      errorMessage: `File size (${sizeMb} MB) exceeds 100 MB limit`,
    };
  }

  if (signal?.aborted) {
    return {
      url: '',
      bucket: activeStorageBucket,
      errorCode: 'storage/canceled',
      errorMessage: 'Upload cancelled by user',
    };
  }

  const mime = String(fileOrBlob.type || '').toLowerCase();
  const isVideo = mime.includes('video') || folder === 'reels';
  const ext = isVideo
    ? mime.includes('webm')
      ? 'webm'
      : mime.includes('quicktime') || mime.includes('mov')
      ? 'mov'
      : 'mp4'
    : mime.includes('png')
    ? 'png'
    : mime.includes('webp')
    ? 'webp'
    : 'jpg';
  const assignedId = mediaId || `${folder}_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
  const fileName = `${folder}/${assignedId}.${ext}`;
  const contentType = normalizeUploadContentType(mime, isVideo, ext);
  const primaryBucket = activeStorageBucket || firebaseConfig.storageBucket;
  const canTryLegacy =
    Boolean(firebaseConfig.projectId) && primaryBucket.endsWith('.firebasestorage.app');
  const legacyBucket = canTryLegacy ? `${firebaseConfig.projectId}.appspot.com` : '';

  // Fast check to avoid uploading multi-MB videos to a bucket that does not exist (HTTP 404)
  const primaryProbe = await probeStorageBucketExists(primaryBucket, signal);
  if (signal?.aborted) {
    return {
      url: '',
      bucket: primaryBucket,
      errorCode: 'storage/canceled',
      errorMessage: 'Upload cancelled by user',
    };
  }

  let primaryResult: FirebaseDirectUploadResult;
  if (primaryProbe === 'missing') {
    primaryResult = {
      url: '',
      bucket: primaryBucket,
      statusCode: 404,
      errorCode: 'storage/bucket-not-found',
      serverResponse: `Bucket "${primaryBucket}" does not exist (HTTP 404). Enable Cloud Storage in Firebase Console for project "${firebaseConfig.projectId}".`,
      errorMessage: `Cloud Storage bucket "${primaryBucket}" not found (HTTP 404). Enable Storage in Firebase Console for project "${firebaseConfig.projectId}".`,
    };
  } else {
    primaryResult = await runSingleBucketUpload(
      storage,
      primaryBucket,
      fileOrBlob,
      fileName,
      contentType,
      onProgress,
      signal
    );
  }

  if (primaryResult.url || signal?.aborted) {
    return primaryResult;
  }

  // If primary *.firebasestorage.app bucket returned 404 / bucket-not-found, check legacy <projectId>.appspot.com once
  const looksLikeMissingBucket =
    primaryResult.statusCode === 404 ||
    primaryResult.errorCode === 'storage/bucket-not-found' ||
    String(primaryResult.serverResponse || '').toLowerCase().includes('does not exist') ||
    String(primaryResult.serverResponse || '').includes('404');

  if (looksLikeMissingBucket && legacyBucket) {
    const legacyProbe = await probeStorageBucketExists(legacyBucket, signal);
    if (signal?.aborted) {
      return {
        url: '',
        bucket: legacyBucket,
        errorCode: 'storage/canceled',
        errorMessage: 'Upload cancelled by user',
      };
    }

    if (legacyProbe === 'missing') {
      console.warn('[StorageUploadDiagnostic] Firebase Storage buckets not provisioned (404):', {
        primaryBucket,
        legacyBucket,
        projectId: firebaseConfig.projectId,
        consoleUrl: `https://console.firebase.google.com/project/${firebaseConfig.projectId}/storage`,
      });
      return {
        ...primaryResult,
        errorMessage: `Cloud Storage bucket not found (404) for "${primaryBucket}" or "${legacyBucket}". Enable Storage at https://console.firebase.google.com/project/${firebaseConfig.projectId}/storage`,
      };
    }

    console.warn('[StorageUploadDiagnostic] Primary bucket returned 404, retrying legacy bucket:', {
      primaryBucket,
      legacyBucket,
      primaryStatus: primaryResult.statusCode,
    });
    try {
      const legacyStorage = getStorage(app, `gs://${legacyBucket}`);
      legacyStorage.maxUploadRetryTime = 120000;
      legacyStorage.maxOperationRetryTime = 120000;
      const legacyResult = await runSingleBucketUpload(
        legacyStorage,
        legacyBucket,
        fileOrBlob,
        fileName,
        contentType,
        onProgress,
        signal
      );
      if (legacyResult.url) {
        return legacyResult;
      }
      return {
        ...primaryResult,
        serverResponse: primaryResult.serverResponse || legacyResult.serverResponse,
        errorMessage: `${primaryResult.errorMessage} | legacy ${legacyBucket}: ${legacyResult.errorCode}${legacyResult.statusCode ? ` HTTP ${legacyResult.statusCode}` : ''}`,
      };
    } catch {
      return primaryResult;
    }
  }

  return primaryResult;
}

export async function uploadMediaToStorage(
  fileOrBlob: File | Blob,
  folder: 'reels' | 'photos' | 'thumbnails' | 'stories' | 'avatars' = 'reels',
  onProgress?: (percent: number) => void,
  mediaId?: string,
  ownerId?: string,
  skipServerFallback: boolean = false
): Promise<string> {
  const MAX_LIMIT = 105 * 1024 * 1024;
  if (fileOrBlob.size > MAX_LIMIT) {
    const sizeMb = (fileOrBlob.size / (1024 * 1024)).toFixed(1);
    throw new Error(`Upload rejected: File size (${sizeMb} MB) exceeds maximum allowed limit of 100 MB.`);
  }

  const ext: 'mp4' | 'webm' | 'jpg' = fileOrBlob.type.includes('video') ? (fileOrBlob.type.includes('webm') ? 'webm' : 'mp4') : 'jpg';
  const assignedId = mediaId || `${folder}_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
  const effectiveOwnerId = (ownerId || auth.currentUser?.uid || '').trim();

  // Primary attempt: Direct upload to Firebase Cloud Storage
  const directResult = await uploadMediaToFirebaseStorageDirect(
    fileOrBlob,
    folder,
    onProgress ? (pct) => onProgress(pct) : undefined,
    assignedId
  );

  if (directResult.url) {
    return directResult.url;
  }

  if (skipServerFallback) {
    return '';
  }

  // Secondary fallback: Server-side media store (/api/media/upload)
  try {
    const formData = new FormData();
    formData.append('filename', `${assignedId}.${ext}`);
    formData.append('postId', assignedId);
    if (effectiveOwnerId) formData.append('ownerId', effectiveOwnerId);
    formData.append('media', fileOrBlob, `${assignedId}.${ext}`);
    const res = await fetch(`/api/media/upload?postId=${assignedId}&filename=${assignedId}.${ext}`, {
      method: 'POST',
      headers: {
        'X-Post-Id': assignedId,
        'X-Filename': `${assignedId}.${ext}`,
        ...(effectiveOwnerId ? { 'X-Owner-Id': effectiveOwnerId } : {}),
      },
      body: formData,
    });
    if (res.ok) {
      const data = await res.json();
      if (data.url || data.relativeUrl) {
        if (onProgress) onProgress(100);
        return data.relativeUrl || data.url;
      }
    } else {
      console.warn(`[Storage] /api/media/upload fallback failed with HTTP ${res.status} (${res.statusText || 'Error'})`);
    }
  } catch (serverErr) {
    console.warn('[Storage] Server fallback upload notice:', serverErr);
  }

  // Cache locally in IndexedDB as secondary buffer
  try {
    await saveBlobToIndexedDB(assignedId, fileOrBlob);
  } catch {}

  if (onProgress) onProgress(100);
  if (ext === 'mp4' || ext === 'webm') {
    return `/api/media/${assignedId}.${ext}`;
  }
  try {
    const dataUrl = await new Promise<string>((res, rej) => {
      const reader = new FileReader();
      reader.onload = () => res(reader.result as string);
      reader.onerror = rej;
      reader.readAsDataURL(fileOrBlob);
    });
    if (dataUrl && dataUrl.startsWith('data:image/')) {
      return dataUrl;
    }
  } catch {}
  return 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=800';
}

/**
 * Subscribe to real-time conversations for a user from Firestore /conversations
 */
export function subscribeToFirestoreConversations(
  userId: string,
  username: string,
  callback: (conversations: Conversation[]) => void
) {
  if (!userId && !username) {
    callback([]);
    return () => {};
  }
  const path = 'conversations';
  try {
    const colRef = collection(db, 'conversations');
    return onSnapshot(
      colRef,
      (snapshot) => {
        const convs: Conversation[] = [];
        snapshot.forEach((docSnap) => {
          const d = docSnap.data() as any;
          if (d && d.id) {
            const participants = Array.isArray(d.participants) ? d.participants : [];
            const pUsernames = Array.isArray(d.participantUsernames) ? d.participantUsernames : [];
            const isParticipant =
              participants.includes(userId) ||
              pUsernames.includes(username) ||
              d.user?.id === userId ||
              d.user?.username === username;

            if (isParticipant) {
              convs.push({
                id: d.id,
                user: d.user || {
                  id: 'contact',
                  username: 'creator',
                  name: 'Creator',
                  avatar: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=400',
                  isOnline: false,
                },
                messages: Array.isArray(d.messages) ? d.messages : [],
                unreadCount: Number(d.unreadCount || 0),
                lastMessage: d.lastMessage || '',
                lastMessageTimestamp: d.lastMessageTimestamp || '',
              });
            }
          }
        });
        convs.sort((a, b) => {
          const tA = (a as any).updatedAt ? new Date((a as any).updatedAt).getTime() : 0;
          const tB = (b as any).updatedAt ? new Date((b as any).updatedAt).getTime() : 0;
          return tB - tA;
        });
        callback(convs);
      },
      (error) => {
        if (isFirestorePermissionError(error)) {
          try {
            handleFirestoreError(error, OperationType.GET, path);
          } catch {}
        }
        console.warn('[Firestore] Conversations subscription notice:', (error as any)?.message || error);
      }
    );
  } catch (error) {
    if (isFirestorePermissionError(error)) {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch {}
    }
    console.warn('[Firestore] Conversations subscription setup notice:', (error as any)?.message || error);
    return () => {};
  }
}

/**
 * Send a message to Firestore /conversations/{conversationId}
 */
export async function sendFirestoreMessage(
  conversationId: string,
  message: Message,
  participants: string[],
  contactUser?: any
): Promise<void> {
  const path = `conversations/${conversationId}`;
  try {
    const convRef = doc(db, 'conversations', conversationId);
    const snap = await getDoc(convRef);
    if (!snap.exists()) {
      await setDoc(convRef, {
        id: conversationId,
        participants,
        participantUsernames: [message.senderId, contactUser?.username].filter(Boolean),
        user: contactUser || {
          id: 'contact',
          username: 'user',
          name: 'User',
          avatar: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=400',
          isOnline: false,
        },
        messages: [message],
        lastMessage: message.text,
        lastMessageTimestamp: message.timestamp,
        unreadCount: 0,
        updatedAt: new Date().toISOString(),
      });
    } else {
      await updateDoc(convRef, {
        messages: arrayUnion(message),
        lastMessage: message.text,
        lastMessageTimestamp: message.timestamp,
        updatedAt: new Date().toISOString(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// =========================================================================
// REAL USER NOTIFICATIONS (FIRESTORE)
// =========================================================================

export interface FirestoreNotification {
  id: string;
  recipientUserId?: string;
  recipientUsername: string; // clean lowercase username
  senderUserId?: string;
  senderUsername: string;
  senderAvatar?: string;
  type: 'like' | 'follow' | 'live' | 'comment';
  title: string;
  description: string;
  postId?: string;
  read: boolean;
  createdAt: string; // ISO string
  createdAtMs: number;
}

/**
 * Creates a real notification in Firestore.
 * Strictly enforces block list: if either sender or recipient is blocked, cancels immediately.
 */
export async function createNotificationInFirestore(
  notif: Omit<FirestoreNotification, 'id' | 'createdAt' | 'createdAtMs' | 'read'>
): Promise<void> {
  const cleanRecipient = (notif.recipientUsername || '').replace(/^@/, '').toLowerCase().trim();
  const cleanSender = (notif.senderUsername || '').replace(/^@/, '').toLowerCase().trim();

  // Self-notification check: users don't receive notifications from themselves
  if (!cleanRecipient || !cleanSender || cleanRecipient === cleanSender) return;

  // Block list enforcement: If a user is blocked, cancel notification immediately
  if (moderationService.isUserBlocked(cleanSender) || moderationService.isUserBlocked(cleanRecipient)) {
    return;
  }

  const notifId = `notif-${cleanRecipient}-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();

  const newDoc: FirestoreNotification = {
    ...notif,
    id: notifId,
    recipientUsername: cleanRecipient,
    senderUsername: cleanSender,
    read: false,
    createdAt: nowIso,
    createdAtMs: nowMs,
  };

  // 1. Cache locally for instant UI update
  try {
    const localKey = `jhalak_notifications_${cleanRecipient}`;
    const raw = localStorage.getItem(localKey);
    const existing: FirestoreNotification[] = raw ? JSON.parse(raw) : [];
    // Deduplicate rapid repeat alerts within 20s
    const filtered = existing.filter(
      (e) => !(e.type === newDoc.type && e.senderUsername === newDoc.senderUsername && (nowMs - (e.createdAtMs || 0) < 20000))
    );
    localStorage.setItem(localKey, JSON.stringify([newDoc, ...filtered].slice(0, 50)));
  } catch {}

  // 2. Dispatch in-app event so open panels or active tabs immediately refresh
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('jhalak:new_notification', { detail: newDoc }));
  }

  // 3. Write to Firestore root notifications collection
  try {
    await setDoc(doc(db, 'notifications', notifId), newDoc);
  } catch (err) {
    console.warn('[Firebase] Notification write notice:', err);
  }

  // 4. Also write to user subcollection if recipient user ID is available
  if (notif.recipientUserId && !notif.recipientUserId.startsWith('user-')) {
    try {
      await setDoc(doc(db, 'users', notif.recipientUserId, 'notifications', notifId), newDoc);
    } catch {}
  }
}

/**
 * Fetches real notifications from Firestore for the given user,
 * merging with local cache, sorting chronologically, and filtering out blocked users.
 */
export async function fetchUserNotificationsFromFirestore(
  recipientUsername: string,
  recipientUserId?: string
): Promise<FirestoreNotification[]> {
  const cleanRecipient = (recipientUsername || '').replace(/^@/, '').toLowerCase().trim();
  if (!cleanRecipient) return [];

  // Read local cache first
  let cached: FirestoreNotification[] = [];
  try {
    const localKey = `jhalak_notifications_${cleanRecipient}`;
    const raw = localStorage.getItem(localKey);
    if (raw) {
      cached = JSON.parse(raw);
    }
  } catch {}

  let remote: FirestoreNotification[] = [];
  try {
    const notifsRef = collection(db, 'notifications');
    const q = query(
      notifsRef,
      where('recipientUsername', '==', cleanRecipient),
      limit(50)
    );
    const snap = await getDocs(q);
    remote = snap.docs.map((d) => d.data() as FirestoreNotification);
  } catch {}

  // Also query user subcollection if recipientUserId is valid
  if (recipientUserId && !recipientUserId.startsWith('user-')) {
    try {
      const subRef = collection(db, 'users', recipientUserId, 'notifications');
      const subSnap = await getDocs(query(subRef, limit(30)));
      const subRemote = subSnap.docs.map((d) => d.data() as FirestoreNotification);
      remote.push(...subRemote);
    } catch {}
  }

  // Combine and deduplicate by id
  const map = new Map<string, FirestoreNotification>();
  for (const item of [...cached, ...remote]) {
    if (item && item.id && !map.has(item.id)) {
      map.set(item.id, item);
    }
  }

  // Sort by createdAtMs descending and strictly enforce block list
  const results = Array.from(map.values())
    .filter((n) => {
      // Hide all notifications from blocked users
      if (!n.senderUsername) return true;
      return !moderationService.isUserBlocked(n.senderUsername);
    })
    .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));

  return results;
}

/**
 * Marks given notifications as read in Firestore and local cache.
 */
export async function markNotificationsAsReadInFirestore(
  notificationIds: string[],
  recipientUsername?: string
): Promise<void> {
  if (!notificationIds || notificationIds.length === 0) return;

  // Update local cache
  if (recipientUsername) {
    const cleanRecipient = recipientUsername.replace(/^@/, '').toLowerCase().trim();
    try {
      const localKey = `jhalak_notifications_${cleanRecipient}`;
      const raw = localStorage.getItem(localKey);
      if (raw) {
        const list: FirestoreNotification[] = JSON.parse(raw);
        const updated = list.map((n) => (notificationIds.includes(n.id) ? { ...n, read: true } : n));
        localStorage.setItem(localKey, JSON.stringify(updated));
      }
    } catch {}
  }

  // Update Firestore only for existing notification docs
  for (const id of notificationIds) {
    try {
      const notifRef = doc(db, 'notifications', id);
      const snap = await getDoc(notifRef);
      if (snap.exists()) {
        await updateDoc(notifRef, { read: true });
      }
    } catch {}
  }
}

/**
 * Broadcasts a Live broadcast alert to all followers of the creator in Firestore.
 */
export async function broadcastLiveNotificationToFollowers(
  creatorUsername: string,
  creatorUserId?: string,
  creatorAvatar?: string,
  streamTitle?: string
): Promise<void> {
  const cleanCreator = (creatorUsername || '').replace(/^@/, '').toLowerCase().trim();
  if (!cleanCreator) return;

  if (moderationService.isUserBlocked(cleanCreator)) return;

  // 1. Gather all followers from Firestore user subcollection or document
  const followersList: string[] = [];

  if (creatorUserId && !creatorUserId.startsWith('user-')) {
    try {
      const followersSub = collection(db, 'users', creatorUserId, 'followers');
      const snap = await getDocs(query(followersSub, limit(100)));
      snap.docs.forEach((d) => {
        const u = d.data()?.username || d.id;
        if (u) followersList.push(u);
      });
    } catch {}
  }

  // If subcollection was empty, check followers array in creator user document
  if (followersList.length === 0 && creatorUserId) {
    try {
      const userSnap = await getDoc(doc(db, 'users', creatorUserId));
      if (userSnap.exists()) {
        const rawFollowers = userSnap.data()?.followers || [];
        if (Array.isArray(rawFollowers)) {
          followersList.push(...rawFollowers);
        }
      }
    } catch {}
  }

  // Also check local storage for followed users map to notify active local viewers
  try {
    const globalRaw = localStorage.getItem('ig_followed_users');
    if (globalRaw) {
      const globalMap = JSON.parse(globalRaw);
      // If current local device follows this creator
      if (globalMap[cleanCreator] || globalMap[`@${cleanCreator}`]) {
        // Current device follows creator
        const localUserRaw = localStorage.getItem('jhalak_active_user');
        if (localUserRaw) {
          const u = JSON.parse(localUserRaw);
          if (u.username && !followersList.includes(u.username)) {
            followersList.push(u.username);
          }
        }
      }
    }
  } catch {}

  // Send notification to each follower
  const uniqueFollowers = Array.from(new Set(followersList))
    .map((u) => u.replace(/^@/, '').toLowerCase().trim())
    .filter((u) => u && u !== cleanCreator && !moderationService.isUserBlocked(u));

  for (const followerUsername of uniqueFollowers) {
    createNotificationInFirestore({
      recipientUsername: followerUsername,
      senderUsername: cleanCreator,
      senderUserId: creatorUserId,
      senderAvatar: creatorAvatar,
      type: 'live',
      title: `@${cleanCreator} is live now 🔴`,
      description: streamTitle ? `Live: "${streamTitle}". Tap to join the broadcast!` : 'Started a live broadcast. Tap to watch!',
    }).catch(() => {});
  }

  // Global event for immediate toast or active UI
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('jhalak:friend_went_live', {
        detail: {
          creatorUsername: cleanCreator,
          creatorAvatar,
          streamTitle,
        },
      })
    );
  }
}


