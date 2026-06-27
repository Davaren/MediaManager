import { APP_LAYERS, FEATURE_MODULES } from '../../../../shared/moduleLayout';

export default function ModuleLayoutOverview() {
  return (
    <>
      <div className="settings-card">
        <p className="settings-section-desc">
          Single-repo layout: <strong>shared</strong> types and API contract, <strong>kernel</strong>{' '}
          cross-feature runtime, <strong>modules</strong> for vertical features, <strong>shell</strong>{' '}
          for bootstrap and composition. Import via <code>@shared/*</code>, <code>@kernel/*</code>,{' '}
          <code>@modules/*</code>, and <code>@shell/*</code>. See <code>docs/MODULES.md</code>.
        </p>
      </div>

      <h4 className="settings-subsection-title">Layers</h4>
      <div className="debug-layout-table-wrap settings-card">
        <table className="debug-layout-table">
          <thead>
            <tr>
              <th scope="col">Layer</th>
              <th scope="col">Path</th>
              <th scope="col">Role</th>
            </tr>
          </thead>
          <tbody>
            {APP_LAYERS.map((layer) => (
              <tr key={layer.id}>
                <td>
                  <strong>{layer.label}</strong>
                  {layer.alias ? (
                    <div className="debug-bypass-key">{layer.alias}</div>
                  ) : null}
                </td>
                <td>
                  <code>{layer.path}</code>
                </td>
                <td className="settings-section-desc">{layer.role}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h4 className="settings-subsection-title">Feature modules</h4>
      <div className="debug-layout-table-wrap settings-card">
        <table className="debug-layout-table">
          <thead>
            <tr>
              <th scope="col">Module</th>
              <th scope="col">Client</th>
              <th scope="col">Server routes</th>
              <th scope="col">Role</th>
            </tr>
          </thead>
          <tbody>
            {FEATURE_MODULES.map((mod) => (
              <tr key={mod.id}>
                <td>
                  <span className="debug-module-pill">{mod.label}</span>
                  <div className="debug-bypass-key">@modules/{mod.id}</div>
                </td>
                <td>
                  <code>{mod.clientPath}</code>
                </td>
                <td>
                  {mod.serverRoutes ? <code>{mod.serverRoutes}</code> : '—'}
                </td>
                <td className="settings-section-desc">{mod.role}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
