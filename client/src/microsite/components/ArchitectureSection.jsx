import { motion } from 'framer-motion';
import SectionLabel from './SectionLabel.jsx';
import ImageReveal from './ImageReveal.jsx';

export default function ArchitectureSection({ architecture }) {
  return (
    <section id="architecture" className="relative overflow-hidden bg-cream py-28 md:py-40">
      {/* blueprint grid fading out toward the bottom */}
      <svg className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.07]" aria-hidden="true"
           style={{ WebkitMaskImage: 'linear-gradient(180deg,#000,transparent 85%)', maskImage: 'linear-gradient(180deg,#000,transparent 85%)' }}>
        <defs>
          <pattern id="blueprint" width="64" height="64" patternUnits="userSpaceOnUse">
            <path d="M64 0H0V64" fill="none" stroke="#111111" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#blueprint)" />
      </svg>

      <div className="relative mx-auto max-w-[1440px] px-6 md:px-12">
        <SectionLabel>Architecture</SectionLabel>
        <h2 className="ms-serif mt-7 max-w-2xl whitespace-pre-line text-4xl leading-[1.08] tracking-[-0.02em] text-ink sm:text-5xl md:text-[3.6rem]">
          {architecture.heading}
        </h2>
        <div className="ms-gold-fill mt-8 h-[3px] w-16 rounded-full" />

        <div className="mt-20 grid items-center gap-16 md:grid-cols-[0.9fr_1fr] md:gap-24">
          <div className="ms-photo">
            <ImageReveal src={architecture.image} alt="Architecture" ratio="aspect-[4/5]" className="ms-shadow-lux" />
          </div>

          <div className="flex flex-col">
            {architecture.principles.map((p, i) => (
              <motion.div
                key={p.index}
                initial={{ opacity: 0, y: 24 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: 0.6 }}
                transition={{ duration: 0.6, delay: i * 0.08 }}
                className="group relative flex items-center gap-7 border-b border-ink/10 py-8 transition-colors first:border-t hover:border-gold/60"
              >
                <span className="ms-ghost-num ms-ghost-num-dark w-20 shrink-0 text-6xl transition-all duration-500 group-hover:[-webkit-text-stroke-color:#B89B5E]">{p.index}</span>
                <h3 className="ms-serif text-2xl text-ink transition-transform duration-500 group-hover:translate-x-2 md:text-3xl">{p.title}</h3>
                <span className="ms-gold-fill ml-auto h-px w-0 transition-all duration-500 group-hover:w-14" />
              </motion.div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
