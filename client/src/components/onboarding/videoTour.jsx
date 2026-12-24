import { Check, Download, FilmIcon, MicIcon, NoteIcon, Play, Sparkle } from './tourIcons.jsx';

// Video Studio walk-through. Describes what the studio really does
// (pages/dashboard/video/*, components/videoStudio/*, utils/videoStudio.js): languages are English,
// Tamil and Tamil + English; voices are AI male, AI female, your own recording or none; the finished
// file is an MP4 you download. There is no share button, so none is promised.

const Win = ({ style, children, className = '' }) => <div className={`ob-win ${className}`} style={style}>{children}</div>;
const Sk = ({ w = '100%', d, a }) => <i className={`ob-sk ${d ? 'd' : ''} ${a ? 'a' : ''}`} style={{ width: w }} />;
const Screen = ({ style, tone = '', children }) => (
  <div style={{ position: 'absolute', borderRadius: 10, overflow: 'hidden', boxShadow: '0 18px 40px rgba(7,27,51,.34)', ...style }}>
    <i className={`ob-img ${tone}`} style={{ position: 'absolute', inset: 0, borderRadius: 0 }} />{children}
  </div>
);
const PlayDot = ({ size = 34 }) => (
  <span className="ob-pulse" style={{ position: 'absolute', inset: 0, margin: 'auto', width: size, height: size, borderRadius: '50%', background: 'rgba(255,255,255,.95)', display: 'grid', placeItems: 'center' }}>
    <Play width={size * .42} height={size * .42} fill="#d8460c" stroke="#d8460c" />
  </span>
);

const Intro = () => (
  <>
    <Win style={{ left: '3%', top: '10%', width: '38%' }}>
      <i className="ob-img g" style={{ height: 52, borderRadius: 0 }} />
      <div style={{ padding: 8, display: 'grid', gap: 5 }}><Sk w="75%" d /><Sk /><Sk w="50%" /><span className="ob-chip on" style={{ justifySelf: 'start' }}>Your listing</span></div>
    </Win>
    <span style={{ position: 'absolute', left: '43%', top: '40%', color: '#fff', fontSize: 22, fontWeight: 800 }}>→</span>
    <Screen style={{ right: '3%', top: '14%', width: '47%', aspectRatio: '16 / 10' }} tone="w"><PlayDot /></Screen>
    <span className="ob-pill ok ob-float" style={{ right: '6%', bottom: '14%' }}><FilmIcon /> Ready to post</span>
  </>
);

const TPL = [['Recommended', ''], ['', 'w'], ['', 'g']];
const Template = () => (
  <div style={{ position: 'absolute', inset: '6%', display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 9, alignContent: 'center' }}>
    {TPL.map(([tag, tone], i) => (
      <div key={i} className={`ob-win ${i === 0 ? 'ob-pulse' : ''}`} style={{ position: 'relative', outline: i === 0 ? '3px solid #fff' : 'none' }}>
        <div style={{ position: 'relative', height: 78 }}><i className={`ob-img ${tone}`} style={{ position: 'absolute', inset: 0, borderRadius: 0 }} /><PlayDot size={22} /></div>
        <div style={{ padding: 6, display: 'grid', gap: 4 }}>{tag ? <span className="ob-chip on" style={{ justifySelf: 'start' }}>{tag}</span> : <Sk w="45%" d />}<Sk w="85%" /><Sk w="60%" /></div>
      </div>
    ))}
    <span className="ob-pill dark" style={{ left: '50%', bottom: '-2%', transform: 'translateX(-50%)' }}>About 30–60 seconds</span>
  </div>
);

const Language = () => (
  <>
    <div style={{ position: 'absolute', left: '4%', right: '4%', top: '6%', display: 'grid', gap: 7 }}>
      {[['English', 'Narration and text in English', true], ['தமிழ்', 'Narration and text in Tamil'], ['Tamil + English', 'Each line in Tamil, then English']].map(([n, d, on]) => (
        <div key={n} className="ob-win" style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 8, padding: '7px 10px', outline: on ? '2.5px solid #fff' : 'none' }}>
          <span style={{ width: 12, height: 12, borderRadius: '50%', border: '2px solid var(--ob-b)', background: on ? 'var(--ob-b)' : '#fff' }} />
          <div style={{ minWidth: 0 }}><b style={{ fontSize: 10, color: '#0f1b2d', display: 'block' }}>{n}</b><span style={{ fontSize: 7.5, color: '#5b6c84' }}>{d}</span></div>
        </div>
      ))}
    </div>
    <div style={{ position: 'absolute', left: '4%', right: '4%', bottom: '4%', display: 'flex', gap: 8, justifyContent: 'center', alignItems: 'flex-end' }}>
      {[['9:16', 30, 46], ['16:9', 56, 32], ['1:1', 40, 40]].map(([r, w, h], i) => (
        <div key={r} style={{ textAlign: 'center', color: '#fff', fontSize: 8, fontWeight: 700 }}>
          <div style={{ width: w, height: h, borderRadius: 5, background: i === 0 ? '#fff' : 'rgba(255,255,255,.3)', margin: '0 auto 3px' }} />{r}
        </div>
      ))}
    </div>
  </>
);

