import type { User } from '../types/models';

const STORAGE_KEY = 'mitarasa_current_user_id';

export function getStoredUserId(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredUserId(userId: string | null): void {
  try {
    if (userId) {
      localStorage.setItem(STORAGE_KEY, userId);
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Abaikan jika storage tidak tersedia
  }
}

export function isOwner(user: User | null): boolean {
  return user?.role === 'owner';
}
