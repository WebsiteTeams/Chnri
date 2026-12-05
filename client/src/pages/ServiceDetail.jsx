import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import api, { errMsg } from '../api/client.js';
import ServiceSite from '../service-site/ServiceSite.jsx';
import { useSeo } from '../service-site/useSeo.js';
import { LoadError, Notice } from '../components/ui.jsx';
import { seoFor } from '../utils/serviceSite.js';

/** /service/:idOrSlug — the listing's microsite. Old id links keep working and
 *  settle on the readable address. */
export default function ServiceDetail() {
  const { idOrSlug } = useParams();
  const [params] = useSearchParams();
  const preview = params.get('preview') === 'true';
  const nav = useNavigate();
  const [state, setState] = useState({});

  const load = useCallback(() => {
    let live = true;
    setState({});
    api.get(`/services/${encodeURIComponent(idOrSlug)}`, { params: preview ? { preview: true } : undefined })
      .then((r) => live && setState({ site: r.data.data }))
      .catch((e) => live && setState({ error: errMsg(e, 'This service could not be loaded'), missing: e.response?.status === 404 }));
    return () => { live = false; };
  }, [idOrSlug, preview]);
  useEffect(load, [load]);

  const { site, error, missing } = state;
  useEffect(() => {
    if (site?.slug && idOrSlug !== site.slug) nav(`/service/${site.slug}${preview ? '?preview=true' : ''}`, { replace: true });
  }, [site, idOrSlug, preview, nav]);
  useSeo(site ? seoFor(site, window.location.origin) : null, { noindex: !!missing || !!site?.preview });

  if (missing) {
    return (
      <div className="container section center">
        <h2>This service is not available</h2>
        <p className="muted mt-1">It may have been removed or taken offline.</p>
        <Link to="/services" className="btn btn-dark mt-3">Browse all services</Link>
      </div>
    );
  }
  if (error) return <div className="container section"><LoadError message={error} onRetry={load} /></div>;
  if (!site || site.slug !== idOrSlug) return <SiteSkeleton />;

  return (
    <>
      {site.preview && (
        <Notice type="info">Preview: this listing is not public{site.status === 'inactive' ? ' because it is inactive' : ''}. <Link to="/dashboard/services" className="strong">Back to your dashboard</Link></Notice>
      )}
      <ServiceSite key={site.id} site={site} />
    </>
  );
}

function SiteSkeleton() {
  return (
    <div role="status" aria-label="Loading service">
      <div className="container" style={{ height: 68, display: 'flex', alignItems: 'center' }}><div className="skel" style={{ width: 200, height: 34 }} /></div>
      <div className="skel" style={{ height: 520, borderRadius: 0 }} />
      <div className="container section-sm"><div className="skel" style={{ height: 24, width: '40%', marginBottom: 16 }} /><div className="skel" style={{ height: 120 }} /></div>
    </div>
  );
}
