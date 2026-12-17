import { useEffect, useState } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import api, { errMsg } from '../api/client.js';
import { Notice, PageLoader } from '../components/ui.jsx';
import { useSeo } from '../service-site/useSeo.js';
import * as SEO from '../seo/seo.js';
import PropertyBot from '../components/PropertyBot.jsx';
import ProjectBot from '../components/ProjectBot.jsx';
import MicrositeRenderer from '../microsite/property/MicrositeRenderer.jsx';

export default function PublicMicrosite() {
  const { slug } = useParams();
  const [params] = useSearchParams();
  const preview = params.get('preview') === '1';

  const [state, setState] = useState(null);
  const [error, setError] = useState('');

  // a draft preview must never end up in a search index
  useEffect(() => {
    if (!preview) return undefined;
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    document.head.appendChild(meta);
    return () => meta.remove();
  }, [preview]);

  useEffect(() => {
    let live = true;
    setState(null); setError('');
    api.get(`/microsites/public/${slug}${preview ? '?preview=1' : ''}`)
      .then((r) => { if (live) setState(r.data.data); })
      .catch((e) => live && setError(errMsg(e, 'This microsite is not available')));
    return () => { live = false; };
  }, [slug, preview]);

  // a draft preview, or a microsite that is not available, is kept out of search results
  useSeo(
    error ? { ...SEO.NOT_FOUND, title: `Page not found | ${SEO.SITE_NAME}` }
      : state ? SEO.microsite({ slug: state.microsite?.slug || slug, title: state.property?.title || state.property?.name, property: state.property }) : null,
    { noindex: !!error || preview }
  );

  if (error) {
    return (
      <div className="container section">
        <Notice type="err">{error}</Notice>
        <Link to="/" className="btn btn-dark mt-3">Back home</Link>
      </div>
    );
  }
  if (!state) return <PageLoader label="Loading…" />;

  return (
    <>
      {preview && (
        <div style={{ background: '#fbbf24', color: '#1a1a1a', textAlign: 'center', padding: '6px 12px', fontSize: 13, fontWeight: 600 }}>
          Preview of your saved draft — visitors see only what you have published
        </div>
      )}
      <MicrositeRenderer
        property={state.property}
        sections={state.sections}
        theme={state.microsite.theme}
        navbar={state.microsite.navbar}
      />
      {state.property.entity_type === 'project' ? (
        <ProjectBot projectId={state.property.id} title={state.property.title} price={state.property.price} />
      ) : (
        <PropertyBot propertyId={state.property.id} title={state.property.title} price={state.property.price} purpose={state.property.purpose} />
      )}
    </>
  );
}
