import { Check, Cube, Expand, LinkIcon, Play, RotateIcon } from './tourIcons.jsx';

// 3D tour walk-through. RNI does not turn images into 3D models. What the property form supports is a 3D or
// virtual tour you made with a tour provider (Matterport, Kuula, Roundme, Sketchfab, YouTube, Vimeo, Google):
// paste its share link or embed code in the Media step, preview it, and it appears on the listing as a
// click-to-load viewer with a full-screen button (server/src/utils/embed.js, components/TourEmbed.jsx).
// The moving-around controls inside the tour belong to the provider's player, so they are described as such.

const Win = ({ style, children, className = '' }) => <div className={`ob-win ${className}`} style={style}>{children}</div>;
const Sk = ({ w = '100%', d }) => <i className={`ob-sk ${d ? 'd' : ''}`} style={{ width: w }} />;
const Room = ({ style, tone = '', children }) => (
  <div style={{ position: 'absolute', borderRadius: 10, overflow: 'hidden', boxShadow: '0 18px 40px rgba(7,27,51,.34)', ...style }}>
    <i className={`ob-img ${tone}`} style={{ position: 'absolute', inset: 0, borderRadius: 0, background: 'linear-gradient(180deg,#d8e7f7 0 38%,#b9a58a 38% 100%)' }} />
    <i style={{ position: 'absolute', left: '12%', top: '22%', width: '28%', height: '44%', background: 'rgba(255,255,255,.55)', borderRadius: 3 }} />
    <i style={{ position: 'absolute', right: '10%', top: '44%', width: '34%', height: '26%', background: 'rgba(14,42,78,.35)', borderRadius: 4 }} />
    {children}
  </div>
);

const Intro = () => (
  <>
    <Room style={{ inset: '6% 6% 20% 6%' }}>
      <span className="ob-pulse" style={{ position: 'absolute', inset: 0, margin: 'auto', width: 38, height: 38, borderRadius: '50%', background: 'rgba(255,255,255,.95)', display: 'grid', placeItems: 'center' }}><Play width={16} height={16} fill="#157a02" stroke="#157a02" /></span>
      <span className="ob-chip" style={{ position: 'absolute', left: 8, top: 8, background: '#fff' }}><Cube width={10} height={10} /> 3D tour</span>
    </Room>
    <span className="ob-pill ok ob-float" style={{ right: '5%', bottom: '5%' }}><Check /> Buyers walk through it online</span>
  </>
);

const PROVIDERS = ['Matterport', 'Kuula', 'Roundme', 'Sketchfab', 'YouTube', 'Vimeo', 'Google'];
const Providers = () => (
  <>
    <Win style={{ inset: '8% 8% 30% 8%', padding: 12, display: 'flex', flexWrap: 'wrap', gap: 6, alignContent: 'center', justifyContent: 'center' }}>
      {PROVIDERS.map((p, i) => <span key={p} className={`ob-chip ${i < 2 ? 'on' : ''}`} style={{ fontSize: 10, padding: '5px 10px' }}>{p}</span>)}
    </Win>
    <span className="ob-pill dark ob-float" style={{ left: '8%', bottom: '10%' }}>Made with your provider's own app</span>
  </>
);

const Paste = () => (
  <>
    <Win style={{ inset: '8% 6% 34% 6%', padding: 10 }}>
      <b style={{ fontSize: 8.5, color: '#157a02', letterSpacing: '.05em' }}>3D TOUR: EMBED CODE OR SHARE LINK</b>
      <div style={{ marginTop: 7, padding: '8px 9px', borderRadius: 7, background: '#f5f7fa', border: '1.5px solid var(--ob-b)', fontSize: 9, color: '#33445c', wordBreak: 'break-all', lineHeight: 1.4 }}>https://my.matterport.com/show/?m=Ab12Cd34Ef5</div>
      <div style={{ display: 'flex', gap: 5, marginTop: 8 }}><span className="ob-chip on"><LinkIcon width={9} height={9} /> Link</span><span className="ob-chip">or &lt;iframe&gt; code</span></div>
    </Win>
    <span className="ob-pill ok ob-float" style={{ left: '8%', bottom: '12%' }}><Check /> Only the safe link is kept</span>
  </>
);

const Preview = () => (
  <>
    <Win style={{ inset: '6% 8% 16% 8%' }}>
      <div style={{ padding: 7 }}><Sk w="45%" d /></div>
      <div style={{ position: 'relative', margin: '0 7px 7px', height: '58%' }}>
        <Room style={{ inset: 0 }}><span className="ob-chip" style={{ position: 'absolute', left: 6, bottom: 6, background: '#fff' }}>Tour preview</span></Room>
      </div>
    </Win>
    <span className="ob-pill ok ob-pulse" style={{ right: '4%', bottom: '4%' }}><Check /> Check it before you save</span>
  </>
);

