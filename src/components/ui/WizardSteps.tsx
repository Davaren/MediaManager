interface Props {
  stepCount: number;
  activeIndex: number;
}

export default function WizardSteps({ stepCount, activeIndex }: Props) {
  return (
    <div
      className="wizard-steps"
      role="progressbar"
      aria-label={`Step ${activeIndex + 1} of ${stepCount}`}
      aria-valuemin={1}
      aria-valuemax={stepCount}
      aria-valuenow={activeIndex + 1}
    >
      {Array.from({ length: stepCount }, (_, i) => (
        <div key={i} className={`wizard-step-dot ${i <= activeIndex ? 'done' : ''}`} aria-hidden />
      ))}
    </div>
  );
}
