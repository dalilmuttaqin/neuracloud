import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { api } from '../services/api.js';
import { toast } from '../stores/toast.js';

/** key = topik yang juga dipakai event refresh dari backend, mis. ['servers', id]. */
export const useGet = (key, url, params, options) => useQuery({ queryKey: [...key, params ?? null], queryFn: () => api.get(url, params), ...options });
export const usePage = (key, url, params, options) => useQuery({ queryKey: [...key, params], queryFn: () => api.page(url, params), placeholderData: keepPreviousData, ...options });

/** Mutasi dengan toast standar dan invalidasi query. error dapat ditangani form lewat onError. */
export function useAction(fn, { success, invalidate = [], onSuccess, onError } = {}) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async (data, vars) => {
      if (success) toast.success(typeof success === 'function' ? success(data, vars) : success);
      invalidate.forEach((k) => qc.invalidateQueries({ queryKey: k }));
      await onSuccess?.(data, vars);
    },
    onError: (e, vars) => { if (onError?.(e, vars) !== true) toast.error(e.message); },
  });
}

/** Filter & halaman disimpan di URL sehingga dapat dibagikan dan tahan reload. */
export function useFilters(defaults = {}) {
  const [sp, setSp] = useSearchParams();
  const values = { ...defaults, ...Object.fromEntries(sp) };
  const page = Number(values.page) || 1;
  const set = (patch) => setSp((prev) => {
    const next = new URLSearchParams(prev);
    if (!('page' in patch)) next.delete('page');
    Object.entries(patch).forEach(([k, v]) => (v === '' || v == null || v === defaults[k] ? next.delete(k) : next.set(k, v)));
    return next;
  }, { replace: true });
  return { ...values, page, set };
}
export const fieldErrors = (e) => Object.fromEntries((e?.details ?? []).filter?.((d) => d.field).map((d) => [d.field, d.message]) ?? []);
