import { useCallback, useEffect, useRef, useState } from 'react';
import api, { errMsg } from '../api/client.js';

/** A list fetched a page at a time, with "load more" adding to the end. */
export default function usePaged(url, params = {}) {
  const [state, setState] = useState({ rows: null, page: 1, pages: 1, total: 0, error: '', loading: true });
  const key = JSON.stringify([url, params]);
  // a slow answer for an earlier filter must not replace a newer one
  const latest = useRef(0);

  const load = useCallback(async (page) => {
    const mine = ++latest.current;
    setState((s) => ({ ...s, loading: true, error: '', ...(page === 1 ? { rows: null } : {}) }));
    try {
      const { data } = await api.get(url, { params: { ...params, page } });
      if (mine !== latest.current) return;
      setState((s) => ({
        rows: page === 1 ? data.data : [...s.rows, ...data.data.filter((r) => !s.rows.some((o) => o.id === r.id))],
        page: data.page, pages: data.pages, total: data.total, error: '', loading: false,
      }));
    } catch (e) {
      if (mine === latest.current) setState((s) => ({ ...s, loading: false, error: errMsg(e) }));
    }
  }, [key]);

  useEffect(() => { load(1); }, [load]);

  return {
    ...state,
    reload: () => load(1),
    more: () => load(state.page + 1),
    hasMore: state.page < state.pages,
    drop: (id) => setState((s) => ({ ...s, rows: s.rows.filter((r) => r.id !== id), total: s.total - 1 })),
  };
}
