import { motion } from 'framer-motion';
import SectionLabel from './SectionLabel.jsx';
import ImageReveal from './ImageReveal.jsx';

const EASE = [0.16, 1, 0.3, 1];

export default function PropertyStory({ story }) {
  return (
    <section id="story" className="relative overflow-hidden bg-gradient-to-b from-ink via-cream to-cream pb-28 pt-28 md:pb-40">
      <div className="mx-auto grid max-w-[1440px] items-center gap-16 px-6 md:grid-cols-[1fr_1.05fr] md:gap-24 md:px-12 md:pt-20">
        <div className="relative flex flex-col justify-center">
          <span className="ms-ghost-num ms-ghost-num-dark absolute -left-2 -top-44 hidden text-[11rem] md:block" aria-hidden="true">01</span>
          <SectionLabel>{story.label}</SectionLabel>
          <motion.h2
            initial={{ opacity: 0, y: 40 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: 0.4 }}
            transition={{ duration: 0.9, ease: EASE }}
            className="ms-serif mt-7 text-4xl leading-[1.08] tracking-[-0.02em] text-ink sm:text-5xl md:text-[3.6rem]"
          >
            {story.heading}
          </motion.h2>
          <div className="ms-gold-fill mt-8 h-[3px] w-16 rounded-full" />
          <motion.p
            initial={{ opacity: 0, y: 30 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: 0.4 }}
            transition={{ duration: 0.9, delay: 0.15, ease: EASE }}
            className="mt-8 max-w-md whitespace-pre-line text-lg leading-[1.85] text-stone"
          >
            {story.body}
          </motion.p>
        </div>

        <div className="ms-photo md:mt-8">
          <ImageReveal src={story.image} alt="Property architecture" className="ms-shadow-lux" />
        </div>
      </div>
    </section>
  );
}
