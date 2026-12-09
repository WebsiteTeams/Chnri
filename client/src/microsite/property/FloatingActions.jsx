import { motion } from 'framer-motion';
import { Phone, Whatsapp } from '../../components/Icons.jsx';
import { safeUrl } from '../../utils/safeUrl.js';

/** The numbers visitors can reach: just the lister's own phone, nothing invented. */
export function contactActions(p, kinds = ['whatsapp', 'call']) {
  const phone = String(p?.owner_phone || '').replace(/[^\d]/g, '').slice(-10);
  if (phone.length < 10) return [];
  const msg = encodeURIComponent(`Hi, I saw "${p.title}" on RNI Realestate and I am interested.`);
  return [
    { key: 'whatsapp', label: 'Chat on WhatsApp', href: `https://wa.me/91${phone}?text=${msg}`, icon: Whatsapp },
    { key: 'call', label: 'Call now', href: `tel:+91${phone}`, icon: Phone },
  ].filter((a) => kinds.includes(a.key));
}

/**
 * The Call / WhatsApp sections of a microsite, shown as round icons stacked
 * directly above the assistant's launcher (bottom-right) instead of as big
 * panels. `kinds` says which ones the microsite has: a microsite without those
 * sections shows no icons. In the builder there is no assistant, so they sit in
 * the corner of the preview. Hidden while the assistant's panel is open.
 */
export default function FloatingContact({ property, kinds, inBuilder = false }) {
  const actions = contactActions(property, kinds);
  if (!actions.length) return null;
  return (
    <div data-floating-contact className={`ms-contact ${inBuilder ? 'ms-contact-builder' : ''}`}>
      {actions.map((a, i) => {
        const Icon = a.icon;
        const href = safeUrl(a.href);
        if (!href) return null;
        return (
          <motion.a
            key={a.key} data-fab={a.key} href={href} aria-label={a.label} title={a.label}
            {...(href.startsWith('http') ? { target: '_blank', rel: 'noreferrer' } : {})}
            className={`ms-fab ms-fab-${a.key}`}
            initial={{ opacity: 0, y: 14, scale: 0.8 }} animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ type: 'spring', stiffness: 320, damping: 24, delay: 0.4 + i * 0.07 }}
            whileHover={{ y: -3 }} whileTap={{ scale: 0.94 }}
          >
            <Icon style={{ width: 24, height: 24 }} />
            <span className="ms-fab-tip">{a.label}</span>
          </motion.a>
        );
      })}
    </div>
  );
}