const Voice = () => (
  <>
    <div style={{ position: 'absolute', left: '4%', right: '4%', top: '6%', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 7 }}>
      {[['AI Male', true], ['AI Female'], ['Upload Own Voice'], ['No voice-over']].map(([n, on]) => (
        <div key={n} className="ob-win" style={{ position: 'relative', padding: '8px 9px', display: 'flex', alignItems: 'center', gap: 6, outline: on ? '2.5px solid #fff' : 'none' }}>
          <MicIcon width={12} height={12} stroke="#d8460c" /><b style={{ fontSize: 9, color: '#0f1b2d' }}>{n}</b>
        </div>
      ))}
    </div>
    <Win className="ob-float" style={{ left: '4%', right: '4%', bottom: '8%', padding: '9px 11px', display: 'flex', alignItems: 'center', gap: 9 }}>
      <Play width={14} height={14} fill="#d8460c" stroke="#d8460c" />
      <div className="ob-wave" style={{ flex: 1 }}>{Array.from({ length: 26 }, (_, i) => <i key={i} style={{ height: `${30 + ((i * 37) % 70)}%`, animationDelay: `${(i % 7) * 0.12}s` }} />)}</div>
      <span className="ob-chip"><NoteIcon /> Music</span>
    </Win>
  </>
);

const Script = () => (
  <>
    <Win style={{ left: '4%', top: '8%', width: '56%', padding: 10 }}>
      <b style={{ fontSize: 8.5, color: '#d8460c', letterSpacing: '.06em' }}>SCRIPT · SCENE 2</b>
      <div style={{ display: 'grid', gap: 5, marginTop: 7 }}><Sk w="96%" d /><Sk w="88%" d /><Sk w="64%" d /></div>
      <span className="ob-chip on" style={{ marginTop: 9 }}><Sparkle width={9} height={9} /> Edit any line</span>
    </Win>
    <Win className="ob-float" style={{ right: '4%', top: '22%', width: '32%', padding: 8, display: 'grid', gap: 5 }}>
      <b style={{ fontSize: 8, color: '#0f1b2d' }}>Facts from your listing</b><Sk w="80%" /><Sk w="62%" /><Sk w="70%" />
    </Win>
    <span className="ob-pill dark" style={{ left: '6%', bottom: '10%' }}>Names and notice numbers stay as written</span>
  </>
);

