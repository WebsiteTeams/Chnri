import { Phone, MessageCircle, CalendarDays } from 'lucide-react';

export default function MobileCTA({ phone }) {
  const digits = phone.replace(/[^\d]/g, '');

  return (
    <div className="fixed inset-x-0 bottom-0 z-40 flex lg:hidden border-t border-gold/30 bg-white/90 pb-[env(safe-area-inset-bottom)] shadow-[0_-12px_30px_-18px_rgba(0,0,0,0.35)] backdrop-blur-xl">
      <a href={`tel:${digits}`} className="flex flex-1 flex-col items-center gap-1 py-3 text-ink">
        <Phone size={18} strokeWidth={1.6} />
        <span className="text-[11px] tracking-wide">Call</span>
      </a>
      <a
        href={`https://wa.me/${digits}`}
        target="_blank"
        rel="noreferrer"
        className="flex flex-1 flex-col items-center gap-1 border-x border-black/5 py-3 text-ink"
      >
        <MessageCircle size={18} strokeWidth={1.6} />
        <span className="text-[11px] tracking-wide">WhatsApp</span>
      </a>
      <button
        onClick={() => document.getElementById('visit')?.scrollIntoView({ behavior: 'smooth' })}
        className="flex flex-1 flex-col items-center gap-1 ms-gold-fill py-3 text-ink"
      >
        <CalendarDays size={18} strokeWidth={1.6} />
        <span className="text-[11px] tracking-wide">Visit</span>
      </button>
    </div>
  );
}
