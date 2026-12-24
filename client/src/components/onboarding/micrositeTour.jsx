import { Check, Clock, Eye, Layers, Monitor, Send, Smartphone, Tablet, Undo2Icon } from './tourIcons.jsx';

// Microsite walk-through. Everything here describes what the builder really does
// (client/src/pages/dashboard/microsite, microsite/property/templates.js and registry.js).

const Win = ({ style, url, children }) => (
  <div className="ob-win" style={style}>
    <div className="ob-win-bar"><i /><i /><i />{url && <b>{url}</b>}</div>
    {children}
  </div>
);
const Sk = ({ w = '100%', d, a, mt }) => <i className={`ob-sk ${d ? 'd' : ''} ${a ? 'a' : ''}`} style={{ width: w, marginTop: mt }} />;

const Intro = () => (
  <>
    <Win style={{ inset: '6% 4% 14% 4%' }} url="rni.in/site/sea-view-villa">
      <div style={{ padding: 8 }}>
        <i className="ob-img" style={{ height: 78 }} />
        <div style={{ display: 'grid', gap: 5, marginTop: 8 }}><Sk w="62%" d /><Sk w="90%" /><Sk w="76%" /></div>
        <div style={{ display: 'flex', gap: 5, marginTop: 9 }}>{[0, 1, 2].map((i) => <i key={i} className="ob-img w" style={{ flex: 1, height: 34 }} />)}</div>
      </div>
    </Win>
    <span className="ob-pill ok ob-float" style={{ right: '2%', bottom: '4%' }}><Send /> Your own link to share</span>
  </>
);

const TEMPLATES = ['Property Showcase', 'Premium Luxury', 'Modern Real Estate', 'Lead Generation', 'Editorial'];
const Templates = () => (
  <div style={{ position: 'absolute', inset: '4%', display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, alignContent: 'center' }}>
    {TEMPLATES.map((t, i) => (
      <div key={t} className={`ob-win ${i === 1 ? 'ob-pulse' : ''}`} style={{ position: 'relative', outline: i === 1 ? '3px solid var(--brand-500)' : 'none' }}>
        <i className={`ob-img ${['', 'w', 'g', '', 'w'][i]}`} style={{ height: 44, borderRadius: 0 }} />
        <div style={{ padding: 6, display: 'grid', gap: 4 }}><Sk w="80%" d /><Sk w="55%" /></div>
        <div style={{ padding: '0 6px 6px', fontSize: 7.5, fontWeight: 700, color: '#33445c', lineHeight: 1.2 }}>{t}</div>
        {i === 1 && <span style={{ position: 'absolute', top: 4, right: 4, width: 16, height: 16, borderRadius: '50%', background: 'var(--brand-600)', display: 'grid', placeItems: 'center' }}><Check width={10} height={10} stroke="#fff" /></span>}
      </div>
    ))}
  </div>
);

const SECTION_ROWS = [['Hero', true], ['Overview', true], ['Gallery', true], ['Location', true], ['FAQ', true], ['Call CTA', false]];
const Sections = () => (
  <>
    <Win style={{ inset: '5% 30% 5% 4%' }}>
      <div style={{ padding: 8, display: 'grid', gap: 6 }}>
        {SECTION_ROWS.map(([n, on], i) => (
          <div key={n} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 7px', borderRadius: 7, background: i === 2 ? 'var(--ob-soft)' : '#f5f7fa', border: i === 2 ? '1.5px solid var(--ob-b)' : '1.5px solid transparent', opacity: on ? 1 : .55 }}>
            <span style={{ color: '#96a3b5', fontSize: 9, letterSpacing: -1 }}>⋮⋮</span>
            <b style={{ flex: 1, fontSize: 9, color: '#0f1b2d' }}>{n}</b>
            <Eye width={11} height={11} stroke={on ? '#2277ce' : '#96a3b5'} />
          </div>
        ))}
      </div>
    </Win>
    <div className="ob-win ob-float" style={{ right: '3%', top: '16%', width: '31%', padding: 8, display: 'grid', gap: 5 }}>
      <b style={{ fontSize: 8.5, color: '#0f1b2d' }}>Gallery</b>
      <i className="ob-img" style={{ height: 22 }} /><Sk w="70%" /><Sk w="50%" />
      <span className="ob-chip on" style={{ justifySelf: 'start' }}>3 columns</span>
    </div>
  </>
);

const Preview = () => (
  <>
    <Win style={{ inset: '4% 22% 20% 3%' }}><div style={{ padding: 8 }}><i className="ob-img" style={{ height: 60 }} /><div style={{ display: 'grid', gap: 5, marginTop: 7 }}><Sk w="60%" d /><Sk /><Sk w="85%" /></div></div></Win>
    <Win style={{ right: '4%', top: '12%', width: '24%', bottom: '24%' }}><div style={{ padding: 6 }}><i className="ob-img w" style={{ height: 38 }} /><div style={{ display: 'grid', gap: 4, marginTop: 6 }}><Sk w="70%" d /><Sk /><Sk w="80%" /></div></div></Win>
    <div className="ob-pill" style={{ left: '50%', bottom: '4%', transform: 'translateX(-50%)', gap: 10 }}>
      <Monitor style={{ color: '#2277ce' }} /><Tablet /><Smartphone />
    </div>
    <span className="ob-pill ok ob-pulse" style={{ left: '8%', top: '2%' }}><Eye /> Live preview</span>
  </>
);

