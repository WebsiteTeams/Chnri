import { useRef } from 'react';
import { motion, useScroll, useTransform } from 'framer-motion';
import { ChevronDown } from 'lucide-react';
import MagneticButton from './MagneticButton.jsx';

export default function HeroSection({ property }) {
  const ref = useRef(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end start'] });
  const scale = useTransform(scrollYProgress, [0, 1], [1, 1.25]);
  const y = useTransform(scrollYProgress, [0, 1], ['0%', '18%']);
  const overlayOpacity = useTransform(scrollYProgress, [0, 1], [0, 0.55]);
  const textY = useTransform(scrollYProgress, [0, 1], ['0%', '40%']);
  const textOpacity = useTransform(scrollYProgress, [0, 0.7], [1, 0]);

  return (
    <section id="hero" ref={ref} className="relative h-[100svh] w-full overflow-hidden bg-ink">
      <motion.div style={{ scale, y }} className="absolute inset-0">
        <img src={property.heroImage} alt={property.name} className="h-full w-full object-cover" />
      </motion.div>
      <motion.div style={{ opacity: overlayOpacity }} className="absolute inset-0 bg-ink" />
      {/* a deep floor for the text, a light veil on top for the nav, a vignette to focus the eye */}
      <div className="absolute inset-0 bg-gradient-to-t from-ink via-ink/55 to-ink/40" />
      <div className="absolute inset-0" style={{ background: 'radial-gradient(120% 90% at 20% 100%, rgba(17,17,17,0.82), transparent 62%)' }} />

      <motion.div style={{ y: textY, opacity: textOpacity }} className="relative z-10 mx-auto flex h-full w-full max-w-[1440px] flex-col justify-end px-6 pb-[21rem] text-white md:px-12 md:pb-56">
        <motion.p
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3, duration: 0.7 }}
          className="flex items-center gap-4 text-[11px] font-semibold uppercase tracking-[0.42em] text-gold"
        >
          <span className="ms-gold-fill h-[1.5px] w-12 rounded-full" />
          {property.label}
        </motion.p>

        <div className="mt-6 overflow-hidden pb-2">
          <motion.h1
            initial={{ y: '105%' }}
            animate={{ y: 0 }}
            transition={{ delay: 0.45, duration: 1.1, ease: [0.16, 1, 0.3, 1] }}
            className="ms-serif max-w-4xl text-[2.7rem] leading-[1.02] tracking-[-0.025em] text-white sm:text-6xl md:text-7xl lg:text-[5.6rem]"
            style={{ textShadow: '0 4px 40px rgba(0,0,0,0.45)' }}
          >
            Where Life Finds Its <em className="ms-gold-text not-italic">Finest</em> Address.
          </motion.h1>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.8, duration: 0.7 }}
          className="mt-7 flex flex-wrap items-baseline gap-x-5 gap-y-1"
        >
          <span className="ms-serif text-2xl text-white md:text-3xl">{property.name}</span>
          <span className="text-xs font-medium uppercase tracking-[0.32em] text-white/65">{property.address}</span>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 1.05, duration: 0.7 }}
          className="mt-10 flex flex-wrap items-center gap-4"
        >
          <MagneticButton variant="gold" onClick={() => document.getElementById('story')?.scrollIntoView({ behavior: 'smooth' })}>
            Explore Property
          </MagneticButton>
          <MagneticButton variant="ghost" onClick={() => document.getElementById('visit')?.scrollIntoView({ behavior: 'smooth' })}>
            Schedule a Visit
          </MagneticButton>
        </motion.div>
      </motion.div>

      {/* key facts on one glass bar, anchored to the foot of the hero */}
      <motion.div
        initial={{ opacity: 0, y: 28 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 1.25, duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
        className="absolute inset-x-0 bottom-0 z-10 text-white"
      >
        <div className="mx-auto max-w-[1440px] px-6 pb-24 md:px-12 md:pb-20">
          <dl className="ms-glass-bar grid grid-cols-2 gap-px overflow-hidden rounded-2xl text-white md:grid-cols-4">
            {[
              ['Starting from', property.price, true],
              ['Configuration', property.type.replace(' Villas', '')],
              ['Area', property.area],
              ['Possession', property.possession],
            ].map(([label, value, accent]) => (
              <div key={label} className="bg-white/[0.04] px-5 py-4 md:px-7 md:py-5">
                <dt className="text-[10px] font-semibold uppercase tracking-[0.26em] text-white/55">{label}</dt>
                <dd className={`ms-serif mt-1.5 text-lg md:text-2xl ${accent ? 'ms-gold-text' : ''}`} style={{ margin: 0, marginTop: 6 }}>{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </motion.div>

      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 1.6, duration: 0.8 }}
        className="absolute inset-x-0 bottom-5 z-10 flex flex-col items-center gap-1 text-white/60"
      >
        <span className="text-[10px] uppercase tracking-[0.35em]">Scroll to discover</span>
        <motion.div animate={{ y: [0, 6, 0] }} transition={{ repeat: Infinity, duration: 1.8, ease: 'easeInOut' }}>
          <ChevronDown size={18} strokeWidth={1.5} />
        </motion.div>
      </motion.div>
    </section>
  );
}
