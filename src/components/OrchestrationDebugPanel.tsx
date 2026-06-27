import {
  moduleOwnerLabel,
  orchestrationSubscriberOwner,
  type ModuleOwnerId,
} from '../shared/moduleLayout';
import { useOrchestrationBypass } from '../orchestration/OrchestrationProvider';
import type { OrchestrationEventGroup } from '../orchestration/bus';
import { ORCHESTRATION_INLINE_BYPASS_SUBSCRIBERS } from '../orchestration/inlineBypass';

function EndpointChip({
  id,
  label,
  description,
  owner,
  skipped,
  onToggle,
}: {
  id: string;
  label: string;
  description: string;
  owner?: ModuleOwnerId;
  skipped: boolean;
  onToggle: (skipped: boolean) => void;
}) {
  const ownerLabel = owner ? moduleOwnerLabel(owner) : null;
  return (
    <label className={`orchestration-endpoint-chip${skipped ? ' orchestration-endpoint-chip--skipped' : ''}`}>
      <input type="checkbox" checked={skipped} onChange={(e) => onToggle(e.target.checked)} />
      <span title={description}>
        <span className="orchestration-endpoint-chip-title">
          <strong>{label}</strong>
          {ownerLabel ? <span className="debug-module-pill">{ownerLabel}</span> : null}
        </span>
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
                owner={pub.source === 'ipc' ? 'server' : pub.source === 'client' ? 'shell' : 'orchestration'}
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
                owner={orchestrationSubscriberOwner(sub.id)}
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
          One card per event topic. Checked = skip that publisher or subscriber. Registry in{' '}
          <code>src/orchestration/registry.ts</code>; module-owned subscribers in{' '}
          <code>src/modules/&lt;name&gt;/orchestration/busSubscribers.ts</code>. Pills show
          the owning module or layer.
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
          <h4 className="settings-subsection-title">Kernel grid bypasses</h4>
          <div className="settings-card orchestration-event-row">
            <p className="settings-section-desc">
              Checked in <code>@kernel/library-grid</code> directly (no bus subscriber).
            </p>
            <div className="orchestration-endpoint-row">
              {ORCHESTRATION_INLINE_BYPASS_SUBSCRIBERS.map((entry) => (
                <EndpointChip
                  key={entry.id}
                  id={entry.id}
                  label={entry.label}
                  description={entry.description}
                  owner={orchestrationSubscriberOwner(entry.id)}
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