const Drafts = () => (
  <>
    <Win style={{ inset: '12% 6% 30% 6%' }}>
      <div style={{ padding: 10, display: 'flex', alignItems: 'center', gap: 8 }}>
        <span className="ob-chip" style={{ background: '#eaf7e5', color: '#2a8a20' }}><Check width={9} height={9} /> Saved just now</span>
        <span style={{ flex: 1 }} />
        <span className="ob-chip"><Undo2Icon /></span>
        <span className="ob-chip" style={{ transform: 'scaleX(-1)' }}><Undo2Icon /></span>
        <span className="ob-chip on">Save Draft</span>
      </div>
      <div style={{ padding: '0 10px 10px', display: 'grid', gap: 6 }}><Sk w="55%" d /><Sk /><Sk w="82%" /><Sk w="40%" /></div>
    </Win>
    <span className="ob-pill dark ob-float" style={{ left: '8%', bottom: '8%' }}><Clock /> Autosaves as you work</span>
  </>
);

const Review = () => (
  <div style={{ position: 'absolute', inset: '10% 6%', display: 'grid', gap: 10, alignContent: 'center' }}>
    {[['Property listing submitted', 'done', Check], ['RNI verifies the property', 'now', Clock], ['Publishing opens for your microsite', 'next', Send]].map(([t, s, I], i) => (
      <div key={t} className={`ob-win ${s === 'now' ? 'ob-pulse' : ''}`} style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', opacity: s === 'next' ? .72 : 1 }}>
        <span style={{ width: 24, height: 24, borderRadius: '50%', display: 'grid', placeItems: 'center', background: s === 'done' ? 'var(--brand-600)' : s === 'now' ? '#f4560d' : '#e4e8ef' }}><I width={13} height={13} stroke={s === 'next' ? '#5b6c84' : '#fff'} /></span>
        <b style={{ fontSize: 10, color: '#0f1b2d' }}>{i + 1}. {t}</b>
      </div>
    ))}
  </div>
);

const Publish = () => (
  <>
    <Win style={{ inset: '10% 6% 36% 6%' }}>
      <div style={{ padding: 12, display: 'grid', gap: 9 }}>
        <span className="ob-chip" style={{ background: '#eaf7e5', color: '#2a8a20', justifySelf: 'start' }}>● Published</span>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}><b style={{ flex: 1, padding: '6px 8px', borderRadius: 6, background: '#f5f7fa', fontSize: 9, color: '#33445c' }}>rni.in/site/sea-view-villa</b><span className="ob-chip on">Copy link</span></div>
        <Sk w="70%" />
      </div>
    </Win>
    <span className="ob-pill ok ob-float" style={{ left: '8%', bottom: '10%' }}><Send /> Share it anywhere</span>
    <span className="ob-pill" style={{ right: '6%', bottom: '24%' }}>Unpublish any time · draft kept</span>
  </>
);

export const MICROSITE_STEPS = [
  { key: 'intro', eyebrow: 'Microsite', title: 'A website for one property', art: <Intro />,
    text: 'A microsite is a page of its own for a single listing, with a link you can share. It is built from the details you already entered, so you never type the same facts twice.',
    points: ['Made from your property or project listing', 'Gets its own web address: /site/your-name', 'Edit it as often as you like'] },
  { key: 'template', eyebrow: 'Templates', title: 'Start from a template', art: <Templates />,
    text: 'Pick the look that suits the property. A template only chooses layout, order and colours; it never invents facts about your listing.',
    points: ['Property Showcase, Premium Luxury, Modern Real Estate, Lead Generation or Editorial', 'Choose a brand colour, or match the colour of your logo'] },
  { key: 'sections', eyebrow: 'Sections', title: 'Make each section yours', art: <Sections />,
    text: 'A microsite is a stack of sections. Switch them on or off, drag them into the order you want and edit what each one says.',
    points: ['Hero, Overview, Gallery, Location, FAQ, Amenities, Floor Plan, Price and more', 'Call, WhatsApp, Site Visit, Brochure and Enquiry Form buttons bring in leads', 'Copy the style of one section onto another'] },
  { key: 'preview', eyebrow: 'Live preview', title: 'See it live as you build', art: <Preview />,
    text: 'The preview shows exactly what visitors will see. Switch between desktop, tablet and mobile, or click any part of the page to edit it.',
    points: ['Desktop, tablet and mobile views', 'Click the page to jump to that section', 'Full-screen preview, and a Preview link in a new tab'] },
  { key: 'draft', eyebrow: 'Drafts', title: 'Your work is saved for you', art: <Drafts />,
    text: 'Changes save automatically as a draft. Nothing is public until you publish, so you can stop and come back whenever you like.',
    points: ['Autosave, plus a Save Draft button', 'Undo and redo any change', 'If your connection drops, your latest changes can be restored'] },
  { key: 'review', eyebrow: 'Review', title: 'RNI verifies the property first', art: <Review />,
    text: 'A microsite goes public only after its property listing has been verified by RNI. You can design and preview it before that.',
    note: 'While the listing is waiting, the builder tells you so. If it is not approved, keep editing: publishing opens once a corrected listing is verified.' },
  { key: 'publish', eyebrow: 'Publishing', title: 'Publish and share', art: <Publish />,
    text: 'When the listing is verified, press Publish. Copy the link and share it on WhatsApp, social media or in print.',
    points: ['Change the web address before you share it', 'Unpublish any time: your draft is kept', 'My Microsites shows what is live and what is still a draft'] },
];
