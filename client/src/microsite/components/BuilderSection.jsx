import { motion } from 'framer-motion';
import SectionLabel from './SectionLabel.jsx';
import AnimatedCounter from './AnimatedCounter.jsx';

export default function BuilderSection({ builderInfo }) {
  const initials = builderInfo.name.split(' ').map((w) => w[0]).join('').slice(0, 2);

  return (
    <section className="bg-cream py-28 md:py-40">
      <div className="mx-auto max-w-[1440px] px-6 md:px-12">
        <SectionLabel>The Builder</SectionLabel>

        <div className="mt-6 flex flex-wrap items-center gap-5">
          <span className="ms-serif ms-gold-fill flex h-16 w-16 items-center justify-center rounded-full text-xl text-ink shadow-[0_14px_28px_-14px_rgba(184,155,94,0.9)]">
            {initials}
          </span>
          <span className="text-sm uppercase tracking-[0.3em] text-stone">{builderInfo.name}</span>
        </div>

        <h2 className="ms-serif mt-7 max-w-2xl text-4xl leading-[1.08] tracking-[-0.02em] text-ink sm:text-5xl md:text-[3.6rem]">
          {builderInfo.heading}
        </h2>

        <div className="mt-16 grid grid-cols-2 gap-4 md:grid-cols-4 md:gap-5">
          {builderInfo.stats.map((s) => (
            <div key={s.label} className="ms-paper-card p-6 md:p-8">
              <div className="ms-serif text-4xl text-ink md:text-5xl">
                <AnimatedCounter value={s.value} suffix={s.suffix} decimals={s.decimals || 0} />
              </div>
              <div className="ms-gold-fill mt-4 h-[2px] w-8 rounded-full" />
              <div className="mt-3 text-[11px] font-semibold uppercase tracking-[0.2em] text-stone">{s.label}</div>
            </div>
          ))}
        </div>

        <div className="ms-scrollbar mt-14 flex gap-5 overflow-x-auto pb-4">
          {builderInfo.projects.map((src, i) => (
            <motion.div
              key={src}
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.4 }}
              transition={{ duration: 0.5, delay: i * 0.06 }}
              className="ms-shadow-lux h-44 w-72 shrink-0 overflow-hidden rounded-2xl"
            >
              <img src={src} alt={`Project ${i + 1}`} className="h-full w-full object-cover transition-transform duration-700 hover:scale-105" />
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}
