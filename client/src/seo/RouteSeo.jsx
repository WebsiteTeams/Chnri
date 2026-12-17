import { useLocation, useSearchParams } from 'react-router-dom';
import { useSeo } from '../service-site/useSeo.js';
import { HOME, staticPage, propertiesList, isPrivatePath, privateTitle, SITE_NAME } from './seo.js';

/**
 * Tags for the pages whose address alone says what they are: the home page,
 * the About / Contact / directory pages, the property search, and every
 * private area (sign-in, dashboards, accounts), which search engines are told
 * to skip. Pages that load their own content (a property, a project, a profile,
 * a microsite) set their own tags and this component stays out of their way.
 */
export default function RouteSeo() {
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const clean = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;

  let seo = null;
  let noindex = false;
  if (clean === '/') seo = HOME();
  else if (clean === '/properties') seo = propertiesList({ purpose: params.get('purpose') || 'sale', city: params.get('city') || '', type: params.get('type') || '' });
  else if (staticPage(clean)) seo = staticPage(clean);
  else if (isPrivatePath(clean)) {
    noindex = true;
    seo = { title: privateTitle(clean), description: `${SITE_NAME}: sign in to manage listings, enquiries and your account.`, canonical: '', image: '' };
  }
  useSeo(seo, { noindex });
  return null;
}
