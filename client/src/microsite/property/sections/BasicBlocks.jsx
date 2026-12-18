import { useState } from 'react';
import Section from '../Section.jsx';
import { Reveal, Stagger, StaggerItem } from '../motion.jsx';
import { PICTURE_HEIGHT } from '../media.js';

/** A framed picture. Small and medium limit its height; the frame narrows with
 *  it, so the picture keeps its shape and nothing is cropped or stretched. */
function Picture({ src, alt, size }) {
  const [ratio, setRatio] = useState(0); // width / height, once loaded
  const height = PICTURE_HEIGHT[size];
  return (
    <div className="ms-frame ms-zoomable" style={height ? { maxWidth: height * Math.min(ratio || 1, 1.75), marginInline: 'auto', width: '100%' } : undefined}>
      <div>
        <img src={src} alt={alt || ''} loading="lazy" className="w-full object-cover"
             onLoad={(e) => setRatio(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)} />
      </div>
    </div>
  );
}

export function TextBlock({ anchorId, data = {}, settings = {} }) {
  if (!data.text) return null;
  return (
    <Section id={anchorId} tone={settings.tone || 'light'} width="max-w-3xl">
      <Stagger className="flex flex-col gap-5">
        {data.heading && <StaggerItem as="h2" className="ms-h2" style={{ fontSize: 'calc(clamp(1.7rem, 1.2rem + 2vw, 2.6rem) * var(--ms-fs,1))' }}>{data.heading}</StaggerItem>}
        <StaggerItem as="p" className="ms-lead whitespace-pre-line" style={{ maxWidth: 'none' }}>{data.text}</StaggerItem>
      </Stagger>
    </Section>
  );
}

export function ImageBlock({ anchorId, data = {}, settings = {} }) {
  if (!data.image) return null;
  return (
    <Section id={anchorId} tone={settings.tone || 'light'} width="max-w-5xl">
      <Reveal>
        <Picture key={data.image} src={data.image} alt={data.alt} size={settings.imageSize} />
      </Reveal>
    </Section>
  );
}

export function ImageTextBlock({ anchorId, data = {}, settings = {} }) {
  if (!data.image && !data.text) return null;
  const reverse = settings.imagePosition === 'right';
  return (
    <Section id={anchorId} tone={settings.tone || 'light'}>
      <div className="grid grid-cols-1 items-center gap-10 md:grid-cols-2 lg:gap-16">
        {data.image && (
          <Reveal className={reverse ? 'md:order-2' : ''}>
            <Picture key={data.image} src={data.image} alt={data.alt} size={settings.imageSize} />
          </Reveal>
        )}
        <Stagger className="flex flex-col gap-5">
          {data.heading && <StaggerItem as="h2" className="ms-h2" style={{ fontSize: 'calc(clamp(1.7rem, 1.2rem + 2vw, 2.6rem) * var(--ms-fs,1))' }}>{data.heading}</StaggerItem>}
          {data.text && <StaggerItem as="p" className="ms-lead whitespace-pre-line">{data.text}</StaggerItem>}
        </Stagger>
      </div>
    </Section>
  );
}

// unset leaves them on the page background
const toneClass = (tone) => (tone ? `ms-tone-${tone} ${tone === 'dark' ? 'ms-invert' : ''}` : '');

export function Divider({ settings = {} }) {
  return (
    <div className={toneClass(settings.tone)} style={settings.tone ? { padding: '24px 0' } : undefined}>
      <div className="mx-auto max-w-6xl px-6"><hr style={{ border: 0, height: 1, background: 'linear-gradient(90deg, transparent, color-mix(in srgb, currentColor 30%, transparent), transparent)' }} /></div>
    </div>
  );
}

export function Spacer({ settings = {} }) {
  return <div aria-hidden="true" className={toneClass(settings.tone)} style={{ height: settings.height || 40 }} />;
}
