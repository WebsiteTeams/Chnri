import { useLayoutEffect, useRef } from 'react';
import { animate, m, useReducedMotion } from 'framer-motion';

/** Shared entrance animations. They need a <LazyMotion> above them and move only
 *  opacity and transform; <MotionConfig reducedMotion="user"> drops the movement. */
const EASE = [0.22, 0.61, 0.36, 1];
const enter = (from, duration) => ({
  hidden: { opacity: 0, ...from },
  visible: { opacity: 1, x: 0, y: 0, scale: 1, transition: { duration, ease: EASE } },
});

export const fadeIn = enter({}, 0.4);
export const fadeUp = enter({ y: 18 }, 0.45);
export const scaleReveal = enter({ scale: 0.97 }, 0.45);
export const imageReveal = enter({ scale: 1.05 }, 0.4);
export const staggerItem = enter({ y: 16 }, 0.4);
export const staggerContainer = { hidden: {}, visible: { transition: { staggerChildren: 0.07 } } };

/** Start when the first part of the block is on screen, and only once. */
const once = { once: true, amount: 'some', margin: '0px 0px -60px 0px' };

export function Reveal({ variants = fadeUp, children, ...rest }) {
  return (
    <m.div variants={variants} initial="hidden" whileInView="visible" viewport={once} {...rest}>
      {children}
    </m.div>
  );
}

/** A list whose direct items come in one after another. */
export function Stagger({ children, ...rest }) {
  return <Reveal variants={staggerContainer} {...rest}>{children}</Reveal>;
}

export function StaggerItem({ children, variants = staggerItem, ...rest }) {
  return <m.div variants={variants} {...rest}>{children}</m.div>;
}

/** Counts up to a number that has already loaded. It writes to the DOM directly,
 *  so the page does not re-render on every frame. */
export function CountUp({ value, suffix = '' }) {
  const ref = useRef(null);
  const still = useReducedMotion();
  useLayoutEffect(() => {
    const show = (n) => { if (ref.current) ref.current.textContent = `${Math.round(n)}${suffix}`; };
    if (still) { show(value); return undefined; }
    show(0);
    const run = animate(0, value, { duration: 0.9, ease: EASE, onUpdate: show });
    return () => run.stop();
  }, [value, suffix, still]);
  return <span ref={ref}>{`${value}${suffix}`}</span>;
}
