interface Props {
  stepCount: number;
  activeIndex: number;
}

export default function WizardSteps({ stepCount, activeIndex }: Props) {
  return (
    <div className="wizard-steps" aria-hidden>
      {Array.from({ length: stepCount }, (_, i) => (
        <div key={i} className={`wizard-step-dot ${i <= activeIndex ? 'done' : ''}`} />
      ))}
    </div>
  );
}
