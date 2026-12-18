import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { imageMapSource, normalizeHotspots, hotspotCategoryLabel } from '../media.js';
import Section, { SectionHeading } from '../Section.jsx';
import Card from '../Card.jsx';
import { Reveal, Stagger, EASE } from '../motion.jsx';
import '../../../plotmap/plotmap.css';
import MapViewer from '../../../plotmap/components/map/MapViewer.jsx';

/** The listing's PlotMapper map: its one image with every plot (land) or the
 *  floor-wise flats (apartment), status colours and the detail popup — the
 *  same viewer and published snapshot PlotMapper's public page uses. */
function PlotMapSection({ anchorId, map, data, tone }) {
  const isApartment = map.project.type === 'APARTMENT';
  return (
    <Section id={anchorId} tone={tone}>
      <SectionHeading
        eyebrow="Availability"
        title={data.heading || (isApartment ? 'Floor Plans & Availability' : 'Plot Layout & Availability')}
        lead={data.subheading || (isApartment
          ? 'Choose a floor, then select a flat to see its details and availability.'
          : 'Select a plot to see its details and availability.')}
        className="mb-10 sm:mb-12"
      >
        {map.draft && (
          <span className="ms-chip">Preview of your map draft — visitors see it once the map is published.</span>
        )}
      </SectionHeading>
      <Reveal delay={0.1}>
        <div className="ms-frame">
          <MapViewer project={map.project} floors={map.floors} properties={map.properties} heightClass="h-[70vh] min-h-[340px]" className="!border-0" />
        </div>
      </Reveal>
    </Section>
  );
}

/** One image of the property (floor plan, site layout, a photo) with numbered
 *  points on it — each point and its caption is placed by the lister in the
 *  builder, so nothing here is inferred about the property. Renders nothing
 *  until there's something to show: at least one point, or a chosen image. */
/** The chosen point's details: area, caption, description and its own photos.
 *  Docked beside the image on a wide screen, under it on a phone — never a
 *  popup that covers the picture. */
