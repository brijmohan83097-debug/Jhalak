import { User } from '../types';

const IGNORED_ANON_IDS = new Set([
  '',
  'guest',
  'guest_user',
  'guest-user',
  'anonymous',
  'anon',
]);

export function normalizeOwnerId(value: unknown): string {
  const str = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!str || IGNORED_ANON_IDS.has(str)) return '';
  return str;
}

export function normalizeOwnerUsername(value: unknown): string {
  const str = typeof value === 'string' ? value.replace(/^@/, '').trim().toLowerCase() : '';
  if (!str || IGNORED_ANON_IDS.has(str)) return '';
  return str;
}

export function normalizeOwnerEmail(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

export function getCurrentUserIdentity(
  currentUser?: User | null,
  firebaseUid?: string | null,
  firebaseEmail?: string | null
) {
  const uidSet = new Set<string>();
  const addUid = (v: unknown) => {
    const n = normalizeOwnerId(v);
    if (n) uidSet.add(n);
  };
  addUid(currentUser?.id);
  addUid((currentUser as any)?.uid);
  addUid(firebaseUid);

  const email = normalizeOwnerEmail(currentUser?.email || firebaseEmail);
  const username = normalizeOwnerUsername(currentUser?.username);

  return { uidSet, email, username };
}

export function getPostOwnerIds(item: any): string[] {
  if (!item || typeof item !== 'object') return [];
  const rawIds = [item.userId, item.authorId, item.creatorId, item.ownerId];
  const unique = new Set<string>();
  for (const raw of rawIds) {
    const n = normalizeOwnerId(raw);
    if (n) unique.add(n);
  }
  return Array.from(unique);
}

/**
 * Strictly verify whether `item` (Post/Reel) is owned by `currentUser` (and/or authenticated `firebaseUid`).
 * Never uses `isUserCreated`, `'user-me'`, or `'you'` bypasses.
 */
export function isPostOwnedByUser(
  item: any,
  currentUser?: User | null,
  firebaseUid?: string | null,
  firebaseEmail?: string | null
): boolean {
  if (!item || typeof item !== 'object') return false;
  if (!currentUser && !firebaseUid) return false;

  const { uidSet, email, username } = getCurrentUserIdentity(currentUser, firebaseUid, firebaseEmail);
  if (uidSet.size === 0 && !email && !username) return false;

  const itemOwnerIds = getPostOwnerIds(item);
  const itemEmail = normalizeOwnerEmail(item.userEmail || item.email);
  const itemUsername = normalizeOwnerUsername(item.username);

  // 1. Primary strict ID match (authorId / creatorId / userId / ownerId)
  if (uidSet.size > 0 && itemOwnerIds.length > 0) {
    if (itemOwnerIds.some((ownerId) => uidSet.has(ownerId))) {
      return true;
    }
    // Both sides have explicit distinct IDs -> only allow if verified email ALSO matches identically
    // (covers rare Google re-auth ID format transitions while preventing username collisions)
    if (email && itemEmail && email === itemEmail) {
      return true;
    }
    return false;
  }

  // 2. If one side has no UID recorded (legacy/sample record), require verified email or exact username
  if (email && itemEmail) {
    return email === itemEmail;
  }

  if (username && itemUsername && itemOwnerIds.length === 0) {
    return username === itemUsername;
  }

  return false;
}

/**
 * Strictly verify whether `profileUser` belongs to `currentUser`.
 */
export function isSameUserProfile(
  profileUser: any,
  currentUser?: User | null,
  firebaseUid?: string | null,
  firebaseEmail?: string | null
): boolean {
  if (!profileUser || typeof profileUser !== 'object') return false;
  if (!currentUser && !firebaseUid) return false;

  const { uidSet, email, username } = getCurrentUserIdentity(currentUser, firebaseUid, firebaseEmail);
  const profileIds = [
    normalizeOwnerId(profileUser.id),
    normalizeOwnerId(profileUser.uid),
  ].filter(Boolean);
  const profileEmail = normalizeOwnerEmail(profileUser.email);
  const profileUsername = normalizeOwnerUsername(profileUser.username);

  if (uidSet.size > 0 && profileIds.length > 0) {
    if (profileIds.some((id) => uidSet.has(id))) {
      return true;
    }
    if (email && profileEmail && email === profileEmail) {
      return true;
    }
    return false;
  }

  if (email && profileEmail) {
    return email === profileEmail;
  }

  if (username && profileUsername && profileIds.length === 0) {
    return username === profileUsername;
  }

  return false;
}
