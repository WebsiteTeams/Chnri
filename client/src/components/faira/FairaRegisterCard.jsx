import { useEffect, useState } from 'react';
import api from '../../api/client.js';
import FairaForm from './FairaForm.jsx';
import { FairaStatusBadge } from './FairaBadge.jsx';
import { Award } from '../Icons.jsx';

/** The FAIRA question inside the Agent / Builder registration wizards.
 *  `onChange(record)` lets the wizard know whether the question is answered. */
export default function FairaRegisterCard({ onChange }) {
  const [data, setData] = useState(null);
  useEffect(() => {
    api.get('/faira/me').then((r) => { setData(r.data.data); onChange?.(r.data.data); }).catch(() => setData({}));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const save = (d) => { setData(d); onChange?.(d); };

  return (
    <section className="card card-p mb-3" aria-labelledby="faira-h">
      <div className="row-between mb-2" style={{ gap: 10, flexWrap: 'wrap' }}>
        <h3 id="faira-h" className="row" style={{ gap: 8 }}><Award style={{ width: 20, height: 20, color: 'var(--gold-600)' }} /> FAIRA membership</h3>
        {data?.is_member && <FairaStatusBadge status={data.status} />}
      </div>
      {data === null ? <div className="spinner" aria-label="Loading" /> : (
        <>
          {data.is_member && data.status === 'pending' && (
            <p className="small mb-2" style={{ color: 'var(--green, #027a48)' }}>Saved — your membership will be verified by the RNI team. You can still edit it below.</p>
          )}
          <FairaForm data={data} onSaved={save} />
        </>
      )}
    </section>
  );
}