function HotspotPanel({ spot, index, onClose }) {
  const [photo, setPhoto] = useState(0);
  const photos = spot.images || [];
  const area = hotspotCategoryLabel(spot.category);
  return (
    <motion.div
      key={index}
      data-hotspot-panel
      role="region"
      aria-label={`Point ${index + 1} details`}
      initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }}
      transition={{ duration: 0.3, ease: EASE }}
      className="overflow-hidden"
      style={{ background: 'var(--ms-paper)', color: 'var(--ms-ink)', borderRadius: 'var(--ms-radius)', border: '1px solid var(--ms-card-line)' }}
    >
      {photos.length > 0 && (
        <div>
          <img src={photos[Math.min(photo, photos.length - 1)]} alt={spot.label || `Point ${index + 1}`} loading="lazy" className="aspect-[16/10] w-full object-cover" />
          {photos.length > 1 && (
            <div className="flex gap-2 overflow-x-auto p-2">
              {photos.map((src, i) => (
                <button key={src} type="button" aria-label={`Photo ${i + 1}`} onClick={() => setPhoto(i)}
                        className="ms-focus h-11 w-14 flex-none overflow-hidden rounded-md" style={{ padding: 0, border: i === photo ? '2px solid var(--ms-accent)' : '2px solid transparent', opacity: i === photo ? 1 : 0.7 }}>
                  <img src={src} alt="" className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <div className="p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            {area && <span className="ms-chip mb-1.5 inline-block">{area}</span>}
            <b className="block text-base">{spot.label || `Point ${index + 1}`}</b>
          </div>
          <button type="button" onClick={onClose} aria-label="Close details" className="ms-focus flex h-9 w-9 flex-none items-center justify-center rounded-full text-lg leading-none"
                  style={{ background: 'var(--ms-card-line)', border: 0, color: 'inherit' }}>×</button>
        </div>
        {spot.description && <p className="ms-muted mt-2 text-sm leading-relaxed">{spot.description}</p>}
        <a href="#ms-enquiry" className="ms-focus mt-3 inline-block text-sm font-semibold underline" style={{ color: 'var(--ms-accent)' }}>Enquire about this space</a>
      </div>
    </motion.div>
  );
}

export default function ImageMap({ anchorId = 'ms-image-map', property: p, data = {}, settings = {} }) {
  const [active, setActive] = useState(-1);
  const tone = settings.tone || 'light';
  // A listing with a plot map shows that; the hand-placed points below are
  // for listings (and builder projects) that don't have one.
  if (p.plot_map?.project?.layoutImage) {
    return <PlotMapSection anchorId={anchorId} map={p.plot_map} data={data} tone={tone} />;
  }
  const hotspots = normalizeHotspots(data.hotspots);
  const image = imageMapSource(p, data);
  if (!image || (!hotspots.length && !data.image)) return null;

  return (
    <Section id={anchorId} tone={tone}>
      <SectionHeading
        eyebrow="Explore"
        title={data.heading || 'Explore the Property'}
        lead={(data.subheading || hotspots.length > 0) ? (data.subheading || 'Select a point on the image to see what’s there.') : undefined}
        className="mb-10 sm:mb-12"
      />

      <div className={`grid grid-cols-1 items-start gap-6 ${hotspots.length ? 'lg:grid-cols-[minmax(0,1fr)_320px]' : ''}`}
           style={{ maxWidth: { small: 640, medium: 860 }[settings.imageSize], marginInline: 'auto' }}>
        <Reveal delay={0.1}>
          <div className="ms-frame">
            <div className="relative" style={{ overflow: 'visible' }}>
              <img src={image} alt={data.heading || `${p.title} — image map`} className="w-full" style={{ borderRadius: 'var(--ms-radius)' }} />
              {hotspots.map((h, i) => {
                const on = i === active;
                return (
                  <div key={i} className="absolute" style={{ left: `${h.x}%`, top: `${h.y}%`, transform: 'translate(-50%, -50%)', zIndex: on ? 20 : 10 }}>
                    <motion.button
                      type="button" data-hotspot aria-label={h.label || `Point ${i + 1}`} aria-expanded={on}
                      onClick={() => setActive(on ? -1 : i)}
                      animate={{ scale: on ? 1.18 : 1 }}
                      transition={{ type: 'spring', stiffness: 320, damping: 20 }}
                      className={`ms-focus flex h-9 w-9 items-center justify-center rounded-full text-xs font-bold shadow-lg ${on ? '' : 'ms-pin'}`}
                      style={{
                        background: on ? 'var(--ms-primary)' : 'var(--ms-secondary)',
                        color: on ? 'var(--ms-on-primary)' : 'var(--ms-on-secondary)',
                        border: '2px solid var(--ms-paper)',
                      }}
                    >
                      {i + 1}
                    </motion.button>
                  </div>
                );
              })}
            </div>
          </div>
        </Reveal>

        {hotspots.length > 0 && (
          <div className="flex flex-col gap-4">
          <AnimatePresence mode="wait">
            {active >= 0 && hotspots[active] && (
              <HotspotPanel key={active} spot={hotspots[active]} index={active} onClose={() => setActive(-1)} />
            )}
          </AnimatePresence>
          <Stagger gap={0.06} className="flex flex-col gap-2.5">
            {hotspots.map((h, i) => {
              const on = i === active;
              return (
                <Card key={i} lift={-3} style={on ? { borderColor: 'var(--ms-accent)' } : undefined}>
                  <button
                    type="button"
                    onClick={() => setActive(on ? -1 : i)}
                    className="ms-focus flex w-full items-start gap-3 p-3.5 text-left"
                    style={{ background: 'none', border: 0, color: 'inherit' }}
                  >
                    <span
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold transition-colors duration-300"
                      style={{ background: on ? 'var(--ms-primary)' : 'var(--ms-secondary)', color: on ? 'var(--ms-on-primary)' : 'var(--ms-on-secondary)', outline: on ? '2px solid var(--ms-card-line)' : 'none' }}
                    >
                      {i + 1}
                    </span>
                    <span className="min-w-0">
                      <b className="block text-sm">{h.label || `Point ${i + 1}`}</b>
                      {h.description && <span className="ms-muted mt-0.5 block text-xs">{h.description}</span>}
                    </span>
                  </button>
                </Card>
              );
            })}
          </Stagger>
          </div>
        )}
      </div>
    </Section>
  );
}
