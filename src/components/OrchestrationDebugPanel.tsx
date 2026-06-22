import { useOrchestrationBypass } from '../orchestration/OrchestrationProvider';
import type { OrchestrationEventGroup } from '../orchestration/bus';
import { ORCHESTRATION_INLINE_BYPASS_SUBSCRIBERS } from '../orchestration/inlineBypass';

function EndpointChip({
  id,
  label,
  description,
  skipped,
  onToggle,
}: {
  id: string;
  label: string;
  description: string;
  skipped: boolean;
  onToggle: (skipped: boolean) => void;
}) {
  return (
    <label className={`orchestration-endpoint-chip${skipped ? ' orchestration-endpoint-chip--skipped' : ''}`}>
      <input type="checkbox" checked={skipped} onChange={(e) => onToggle(e.target.checked)} />
      <span title={description}>
        <strong>{label}</strong>
        <span className="debug-bypass-key">{id}</span>
      </span>
    </label>
  );
}

function EventGroupCard({
  group,
  isPublisherSkipped,
  isSubscriberSkipped,
  setPublisherSkipped,
  setSubscriberSkipped,
  setEventSkipped,
}: {
  group: OrchestrationEventGroup;
  isPublisherSkipped: (id: string) => boolean;
  isSubscriberSkipped: (id: string) => boolean;
  setPublisherSkipped: (id: string, skipped: boolean) => void;
  setSubscriberSkipped: (id: string, skipped: boolean) => void;
  setEventSkipped: (topic: OrchestrationEventGroup['topic'], skipped: boolean) => void;
}) {
  const allPubSkipped = group.publishers.length > 0 && group.publishers.every((p) => isPublisherSkipped(p.id));
  const allSubSkipped = group.subscribers.length > 0 && group.subscribers.every((s) => isSubscriberSkipped(s.id));

  return (
    <div className="settings-card orchestration-event-row">
      <div className="settings-card-header">
        <h3>
          <code>{group.topic}</code>
        </h3>
        <p className="settings-section-desc">
          {group.description}
          {group.ipcChannel ? ` · IPC: ${group.ipcChannel}` : ''}
        </p>
      </div>
      <div className="settings-actions" style={{ marginBottom: '0.75rem' }}>
        <button type="button" className="button-secondary" onClick={() => setEventSkipped(group.topic, true)}>
          Skip all
        </button>
        <button type="button" className="button-secondary" onClick={() => setEventSkipped(group.topic, false)}>
          Enable all
        </button>
      </div>

      {group.publishers.length > 0 && (
        <>
          <p className="settings-section-desc">
            <strong>Publishers</strong>
            {allPubSkipped ? ' (all skipped)' : ''}
          </p>
          <div className="orchestration-endpoint-row">
            {group.publishers.map((pub) => (
              <EndpointChip
                key={pub.id}
                id={pub.id}
                label={pub.label}
                description={pub.description}
                skipped={isPublisherSkipped(pub.id)}
                onToggle={(skipped) => setPublisherSkipped(pub.id, skipped)}
              />
            ))}
          </div>
        </>
      )}

      {group.subscribers.length > 0 && (
        <>
          <p className="settings-section-desc" style={{ marginTop: '0.75rem' }}>
            <strong>Subscribers</strong>
            {allSubSkipped ? ' (all skipped)' : ''}
          </p>
          <div className="orchestration-endpoint-row">
            {group.subscribers.map((sub) => (
              <EndpointChip
                key={`${group.topic}:${sub.id}`}
                id={sub.id}
                label={sub.label}
                description={sub.description}
                skipped={isSubscriberSkipped(sub.id)}
                onToggle={(skipped) => setSubscriberSkipped(sub.id, skipped)}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export default function OrchestrationDebugPanel({ embedded = false }: { embedded?: boolean }) {
  const {
    eventGroups,
    isPublisherSkipped,
    isSubscriberSkipped,
    setPublisherSkipped,
    setSubscriberSkipped,
    setEventSkipped,
  } = useOrchestrationBypass();

  const catalogGroups = eventGroups.filter((g) => g.topic.startsWith('catalog.'));
  const uiGroups = eventGroups.filter((g) => g.topic.startsWith('ui.'));
  const taskGroups = eventGroups.filter((g) => g.topic.startsWith('task.'));

  const body = (
    <>
      <div className="settings-card">
        <p className="settings-section-desc">
          One card per event topic. Checked = skip that publisher or subscriber. Registry-driven
          from <code>src/orchestration/registry.ts</code>.
        </p>
      </div>

      {catalogGroups.length > 0 && (
        <>
          <h4 className="settings-subsection-title">Catalog events</h4>
          {catalogGroups.map((group) => (
            <EventGroupCard
              key={group.topic}
              group={group}
              isPublisherSkipped={isPublisherSkipped}
              isSubscriberSkipped={isSubscriberSkipped}
              setPublisherSkipped={setPublisherSkipped}
              setSubscriberSkipped={setSubscriberSkipped}
              setEventSkipped={setEventSkipped}
            />
          ))}
        </>
      )}

      {uiGroups.length > 0 && (
        <>
          <h4 className="settings-subsection-title">UI demand events</h4>
          {uiGroups.map((group) => (
            <EventGroupCard
              key={group.topic}
              group={group}
              isPublisherSkipped={isPublisherSkipped}
              isSubscriberSkipped={isSubscriberSkipped}
              setPublisherSkipped={setPublisherSkipped}
              setSubscriberSkipped={setSubscriberSkipped}
              setEventSkipped={setEventSkipped}
            />
          ))}
        </>
      )}

      {taskGroups.length > 0 && (
        <>
          <h4 className="settings-subsection-title">Task progress (UI only)</h4>
          {taskGroups.map((group) => (
            <EventGroupCard
              key={group.topic}
              group={group}
              isPublisherSkipped={isPublisherSkipped}
              isSubscriberSkipped={isSubscriberSkipped}
              setPublisherSkipped={setPublisherSkipped}
              setSubscriberSkipped={setSubscriberSkipped}
              setEventSkipped={setEventSkipped}
            />
          ))}
        </>
      )}

      {ORCHESTRATION_INLINE_BYPASS_SUBSCRIBERS.length > 0 && (
        <>
          <h4 className="settings-subsection-title">Inline grid bypasses</h4>
          <div className="settings-card orchestration-event-row">
            <p className="settings-section-desc">
              Checked in the patchable grid store directly (no bus subscriber).
            </p>
            <div className="orchestration-endpoint-row">
              {ORCHESTRATION_INLINE_BYPASS_SUBSCRIBERS.map((entry) => (
                <EndpointChip
                  key={entry.id}
                  id={entry.id}
                  label={entry.label}
                  description={entry.description}
                  skipped={isSubscriberSkipped(entry.id)}
                  onToggle={(skipped) => setSubscriberSkipped(entry.id, skipped)}
                />
              ))}
            </div>
          </div>
        </>
      )}
    </>
  );

  if (embedded) return body;

  return (
    <section className="settings-section" aria-label="Orchestration events">
      {body}
    </section>
  );
}
