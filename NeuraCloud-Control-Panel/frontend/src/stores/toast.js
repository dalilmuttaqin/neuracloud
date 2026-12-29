import { create } from 'zustand';

let id = 0;
export const useToasts = create((set) => ({
  items: [],
  push: (item) => {
    const key = ++id;
    set((s) => ({ items: [...s.items.slice(-3), { ...item, id: key }] }));
    setTimeout(() => set((s) => ({ items: s.items.filter((t) => t.id !== key) })), item.level === 'error' ? 8000 : 4500);
  },
  dismiss: (key) => set((s) => ({ items: s.items.filter((t) => t.id !== key) })),
}));
export const toast = {
  success: (title, body) => useToasts.getState().push({ level: 'success', title, body }),
  error: (title, body) => useToasts.getState().push({ level: 'error', title, body }),
  info: (title, body) => useToasts.getState().push({ level: 'info', title, body }),
};
