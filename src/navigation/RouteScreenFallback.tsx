export default function RouteScreenFallback() {
  return (
    <div className="route-screen-fallback" role="status" aria-live="polite">
      <div className="view-loading-spinner route-screen-fallback-spinner" aria-hidden />
    </div>
  );
}
