import { Bed, Bath, Ruler, Sofa, Compass, Stairs, Clock, Grid, Building, Layers } from '../../../components/Icons.jsx';
import Section, { SectionHeading } from '../Section.jsx';
import Card from '../Card.jsx';
import { Reveal, Stagger, StaggerItem } from '../motion.jsx';
import { shownDetails } from '../../builder/details.js';
import * as format from '../../../utils/format.js';

const ICONS = {
  bedrooms: Bed, bathrooms: Bath, built_up_area: Ruler, furnishing: Sofa, facing: Compass, floor: Stairs,
  possession: Clock, configuration: Grid, total_units: Building, towers: Layers, area_range: Ruler,
};

export default function Overview({ anchorId = 'ms-overview', property: p, data = {}, settings = {} }) {
  const tone = settings.tone || 'light';
  const isProject = p.entity_type === 'project';
  // the lister's own wording when given, otherwise the listing's description
  const content = String(data.content || '').trim() || p.description;
  const details = shownDetails(p, data.details, data.detailValues, format);
  const facts = details.filter((x) => x.kind === 'card');
  const specs = details.filter((x) => x.kind === 'row');

  return (
    <Section id={anchorId} tone={tone}>
      <div className="grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
        {/* the story stays in view on the left while the facts scroll past */}
        <div className="flex flex-col gap-6 lg:sticky lg:top-28 lg:self-start">
          <SectionHeading eyebrow={isProject ? 'The project' : 'The property'} title={data.heading || (isProject ? 'Project Overview' : 'Property Overview')} />
          {content && (
            <Reveal delay={0.1}><p className="ms-lead whitespace-pre-line break-words">{content}</p></Reveal>
          )}
        </div>

        <div className="flex flex-col gap-8">
          {facts.length > 0 && (
            <Stagger key={facts.map((f) => f.key).join()} className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
              {facts.map((f) => {
                const Icon = ICONS[f.key] || Grid;
                return (
                <Card key={f.key} className="flex flex-col gap-4 p-4 sm:p-5">
                  <span className="ms-icon"><Icon /></span>
                  <div>
                    <div className="ms-display break-words text-lg font-semibold leading-tight sm:text-xl">{f.value}</div>
                    <div className="ms-muted mt-1 text-xs font-medium uppercase tracking-[0.14em]">{f.label}</div>
                  </div>
                </Card>
                );
              })}
            </Stagger>
          )}

          {specs.length > 0 && (
            <Stagger key={specs.map((x) => x.key).join()} as="dl" className="grid grid-cols-1 gap-x-10 sm:grid-cols-2" style={{ margin: 0 }}>
              {specs.map((x) => (
                <StaggerItem key={x.key} className="flex items-baseline justify-between gap-4 py-3.5 text-sm" style={{ borderBottom: '1px solid var(--ms-card-line)' }}>
                  <dt className="ms-muted">{x.label}</dt>
                  <dd className="min-w-0 break-words text-right font-semibold" style={{ margin: 0 }}>{x.value}</dd>
                </StaggerItem>
              ))}
            </Stagger>
          )}
        </div>
      </div>
    </Section>
  );
}
