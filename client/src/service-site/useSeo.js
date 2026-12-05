import { useEffect } from 'react';

/** Puts the page's own title, description, canonical address, sharing tags and
 *  structured data in <head>, and takes them out again on leaving. */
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
    const replaced = [...document.head.querySelectorAll('meta[name="description"], meta[property^="og:"], link[rel="canonical"]')]
      .map((el) => { el.remove(); return el; });
    if (noindex) add('meta', { name: 'robots', content: 'noindex' });
    if (seo) {
      document.title = seo.title;
      add('meta', { name: 'description', content: seo.description });
      add('meta', { property: 'og:title', content: seo.title });
      add('meta', { property: 'og:description', content: seo.description });
      add('meta', { property: 'og:type', content: 'website' });
      add('meta', { property: 'og:url', content: seo.canonical });
      if (seo.image) add('meta', { property: 'og:image', content: seo.image });
      if (!noindex) {
        add('link', { rel: 'canonical', href: seo.canonical });
        add('script', { type: 'application/ld+json' }, JSON.stringify(seo.jsonLd));
      }
    }
    return () => {
      added.forEach((el) => el.remove());
      replaced.forEach((el) => document.head.appendChild(el));
      document.title = previous;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
}
