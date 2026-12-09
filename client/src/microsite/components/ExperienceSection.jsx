import { useRef } from 'react';
import { motion, useScroll, useTransform } from 'framer-motion';
import SectionLabel from './SectionLabel.jsx';

export default function ExperienceSection({ experience }) {
  const ref = useRef(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end end'] });
  const count = experience.moments.length;
  const x = useTransform(scrollYProgress, [0, 1], ['0%', `-${(count - 1) * 100}%`]);
  const bar = useTransform(scrollYProgress, [0, 1], ['0%', '100%']);

  return (
    <section id="experience" className="ms-dark-band text-white">
      <div className="mx-auto max-w-[1440px] px-6 pt-28 md:px-12">
        <SectionLabel dark>Experience</SectionLabel>
        <h2 className="ms-serif mt-7 max-w-2xl text-4xl leading-[1.08] tracking-[-0.02em] sm:text-5xl md:text-[3.6rem]">
          {experience.heading}
        </h2>
        <div className="ms-gold-fill mt-8 h-[3px] w-16 rounded-full" />
      </div>

      {/* Desktop: pinned horizontal scroll driven by vertical scroll progress */}
      <div ref={ref} className="relative mt-10 hidden lg:block" style={{ height: `${count * 100}vh` }}>
        <div className="sticky top-0 flex h-screen items-center overflow-hidden">
          <motion.div style={{ x }} className="flex">
            {experience.moments.map((m) => (
              <div key={m.index} className="relative flex h-screen w-screen shrink-0 items-end px-12 pb-28">
                <img src={m.image} alt={m.title} className="absolute inset-0 h-full w-full object-cover opacity-55" />
                <div className="absolute inset-0 bg-gradient-to-t from-ink via-ink/25 to-ink/10" />
                <span className="ms-ghost-num absolute right-12 top-24 text-[16rem]" aria-hidden="true">{m.index}</span>
                <div className="ms-glass-dark relative z-10 max-w-lg rounded-2xl p-9">
                  <span className="ms-gold-text ms-serif text-2xl">{m.index}</span>
                  <h3 className="ms-serif mt-3 text-4xl">{m.title}</h3>
                  <p className="mt-4 text-lg leading-relaxed text-white/75">{m.text}</p>
                </div>
              </div>
            ))}
          </motion.div>
          {/* progress */}
          <div className="absolute bottom-10 left-12 right-12 h-[2px] rounded-full bg-white/15">
            <motion.div style={{ width: bar }} className="ms-gold-fill h-full rounded-full" />
          </div>
        </div>
      </div>

      {/* Mobile: vertical stacked cards */}
      <div className="flex flex-col gap-5 px-6 py-14 lg:hidden">
        {experience.moments.map((m, i) => (
          <motion.div
            key={m.index}
            initial={{ opacity: 0, y: 30 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: 0.3 }}
            transition={{ duration: 0.7, delay: i * 0.05 }}
            className="relative h-[68vh] overflow-hidden rounded-2xl ms-shadow-lux"
          >
            <img src={m.image} alt={m.title} className="absolute inset-0 h-full w-full object-cover" />
            <div className="absolute inset-0 bg-gradient-to-t from-ink via-ink/20 to-transparent" />
            <div className="relative z-10 flex h-full flex-col justify-end p-6">
              <span className="ms-gold-text ms-serif text-xl">{m.index}</span>
              <h3 className="ms-serif mt-2 text-3xl text-white">{m.title}</h3>
              <p className="mt-3 text-white/75">{m.text}</p>
            </div>
          </motion.div>
        ))}
      </div>
    </section>
  );
}
