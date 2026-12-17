import { useEffect } from 'react';

/** Puts the page's own title, description, canonical address, sharing tags and
 *  structured data in <head>, and takes them out again on leaving.
 *  `seo` = { title, description, canonical, image, type, jsonLd }; null leaves the site-wide tags alone.
 *  `noindex` asks search engines to skip the page; a page that is not found or not public must set it. */
export function useSeo(seo, { noindex = false } = {}) {
  const key = JSON.stringify([seo, noindex]);
  useEffect(() => {
    const previous = document.title;
    const added = [];
    const add = (tag, attributes, text) => {
      const el = document.createElement(tag);
      for (const [k, v] of Object.entries(attributes)) el.setAttribute(k, v);
      if (text) el.textContent = text;
      document.head.appendChild(el);
      added.push(el);
    };
    // the page's own tags replace the site-wide ones while it is open
    const replaced = [...document.head.querySelectorAll('meta[name="description"], meta[name="robots"], meta[property^="og:"], meta[name^="twitter:"], link[rel="canonical"]')]
      .map((el) => { el.remove(); return el; });
    if (noindex) add('meta', { name: 'robots', content: 'noindex, follow' });
    if (seo) {
      document.title = seo.title;
      add('meta', { name: 'description', content: seo.description });
      add('meta', { property: 'og:site_name', content: 'RNI Real Estates' });
      add('meta', { property: 'og:locale', content: 'en_IN' });
      add('meta', { property: 'og:title', content: seo.title });
      add('meta', { property: 'og:description', content: seo.description });
      add('meta', { property: 'og:type', content: seo.type || 'website' });
      if (seo.canonical) add('meta', { property: 'og:url', content: seo.canonical });
      if (seo.image) add('meta', { property: 'og:image', content: seo.image });
      add('meta', { name: 'twitter:card', content: seo.image ? 'summary_large_image' : 'summary' });
      add('meta', { name: 'twitter:title', content: seo.title });
      add('meta', { name: 'twitter:description', content: seo.description });
      if (seo.image) add('meta', { name: 'twitter:image', content: seo.image });
      if (!noindex && seo.canonical) add('link', { rel: 'canonical', href: seo.canonical });
      if (!noindex && seo.jsonLd) add('script', { type: 'application/ld+json' }, JSON.stringify(seo.jsonLd));
    }
    return () => {
      added.forEach((el) => el.remove());
      replaced.forEach((el) => document.head.appendChild(el));
      document.title = previous;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
}
