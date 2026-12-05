import { timeline } from './lifecycle.js';

export default function Timeline({ verification, microsite, publishing }) {
  return (
    <ol className="timeline" aria-label="Listing progress">
      {timeline(verification, microsite, publishing).map((s) => (
        <li key={s.label} className={s.state} aria-current={s.state === 'now' ? 'step' : undefined}>
          <i aria-hidden="true" /> <span>{s.label}</span>
        </li>
      ))}
    </ol>
  );
}
