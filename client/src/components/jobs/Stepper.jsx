import { Check } from '../Icons.jsx';

/** A short progress strip for the step-by-step forms. `steps` are labels; `current` is the index. */
export default function Stepper({ steps, current, onJump }) {
  return (
    <ol className="job-stepper" aria-label="Progress">
      {steps.map((label, i) => {
        const state = i < current ? 'done' : i === current ? 'on' : '';
        const body = (
          <>
            <span className="job-stepper-dot" aria-hidden="true">{i < current ? <Check /> : i + 1}</span>
            <span className="job-stepper-label">{label}</span>
          </>
        );
        return (
          <li key={label} className={state} aria-current={i === current ? 'step' : undefined}>
            {onJump && i < current ? <button type="button" onClick={() => onJump(i)}>{body}</button> : <span className="job-stepper-item">{body}</span>}
          </li>
        );
      })}
    </ol>
  );
}