const Buyers = () => (
  <>
    <Win style={{ inset: '6% 6% 18% 6%' }}>
      <div style={{ padding: 8, display: 'grid', gap: 5 }}><Sk w="55%" d /><Sk w="30%" /></div>
      <div style={{ position: 'relative', margin: '0 8px 8px', height: '56%' }}>
        <Room style={{ inset: 0 }}>
          <span className="ob-pulse" style={{ position: 'absolute', inset: 0, margin: 'auto', width: 34, height: 34, borderRadius: '50%', background: 'rgba(255,255,255,.95)', display: 'grid', placeItems: 'center' }}><Play width={14} height={14} fill="#157a02" stroke="#157a02" /></span>
          <span style={{ position: 'absolute', right: 6, top: 6, width: 22, height: 22, borderRadius: 6, background: 'rgba(7,27,51,.7)', display: 'grid', placeItems: 'center' }}><Expand width={12} height={12} stroke="#fff" /></span>
        </Room>
      </div>
    </Win>
    <span className="ob-pill dark ob-float" style={{ left: '8%', bottom: '4%' }}>Loads when a buyer taps play · full screen</span>
  </>
);

const Explore = () => (
  <>
    <Room style={{ inset: '6% 6% 24% 6%' }}>
      <span className="ob-chip" style={{ position: 'absolute', left: 8, top: 8, background: '#fff' }}>Living room</span>
      <span className="ob-pulse" style={{ position: 'absolute', left: '46%', top: '56%', width: 16, height: 16, borderRadius: '50%', background: '#fff', border: '3px solid var(--brand-600)' }} />
    </Room>
    <div style={{ position: 'absolute', left: '6%', right: '6%', bottom: '5%', display: 'flex', gap: 6, justifyContent: 'center' }}>
      <span className="ob-pill" style={{ position: 'static' }}><RotateIcon /> Look around</span>
      <span className="ob-pill" style={{ position: 'static' }}>Zoom</span>
      <span className="ob-pill" style={{ position: 'static' }}>Move room to room</span>
    </div>
  </>
);

export const TOUR_STEPS = [
  { key: 'intro', eyebrow: '3D tour', title: 'Let buyers walk through the property online', art: <Intro />,
    text: 'Add a 3D or virtual tour to your listing and buyers can explore the rooms from their phone before they visit. It appears right on the listing page.',
    note: 'RNI shows a tour you have already made with a tour provider. It does not create 3D models from photos or floor plans.' },
  { key: 'make', eyebrow: 'Create', title: 'Create the tour with a provider', art: <Providers />,
    text: 'Make your tour in the provider\'s own app or website, then copy its share link or embed code.',
    points: ['Matterport, Kuula, Roundme or Sketchfab for 3D and 360° tours', 'YouTube, Vimeo or Google for video walk-throughs and street views', 'Any other website is refused, to keep the listing safe'] },
  { key: 'paste', eyebrow: 'Add to listing', title: 'Paste it in the Media step', art: <Paste />,
    text: 'In the property form, open the Media step and paste the link or embed code into the 3D tour box. You do not need to tidy it up.',
    points: ['A plain link or the whole <iframe> code both work', 'RNI keeps only the safe tour link, never the rest of the code', 'Leave it empty if you have no tour'] },
  { key: 'preview', eyebrow: 'Preview', title: 'Preview it before you save', art: <Preview />,
    text: 'As soon as the link is recognised, a preview of the tour appears under the box, so you can check it is the right one.',
    note: 'If nothing appears, the link is probably not from a supported provider. Copy the share link again from your tour app.' },
  { key: 'buyers', eyebrow: 'On the listing', title: 'How buyers see it', art: <Buyers />,
    text: 'On your listing the tour waits behind a play button, so the page stays fast. A buyer taps it to start, and can open it full screen.',
    points: ['Loads only when a buyer asks for it', 'Full-screen button for a bigger view', 'Works on phones, tablets and computers'] },
  { key: 'explore', eyebrow: 'Exploring', title: 'Look around, zoom and move', art: <Explore />,
    text: 'Once a tour is running, buyers use the controls of your tour provider: drag to look around, scroll or pinch to zoom, and tap to move between rooms.',
    note: 'Floor switching, room labels, hotspots and measurements appear only if you added them in your tour app. What buyers can do depends on how you built the tour there.' },
];
