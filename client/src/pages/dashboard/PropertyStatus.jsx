import { useCallback, useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import api, { errMsg } from '../../api/client.js';
import { LoadError, Notice, PageLoader } from '../../components/ui.jsx';
import DocumentsPanel from '../../components/property/DocumentsPanel.jsx';
import Timeline from '../../components/property/Timeline.jsx';
import { AVAILABILITY_LABEL, HISTORY_LABEL, MICROSITE_LABEL, PUBLISHING_LABEL, VERIFICATION_LABEL, reference } from '../../components/property/lifecycle.js';
import { money, shortDate } from '../../utils/format.js';
import { CheckCircle, Edit, Eye, Layers, Grid, Send } from '../../components/Icons.jsx';
import PublishListing from '../../components/property/PublishListing.jsx';

const Badge = ({ set, value }) => { const [label, cls] = set[value] || [value, 'badge-outline']; return <span className={`badge ${cls}`}>{label}</span>; };
const STAGE = { pending: 'Pending', verified: 'Checked', failed: 'Problem found' };

/** One listing's submission: where it stands, what is still needed, its
 *  documents, history and microsite. */
export default function PropertyStatus() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const [p, setP] = useState(null);
  const [error, setError] = useState('');
  const [publishing, setPublishing] = useState(false);

  const load = useCallback(() => api.get(`/properties/${id}/manage`)
    .then((r) => { setP(r.data.data); setError(''); })
    .catch((e) => setError(errMsg(e))), [id]);
  useEffect(() => { setP(null); load(); }, [load]);

  if (error && !p) return <LoadError title="We could not load this submission" message={error} onRetry={load} />;
  if (!p) return <PageLoader label="Loading submission…" />;

  const { verification: v, lifecycle } = p;
  const pending = p.status === 'pending';
  const approved = lifecycle.verification === 'approved';
  const listed = approved && lifecycle.publishing === 'published';
  const designLink = p.microsite ? `/dashboard/microsites/${p.microsite.id}/build` : `/dashboard/microsites/new?propertyId=${p.id}`;
  const missing = p.required_documents.filter((d) => !d.uploaded);

  return (
    <div className="stack" style={{ gap: 20 }}>
      {params.get('submitted') === '1' && pending && (
        <section className="card card-p submit-done" role="status">
          <CheckCircle />
          <div>
            <h3>Submitted for verification</h3>
            <p>Your property has been submitted for verification. You can continue designing your property microsite while our team reviews your listing.</p>
            <div className="row wrap mt-2" style={{ gap: 10 }}>
              <a href="#status" className="btn btn-outline">View Property Status</a>
              <Link to={designLink} className="btn btn-primary"><Layers /> Design Property Microsite</Link>
            </div>
          </div>
        </section>
      )}

      <div className="row-between wrap" style={{ gap: 12 }}>
        <div>
          <h2>{p.title}</h2>
          <p className="muted small mt-1">{reference(p.id)} · {p.locality}, {p.city} · {money(p.price)}</p>
        </div>
        <div className="row wrap" style={{ gap: 8 }}>
          <Link to={`/dashboard/property/${p.id}/edit`} className="btn btn-outline btn-sm"><Edit /> Edit</Link>
          <Link to={`/property/${p.slug}`} className="btn btn-outline btn-sm"><Eye /> {listed ? 'View listing' : 'Preview listing'}</Link>
          <Link to={`/dashboard/property/${p.id}/mapping`} className="btn btn-outline btn-sm"><Grid /> Map</Link>
          {p.property_type === 'apartment' && <Link to={`/dashboard/property/${p.id}/units`} className="btn btn-outline btn-sm"><Layers /> Units</Link>}
        </div>
      </div>

      {p.status === 'approved' && (
        <section className="card card-p submit-done" data-ready>
          <CheckCircle />
          <div>
            <h3>Approved: ready to publish</h3>
            <p>Your listing passed verification. It stays private until you publish it.</p>
            <button type="button" className="btn btn-primary mt-2" onClick={() => setPublishing(true)}><Send /> Publish listing</button>
          </div>
        </section>
      )}
      {publishing && <PublishListing property={p} onClose={() => setPublishing(false)} onPublished={load} />}

      <section className="card card-p" id="status">
        <div className="row wrap" style={{ gap: 8 }}>
          <Badge set={VERIFICATION_LABEL} value={lifecycle.verification} />
          <Badge set={PUBLISHING_LABEL} value={lifecycle.publishing} />
          <Badge set={AVAILABILITY_LABEL} value={lifecycle.availability} />
          <Badge set={MICROSITE_LABEL} value={p.microsite_state} />
        </div>
        <Timeline verification={lifecycle.verification} publishing={lifecycle.publishing} microsite={p.microsite_state} />
        <dl className="facts-list">
          <div><dt>Submitted</dt><dd>{shortDate(v.submitted_at)}</dd></div>
          <div><dt>Location check</dt><dd>{approved ? 'Done' : STAGE[v.location_status]}</dd></div>
          <div><dt>Ownership check</dt><dd>{approved ? 'Done' : STAGE[v.ownership_status]}</dd></div>
          <div><dt>Legal review</dt><dd>{approved ? 'Done' : STAGE[v.legal_status]}</dd></div>
        </dl>
        {pending && <p className="small muted">The listing stays private until our team approves it.</p>}
        {v.info_request && <div className="mt-2"><Notice type="info">Our team asked: {v.info_request.message} Edit the listing or upload the document to reply.</Notice></div>}
        {p.status === 'rejected' && (
          <div className="mt-2">
            <Notice type="err">Not approved: {p.review_note || 'No reason was recorded.'}</Notice>
            <Link to={`/dashboard/property/${p.id}/edit`} className="btn btn-dark btn-sm mt-2">Edit and resubmit</Link>
          </div>
        )}
        {approved && p.review_note && <p className="small muted mt-1">Reviewer&apos;s note: {p.review_note}</p>}
      </section>

      <section className="card card-p">
        <h3 className="mb-1">Property microsite</h3>
        <p className="small muted mb-2">
          {approved
            ? (p.microsite_state === 'published' ? 'Your microsite is public.' : listed ? 'Your property is published. You can publish your microsite whenever you are ready.' : 'Your property is verified. Publish the listing first, then its microsite.')
            : p.microsite ? 'Your microsite is ready for review. Public publishing will become available after your property is verified by RNI.'
              : 'You can design your microsite now. Public publishing will become available after your property is verified by RNI.'}
        </p>
        <div className="row wrap" style={{ gap: 8 }}>
          <Link to={designLink} className="btn btn-dark btn-sm"><Layers /> {p.microsite ? 'Continue editing' : 'Design Property Microsite'}</Link>
          {p.microsite && <a className="btn btn-outline btn-sm" href={`/site/${p.microsite.slug}${p.microsite_state === 'published' ? '' : '?preview=1'}`} target="_blank" rel="noopener noreferrer"><Eye /> {p.microsite_state === 'published' ? 'Open' : 'Preview'}</a>}
        </div>
      </section>

      <section className="card card-p">
        <h3 className="mb-2">Legal documents</h3>
        {missing.length === 0 && p.required_documents.length > 0 && <p className="small muted mb-1">All required documents have been uploaded.</p>}
        <DocumentsPanel propertyId={p.id} onChange={load} />
      </section>

      <section className="card card-p">
        <h3 className="mb-2">History</h3>
        {v.history.length === 0 ? <p className="muted small">No verification steps recorded for this listing.</p> : (
          <ul className="history">
            {[...v.history].reverse().map((h, i) => (
              <li key={`${h.at}-${i}`}><span>{shortDate(h.at)}</span> <b>{HISTORY_LABEL[h.action] || h.action}</b>{h.note ? <em> {h.note}</em> : null}</li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
