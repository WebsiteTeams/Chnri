import { useState } from 'react';
import api, { errMsg } from '../../api/client.js';
import { Notice } from '../ui.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { Upload, Sparkle, Check } from '../Icons.jsx';

const SOURCE = { draft: 'Made from the listing', uploaded: 'Your script', edited: 'Edited' };

/** Step 6: the words. Your script is kept exactly as written; it is only checked against the listing. */
export default function ScriptStep({ project, reload }) {
  const toast = useToast();
  const [text, setText] = useState(project.script?.text || '');
  const [issues, setIssues] = useState(null); const [busy, setBusy] = useState(''); const [note, setNote] = useState('');
  const base = `/video-studio/projects/${project.id}/script`;
  const paras = text.split(/\n\s*\n/).filter((x) => x.trim()).length;

  const check = async () => { setBusy('check'); try { const r = await api.post(`${base}/check`, { text }); setIssues(r.data.data.issues); } catch (e) { toast.error(errMsg(e)); } setBusy(''); };
  const file = async (f) => {
    if (!f) return;
    if (!/\.txt$/i.test(f.name)) { toast.error('Please choose a .txt file. (Word files are not supported yet; paste the text instead.)'); return; }
    const fd = new FormData(); fd.append('file', f);
    try { const r = await api.post(`${base}/file`, fd, { headers: { 'Content-Type': 'multipart/form-data' } }); setText(r.data.data.text); setIssues(null); setNote('Loaded from your file. Check it, then use it.'); } catch (e) { toast.error(errMsg(e)); }
  };
  const draft = async () => {
    setBusy('draft');
    try { const r = await api.post(`${base}/draft`); setText(r.data.data.text); setIssues(null); setNote(r.data.data.source === 'ai' ? 'A draft worded by the AI assistant and checked against the listing. Edit it freely.' : `A draft built from the listing's own facts.${r.data.data.note ? ` ${r.data.data.note}` : ''}`); } catch (e) { toast.error(errMsg(e)); }
    setBusy('');
  };
  const apply = async (acknowledge = false, source = 'uploaded') => {
    setBusy('apply');
    try { const r = await api.put(base, { text, source, acknowledge }); setIssues(r.data.issues); toast.success('Script added to the scenes'); await reload(); }
    catch (e) { if (e.response?.status === 409 && e.response.data.issues) setIssues(e.response.data.issues); else toast.error(errMsg(e)); }
    setBusy('');
  };
  const conflicts = (issues || []).filter((i) => i.level === 'conflict');

  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="row wrap" style={{ gap: 8 }}>
        <label className="btn btn-sm btn-outline"><Upload /> Upload .txt<input type="file" accept=".txt,text/plain" hidden onChange={(e) => { file(e.target.files[0]); e.target.value = ''; }} /></label>
        <button type="button" className="btn btn-sm btn-outline" onClick={draft} disabled={busy === 'draft'}><Sparkle /> {busy === 'draft' ? 'Writing…' : 'Draft from my listing'}</button>
        <span className="small muted" style={{ alignSelf: 'center' }}>Now: {SOURCE[project.script?.source] || 'Made from the listing'}</span>
      </div>
      <textarea className="textarea" rows={12} value={text} onChange={(e) => { setText(e.target.value); setIssues(null); }} placeholder="Paste or write your script here. One paragraph for each scene, separated by a blank line." style={{ fontFamily: 'inherit' }} />
      <div className="row-between wrap small muted"><span>{paras} paragraph{paras === 1 ? '' : 's'} · {text.length}/8000</span><span>Your wording is never changed. The check only points out what disagrees with the listing.</span></div>
      {note && <Notice type="info">{note}</Notice>}
      {issues && (issues.length === 0 ? <Notice type="success"><Check /> Everything in the script matches the listing.</Notice> : (
        <div className="stack" style={{ gap: 6 }}>{issues.map((i, n) => (
          <div key={n} className="vs-warn" style={i.level === 'conflict' ? { borderLeftColor: 'var(--red)', background: '#fef2f2' } : undefined}>
            <b>{i.level === 'conflict' ? 'Does not match the listing' : 'Not supported by the listing'}</b>{i.quote ? <> · <code>{i.quote}</code></> : null}<div>{i.message}</div></div>))}</div>))}
      <div className="row wrap" style={{ gap: 8 }}>
        <button type="button" className="btn btn-outline" disabled={!text.trim() || busy === 'check'} onClick={check}>Check against listing</button>
        {conflicts.length ? <button type="button" className="btn btn-danger" disabled={busy === 'apply'} onClick={() => apply(true)}>Keep my script anyway</button>
          : <button type="button" className="btn btn-primary" disabled={!text.trim() || busy === 'apply'} onClick={() => apply(false, project.script?.source === 'draft' ? 'draft' : 'uploaded')}>Use this script</button>}
      </div>
    </div>
  );
}
