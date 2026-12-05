import { useState } from 'react';
import { ClipboardList, ImagePlus, Layers, PenTool, Rocket } from 'lucide-react';
import Modal from '../common/Modal';

const SEEN = 'rni.mapping.guide.v1';

export const guideSeen = () => {
  try { return localStorage.getItem(SEEN) === '1'; } catch { return true; }
};
const remember = () => {
  try { localStorage.setItem(SEEN, '1'); } catch { /* private browsing: it will show again */ }
};

const steps = (isApartment) => [
  { icon: ImagePlus, title: 'Upload your layout', text: 'One clear image of the whole layout or building. Everything is drawn on top of it.' },
  isApartment
    ? { icon: Layers, title: 'Add floors', text: 'Name the floors. They share the building image; each keeps its own flats.' }
    : { icon: Layers, title: 'One image, every plot', text: 'A land layout needs no floors. Go straight to drawing.' },
  { icon: PenTool, title: `Draw ${isApartment ? 'flats' : 'plots'}`, text: 'Choose Draw, click each corner, then click the first point or press Enter. Edit lets you drag corners; Ctrl+Z undoes.' },
  { icon: ClipboardList, title: 'Add unit information', text: 'Number, area, price, facing and availability. Shapes are published only once their details are saved.' },
  { icon: Rocket, title: 'Preview and publish', text: 'Check the buyer view on desktop, tablet and mobile. Publishing opens once the property is approved.' },
];

/** The first-visit walk-through; Help brings it back. */
export default function Guide({ open, onClose, isApartment }) {
  const [at, setAt] = useState(0);
  const list = steps(isApartment);
  const { icon: Icon, title, text } = list[at];
  const done = () => { remember(); setAt(0); onClose(); };

  return (
    <Modal open={open} onClose={done} title="How mapping works" size="sm">
      <div className="p-5">
        <div key={at} className="pm-enter text-center">
          <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-pm-100 text-pm-600"><Icon size={30} /></span>
          <p className="mt-3 text-xs font-semibold uppercase tracking-wider text-slate-400">Step {at + 1} of {list.length}</p>
          <h3 className="mt-1 text-lg font-bold text-pm-navy">{title}</h3>
          <p className="mx-auto mt-1 min-h-[3rem] max-w-xs text-sm text-slate-600">{text}</p>
        </div>
        <div className="my-4 flex justify-center gap-1.5">
          {list.map((s, i) => (
            <button key={s.title} type="button" aria-label={`Step ${i + 1}`} aria-current={i === at}
                    onClick={() => setAt(i)} className={`h-2 rounded-full transition-all ${i === at ? 'w-6 bg-pm-600' : 'w-2 bg-slate-300'}`} />
          ))}
        </div>
        <div className="flex items-center justify-between">
          <button type="button" className="pm-btn-ghost" onClick={done}>Skip</button>
          <div className="flex gap-2">
            {at > 0 && <button type="button" className="pm-btn-secondary" onClick={() => setAt(at - 1)}>Back</button>}
            <button type="button" className="pm-btn-primary" onClick={() => (at === list.length - 1 ? done() : setAt(at + 1))}>
              {at === list.length - 1 ? 'Got it' : 'Next'}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
