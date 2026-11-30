import type { User } from '../types/models';

export interface UserSession {
  id: string;
  presensiUserId: string;
  nama: string;
  peran: 'admin' | 'karyawan';
  roleOriginal: string;
  divisi: string;
  foto?: string | null;
  waktuLogin: string;
}

const STORAGE_KEY = 'serbabaking_user_session';

export function simpanSesi(user: UserSession): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(user));
}

export function getSesi(): UserSession | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as UserSession) : null;
  } catch {
    return null;
  }
}

export function hapusSesi(): void {
  localStorage.removeItem(STORAGE_KEY);
}

export function mapRoleToPeran(roleOriginal: string): 'admin' | 'karyawan' {
  return /admin|owner|pemilik/i.test(roleOriginal) ? 'admin' : 'karyawan';
}

export function sessionToUser(sesi: UserSession): User {
  return {
    id: sesi.presensiUserId,
    name: sesi.nama,
    email: `${sesi.divisi} - ${sesi.roleOriginal}`,
    role: sesi.peran === 'admin' ? 'owner' : 'staff',
    pin: '',
    active: true,
    created_at: sesi.waktuLogin,
  };
}
