import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  updateProfile,
  deleteUser,
  signOut,
} from 'firebase/auth';
import { getFirestore, doc, getDoc, getDocFromServer, setDoc } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  isValidUserId,
  normalizeUserId,
  USER_ID_AUTH_DOMAIN,
  userIdToAuthEmail,
} from '../utils/format';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

// Explicit firestoreDatabaseId is mandatory for Enterprise Firestore provisioning
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

let pendingRegistration: { displayName: string; userId: string } | null = null;
export const consumePendingRegistration = () => {
  const val = pendingRegistration;
  pendingRegistration = null;
  return val;
};

export async function resolveEmailFromIdentifier(userIdOrEmail: string): Promise<string> {
  const cleaned = normalizeUserId(userIdOrEmail);
  if (cleaned.includes('@')) return cleaned;
  if (!isValidUserId(cleaned)) {
    return userIdToAuthEmail(cleaned);
  }
  try {
    const snap = await getDoc(doc(db, 'userIdLookup', cleaned));
    if (snap.exists()) {
      const email = String(snap.data()?.email || '').trim().toLowerCase();
      if (email.includes('@')) return email;
    }
  } catch {
    // Fall back to legacy synthetic email format
  }
  return userIdToAuthEmail(cleaned);
}

export const signInWithGoogle = () => signInWithPopup(auth, googleProvider);

export const signInWithUserId = async (userIdOrEmail: string, password: string) => {
  const email = await resolveEmailFromIdentifier(userIdOrEmail);
  return signInWithEmailAndPassword(auth, email, password);
};

export const peekPendingRegistration = () => pendingRegistration;

export const registerWithUserId = async (
  userId: string,
  email: string,
  password: string,
  displayName: string,
) => {
  const cleanId = normalizeUserId(userId);
  const cleanEmail = email.trim().toLowerCase();
  const cleanName = displayName.trim();

  // Check if User ID is already reserved before creating Auth account
  try {
    const existing = await getDoc(doc(db, 'userIdLookup', cleanId));
    if (existing.exists()) {
      throw new Error('(auth/user-id-taken)');
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('user-id-taken')) {
      throw err;
    }
  }

  pendingRegistration = { displayName: cleanName, userId: cleanId };
  try {
    const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);

    if (cleanName) {
      try {
        await updateProfile(cred.user, { displayName: cleanName });
      } catch {
        // displayName is also persisted to Firestore via pendingRegistration
      }
    }

    // Ensure token claims (email, sign_in_provider) are ready before Firestore write
    try {
      await cred.user.getIdToken(true);
    } catch {
      // proceed with current token
    }

    let lookupSaved = false;
    for (let attempt = 0; attempt < 2 && !lookupSaved; attempt++) {
      try {
        await setDoc(doc(db, 'userIdLookup', cleanId), {
          uid: cred.user.uid,
          email: cleanEmail,
        });
        lookupSaved = true;
      } catch {
        if (attempt === 0) {
          await new Promise((resolve) => setTimeout(resolve, 300));
        }
      }
    }

    if (!lookupSaved) {
      // Roll back Auth user ONLY if another account actually claimed this User ID
      let takenByOther = false;
      try {
        const check = await getDoc(doc(db, 'userIdLookup', cleanId));
        takenByOther = check.exists() && check.data()?.uid !== cred.user.uid;
      } catch {
        takenByOther = false;
      }
      if (takenByOther) {
        try {
          await deleteUser(cred.user);
        } catch {
          // ignore rollback error
        }
        pendingRegistration = null;
        throw new Error('(auth/user-id-taken)');
      }
      console.warn('userIdLookup sync deferred; user can still log in using email.');
    }

    try {
      await sendEmailVerification(cred.user);
    } catch {
      // non-blocking; user can resend from inside the app banner
    }
    return cred;
  } catch (err) {
    pendingRegistration = null;
    throw err;
  }
};

export const sendPasswordResetForIdentifier = async (
  userIdOrEmail: string,
): Promise<'sent' | 'legacy_no_email'> => {
  const cleaned = normalizeUserId(userIdOrEmail);
  const targetEmail = await resolveEmailFromIdentifier(cleaned);
  if (targetEmail.endsWith(`@${USER_ID_AUTH_DOMAIN}`)) {
    return 'legacy_no_email';
  }
  await sendPasswordResetEmail(auth, targetEmail);
  return 'sent';
};

export const resendVerificationEmail = async () => {
  if (!auth.currentUser) throw new Error('Pengguna belum masuk.');
  await sendEmailVerification(auth.currentUser);
};

export const logOutUser = () => signOut(auth);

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
  path: string | null,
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
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Koneksi database offline. Periksa konfigurasi Firebase.');
      return false;
    }
    return true;
  }
}

testFirestoreConnection();
