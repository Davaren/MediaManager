export default function ViewLoading() {
  return (
    <div className="view-loading" role="status" aria-live="polite">
      <div className="view-loading-spinner" aria-hidden />
      <span>Loading…</span>
    </div>
  );
}
