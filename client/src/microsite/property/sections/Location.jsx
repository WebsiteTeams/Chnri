import { MapPin, ArrowRight } from '../../../components/Icons.jsx';
import Section, { SectionHeading } from '../Section.jsx';
import ThemedButton from '../ThemedButton.jsx';
import { Reveal, Stagger, StaggerItem } from '../motion.jsx';

export default function Location({ anchorId = 'ms-location', property: p, data = {}, settings = {} }) {
  const tone = settings.tone || 'dark';
  // a property shows its public street and approximate pin; a project its address
  const street = p.entity_type === 'project' ? p.address : p.location?.street;
  // a project's address often names its locality and city already
  const parts = [street, p.locality, p.city].filter(Boolean).join(',').split(',').map((s) => s.trim()).filter(Boolean);
  const own = String(data.address || '').trim();
  const address = own || [...new Map(parts.map((s) => [s.toLowerCase(), s])).values()].join(', ');
  const nearby = (Array.isArray(data.nearby) ? data.nearby : []).filter((n) => String(n?.name || '').trim());
  const pin = p.location?.approx_latitude !== undefined && p.location?.approx_longitude !== undefined;
  const mapQuery = String(data.mapQuery || '').trim() || (pin ? `${p.location.approx_latitude},${p.location.approx_longitude}` : `${p.locality}, ${p.city}, ${p.state || 'India'}`);
  const places = [p.locality, p.city, p.state, p.pincode].filter(Boolean);

  return (
    <Section id={anchorId} tone={tone}>
      <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-14">
        <div className="flex flex-col gap-7">
          <SectionHeading eyebrow="Where it is" title={data.heading || 'Location'} />
          <Reveal delay={0.1} className="flex items-start gap-3">
            <span className="ms-icon"><MapPin /></span>
            <p className="pt-2.5 text-[length:calc(15.5px*var(--ms-fs,1))] leading-relaxed">{address}{p.pincode && !own ? ` ${p.pincode}` : ''}</p>
          </Reveal>
          {places.length > 0 && (
            <Stagger gap={0.05} className="flex flex-wrap gap-2">
              {places.map((place) => <StaggerItem key={place} as="span" className="ms-chip">{place}</StaggerItem>)}
            </Stagger>
          )}
          {nearby.length > 0 && (
            <ul className="flex flex-col gap-2 text-sm" aria-label="Nearby places">
              {nearby.map((n, i) => (
                <li key={i} className="flex justify-between gap-4" style={{ borderBottom: '1px solid var(--ms-card-line)' }}>
                  <span className="min-w-0 break-words">{n.name}</span>
                  <span className="ms-muted shrink-0">{n.distance}</span>
                </li>
              ))}
            </ul>
          )}
          <Reveal delay={0.2}>
            <ThemedButton href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery)}`} icon={ArrowRight}>
              Open in Google Maps
            </ThemedButton>
          </Reveal>
        </div>

        <Reveal delay={0.15}>
          {/* the map sits slightly muted until it is hovered or focused */}
          <div className="ms-frame ms-map-embed">
            <div>
              <iframe
                title={`Map of ${mapQuery}`}
                width="100%" height="420" style={{ border: 0, display: 'block' }}
                loading="lazy" referrerPolicy="no-referrer-when-downgrade"
                src={`https://www.google.com/maps?q=${encodeURIComponent(mapQuery)}&output=embed`}
              />
            </div>
          </div>
        </Reveal>
      </div>
    </Section>
  );
}
