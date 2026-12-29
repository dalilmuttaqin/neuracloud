import { create } from 'zustand';
import { api, refreshSession, setAccessToken, setSessionLostHandler } from '../services/api.js';

export const useAuth = create((set, get) => ({
  user: null,
  status: 'loading', // loading | ready | guest | offline
  async restore() {
    set({ status: 'loading' });
    try { const { user } = await refreshSession(); set({ user, status: 'ready' }); }
    catch (e) { set({ user: null, status: e.status ? 'guest' : 'offline' }); }
  },
  accept({ user, accessToken }) { setAccessToken(accessToken); set({ user, status: 'ready' }); return user; },
  login: async (body) => get().accept(await api.auth('/auth/login', body)),
  register: async (body) => get().accept(await api.auth('/auth/register', body)),
  async logout() { await api.auth('/auth/logout').catch(() => {}); setAccessToken(null); set({ user: null, status: 'guest' }); },
  patchUser: (patch) => set((s) => ({ user: { ...s.user, ...patch } })),
}));
setSessionLostHandler(() => useAuth.setState({ user: null, status: 'guest' }));

export const isStaff = (u) => Boolean(u && u.role !== 'customer');
export const useCan = (permission) => useAuth((s) => Boolean(s.user?.permissions?.includes(permission)));
