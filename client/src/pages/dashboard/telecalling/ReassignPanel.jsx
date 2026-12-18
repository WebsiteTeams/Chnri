import { useEffect, useState } from 'react';
import api, { errMsg } from '../../../api/client.js';
import { useToast } from '../../../context/ToastContext.jsx';
import { Field, Notice } from '../../../components/ui.jsx';

/**
 * Picks who a verified lead goes to. `url` is the lead's API path; the server
 * decides who is eligible and checks the choice again.
 */
export default function ReassignPanel({ url, categories, onDone }) {
  const toast = useToast();
  const [category, setCategory] = useState(categories.length === 1 ? categories[0].key : '');
  const [search, setSearch] = useState('');
  const [found, setFound] = useState(null);
  const [userId, setUserId] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setUserId('');
    setFound(null);
    if (!category) return undefined;
    let current = true;
    const timer = setTimeout(() => {
      api.get(`${url}/recipients`, { params: { category, q: search.trim() || undefined } })
        .then((r) => { if (current) { setFound(r.data.data); setError(''); } })
        .catch((e) => { if (current) setError(errMsg(e)); });
    }, 250);
    return () => { current = false; clearTimeout(timer); };
  }, [url, category, search]);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const { data } = await api.post(`${url}/reassign`, { category, user_id: userId, note: note.trim() || undefined });
      toast.success(`Reassigned to ${data.data.to.name}`);
      await onDone();
    } catch (err) { toast.error(errMsg(err)); } finally { setBusy(false); }
  }

  return (
    <form className="stack" style={{ gap: 10 }} aria-label="Reassign lead" onSubmit={submit}>
      <h3>Reassign lead</h3>
      {error && <Notice type="err">{error}</Notice>}
      <Field label="Recipient category" required>
        <select className="input" value={category} onChange={(e) => setCategory(e.target.value)} required>
          <option value="">Choose…</option>
          {categories.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
        </select>
      </Field>
      {category && (
        <>
          <Field label="Search recipients">
            <input className="input" placeholder="Name, company or city" value={search} onChange={(e) => setSearch(e.target.value)} />
          </Field>
          <Field label="Recipient" required
                 hint={found?.length === 0 ? 'Nobody eligible in this category. Owners are offered only for their own property.' : undefined}>
            <select className="input" value={userId} onChange={(e) => setUserId(e.target.value)} required disabled={!found?.length}>
              <option value="">{found ? 'Choose…' : 'Loading…'}</option>
              {(found || []).map((u) => (
                <option key={u.id} value={u.id}>
                  {[u.name, u.company, u.city].filter(Boolean).join(' · ')}{u.advertiser ? ' (listed it)' : ''}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Note">
            <input className="input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </>
      )}
      <button className="btn btn-primary btn-sm" disabled={busy || !userId}>Reassign</button>
    </form>
  );
}
