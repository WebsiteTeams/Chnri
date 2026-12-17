import { useCallback, useEffect, useState } from 'react';
import api, { errMsg } from '../../../api/client.js';

export const PAGE_SIZE = 20;

/** One page of a paginated telecalling list. `params` is read by value. */
export default function useList(url, params = {}) {
  const [state, setState] = useState({ rows: null, total: 0, error: '' });
  const [page, setPage] = useState(1);
  const key = JSON.stringify(params);

  const load = useCallback(() => api.get(url, { params: { ...JSON.parse(key), page, limit: PAGE_SIZE } })
    .then((r) => setState({ rows: r.data.data, total: r.data.meta.total, error: '' }))
    .catch((e) => setState((s) => ({ ...s, error: errMsg(e) }))), [url, key, page]);
  useEffect(() => { load(); }, [load]);

  return { ...state, page, setPage, pages: Math.ceil(state.total / PAGE_SIZE), load };
}