const Timeline = () => (
  <>
    <Screen style={{ left: '12%', right: '12%', top: '6%', height: '50%' }} tone="g"><PlayDot size={30} /></Screen>
    <Win style={{ left: '3%', right: '3%', bottom: '8%', padding: '8px 9px' }}>
      <div style={{ display: 'flex', gap: 4 }}>
        {[['Intro', 3, ''], ['Photos', 6, 'w'], ['Details', 5, 'g'], ['Contact', 3, '']].map(([n, s, t]) => (
          <div key={n} style={{ flex: s, minWidth: 0 }}><i className={`ob-img ${t}`} style={{ height: 24 }} /><span style={{ fontSize: 7.5, fontWeight: 700, color: '#33445c', display: 'block', marginTop: 2 }}>{n} · {s}s</span></div>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 3, marginTop: 5 }}>{['Fade', 'Zoom', 'Slide'].map((x) => <span key={x} className="ob-chip">{x}</span>)}</div>
    </Win>
  </>
);

const Generate = () => (
  <>
    <Win style={{ left: '6%', right: '6%', top: '12%', padding: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><FilmIcon width={16} height={16} stroke="#d8460c" /><b style={{ fontSize: 10, color: '#0f1b2d' }}>Making your video…</b></div>
      <div style={{ height: 8, borderRadius: 5, background: '#eef1f6', marginTop: 10, overflow: 'hidden' }}><i className="ob-grow" style={{ display: 'block', height: '100%', background: 'linear-gradient(90deg,#9c330a,#fb7d47)' }} /></div>
      <div style={{ display: 'flex', gap: 5, marginTop: 9 }}><span className="ob-chip on">Queued</span><span className="ob-chip on">Processing</span><span className="ob-chip">Completed</span></div>
    </Win>
    <span className="ob-pill ok ob-float" style={{ left: '8%', bottom: '12%' }}><Check /> You can leave this page</span>
  </>
);

const Finish = () => (
  <>
    <Screen style={{ left: '8%', top: '8%', width: '52%', aspectRatio: '16 / 10' }} tone="w"><PlayDot size={30} /></Screen>
    <Win className="ob-float" style={{ right: '5%', top: '26%', width: '34%', padding: 9, display: 'grid', gap: 6 }}>
      <b style={{ fontSize: 9, color: '#0f1b2d' }}>video.mp4</b><Sk w="60%" />
      <span className="ob-chip on" style={{ justifySelf: 'start' }}><Download width={9} height={9} /> Download MP4</span>
    </Win>
    <div style={{ position: 'absolute', left: '6%', right: '6%', bottom: '5%', display: 'flex', gap: 6, justifyContent: 'center' }}>
      {['Reels', 'YouTube', 'WhatsApp Status'].map((x) => <span key={x} className="ob-pill" style={{ position: 'static' }}>{x}</span>)}
    </div>
  </>
);

export const VIDEO_STEPS = [
  { key: 'intro', eyebrow: 'Video Studio', title: 'Turn a listing into a promotional video', art: <Intro />,
    text: 'Pick one of your listings and Video Studio builds a video from its photos and facts. You choose the style, language and voice, and can change every scene before anything is made.',
    points: ['Works with your properties and bank auction listings', 'Photos, price and details come from the listing', 'Nothing is made until you press Generate'] },
  { key: 'template', eyebrow: 'Templates', title: 'Choose a template', art: <Template />,
    text: 'Each template has a sample so you can see its style first. Templates that do not suit your type of listing are marked, so you only choose from ones that work.',
    points: ['A Recommended tag shows the best match', 'Each shows its length and the formats it supports', 'You can switch template later from inside the studio'] },
  { key: 'language', eyebrow: 'Language and format', title: 'Language and format', art: <Language />,
    text: 'Choose the language of the narration and on-screen text, and the shape of the video for where you will post it.',
    points: ['English, Tamil, or Tamil + English (each line in Tamil, then English)', 'Vertical for Reels, Shorts and WhatsApp Status', 'Landscape for YouTube and websites, or Square for social posts'] },
  { key: 'voice', eyebrow: 'Voice and music', title: 'Pick a voice and music', art: <Voice />,
    text: 'Choose a male or a female AI voice, upload a recording of your own, or make a silent video. Then add background music that suits the mood.',
    points: ['AI Male or AI Female voice, with a sample you can play', 'Or upload your own voice recording (your file is only used for this video)', 'Seven music styles, from Luxury Cinematic to Minimal Background'] },
  { key: 'script', eyebrow: 'Script', title: 'Customise the script', art: <Script />,
    text: 'The script is written for you from the listing facts. Read it through and change any line so it sounds like you.',
    note: 'Names, bank names and notice numbers are never translated, so they always appear exactly as you entered them.' },
  { key: 'timeline', eyebrow: 'Scenes', title: 'Edit the scenes and preview', art: <Timeline />,
    text: 'The timeline shows every scene with its length. Reorder them, change photos, text and transitions, then press Preview to watch it before it is made.',
    points: ['Transitions such as Fade, Dissolve, Slide, Zoom and Wipe', 'Photo motion like slow zoom and pan', 'Edits save by themselves'] },
  { key: 'generate', eyebrow: 'Generate', title: 'Generate your video', art: <Generate />,
    text: 'Press Generate and the video is made for you. It can take a few minutes; you can leave the page and come back to find it in My Videos.',
    points: ['Progress shows as Queued, Processing, then Completed', 'Cancel while it is running if you change your mind', 'Edited something after? Generate again; earlier versions are kept'] },
  { key: 'download', eyebrow: 'Download', title: 'Download and share', art: <Finish />,
    text: 'When it is ready, download the MP4 and post it wherever you like: Instagram or YouTube, a WhatsApp Status, or your own website.',
    points: ['Download from the video card or its Generate step', 'My Videos, Draft Videos and Video History keep everything in one place'] },
];
