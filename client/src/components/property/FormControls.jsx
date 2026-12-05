import { Check, Plus } from '../Icons.jsx';

// Tap-friendly inputs for the property form. Every button is type="button":
// choosing something must never submit the form around it.

const same = (a, b) => String(a ?? '') === String(b ?? '');

/** Large tiles for the choices that shape the rest of the form. */
export function ChoiceCards({ label, options, value, onChange, compact = false }) {
  return (
    <div className={`choice-grid ${compact ? 'compact' : ''}`} role="radiogroup" aria-label={label}>
      {options.map(([k, title, Icon, note]) => (
        <button key={k} type="button" role="radio" aria-checked={value === k} className={`choice ${value === k ? 'on' : ''}`} onClick={() => onChange(k)}>
          <span className="choice-ic">{Icon && <Icon />}</span>
          <b>{title}</b>
          {note && <small>{note}</small>}
          <span className="choice-tick" aria-hidden="true"><Check /></span>
        </button>
      ))}
    </div>
  );
}

/** A short list shown as buttons. An optional answer can be tapped off again. */
export function Chips({ label, options, value, onChange, required = false }) {
  return (
    <div className="chipset" role="group" aria-label={label}>
      {options.map((o) => {
        const [k, text] = Array.isArray(o) ? o : [o, o];
        const on = same(value, k);
        return (
          <button key={k} type="button" aria-pressed={on} className={`chipopt ${on ? 'on' : ''}`} onClick={() => onChange(on && !required ? '' : String(k))}>
            {text}
          </button>
        );
      })}
    </div>
  );
}

/** − n + for small counts. Below the minimum is "not given". */
export function Counter({ label, value, onChange, min = 0, max = 10 }) {
  const blank = value === '' || value === null || value === undefined;
  const n = Number(value);
  return (
    <div className="counter" role="group" aria-label={label}>
      <button type="button" disabled={blank} aria-label={`Fewer: ${label}`} onClick={() => onChange(n <= min ? '' : String(n - 1))}>−</button>
      <output aria-live="polite" className={blank ? 'blank' : ''}>{blank ? '–' : n}</output>
      <button type="button" disabled={!blank && n >= max} aria-label={`More: ${label}`} onClick={() => onChange(String(blank ? Math.max(min, 1) : n + 1))}><Plus /></button>
    </div>
  );
}

/** An on/off switch around a real checkbox. */
export function Switch({ checked, onChange, children }) {
  return (
    <label className={`switch ${checked ? 'on' : ''}`}>
      <input type="checkbox" checked={checked} onChange={onChange} />
      <i aria-hidden="true" />
      <span>{children}</span>
    </label>
  );
}

/** A titled block inside a step. */
export function Block({ title, note, icon: Icon, tone = '', children }) {
  return (
    <fieldset className={`form-block ${tone}`}>
      <legend>{Icon && <Icon />} {title}</legend>
      {note && <p className="tiny muted">{note}</p>}
      {children}
    </fieldset>
  );
}
