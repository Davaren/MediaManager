import type { OrchestrationBus } from '../bus';
import type { OrchestrationTopic, TopicPayload } from '../topics';

export function publishOrchestrationEvent<T extends OrchestrationTopic>(
  bus: OrchestrationBus,
  topic: T,
  payload: TopicPayload<T>,
  publisherId: string,
): void {
  bus.publish(topic, payload, { publisherId });
}

export function publishSelectionChanged(
  bus: OrchestrationBus,
  payload: TopicPayload<'ui.selectionChanged'>,
): void {
  publishOrchestrationEvent(bus, 'ui.selectionChanged', payload, 'client.selectionChanged');
}

export function publishPreviewFocusChanged(
  bus: OrchestrationBus,
  payload: TopicPayload<'ui.previewFocusChanged'>,
): void {
  publishOrchestrationEvent(bus, 'ui.previewFocusChanged', payload, 'client.previewFocusChanged');
}

export function publishGridViewportChanged(
  bus: OrchestrationBus,
  payload: TopicPayload<'ui.gridViewportChanged'>,
): void {
  publishOrchestrationEvent(bus, 'ui.gridViewportChanged', payload, 'client.gridViewportChanged');
}

export function publishGridItemsLoaded(
  bus: OrchestrationBus,
  payload: TopicPayload<'ui.gridItemsLoaded'>,
): void {
  publishOrchestrationEvent(bus, 'ui.gridItemsLoaded', payload, 'client.gridItemsLoaded');
}

export function publishLightboxFocusChanged(
  bus: OrchestrationBus,
  payload: TopicPayload<'ui.lightboxFocusChanged'>,
): void {
  publishOrchestrationEvent(bus, 'ui.lightboxFocusChanged', payload, 'client.lightboxFocusChanged');
}

export function publishSourceScanCompleted(
  bus: OrchestrationBus,
  payload: TopicPayload<'ui.sourceScanCompleted'> = {},
): void {
  publishOrchestrationEvent(bus, 'ui.sourceScanCompleted', payload, 'client.sourceScanCompleted');
}

export function publishCatalogRequestSync(
  bus: OrchestrationBus,
  payload: TopicPayload<'catalog.requestSync'>,
): void {
  publishOrchestrationEvent(bus, 'catalog.requestSync', payload, 'client.requestSync');
}

export function publishPeopleMutated(
  bus: OrchestrationBus,
  payload: TopicPayload<'catalog.peopleMutated'>,
): void {
  publishOrchestrationEvent(bus, 'catalog.peopleMutated', payload, 'client.peopleMutated');
}

export function publishPhotoMetadataSaved(
  bus: OrchestrationBus,
  payload: TopicPayload<'ui.photoMetadataSaved'>,
): void {
  publishOrchestrationEvent(bus, 'ui.photoMetadataSaved', payload, 'client.photoMetadataSaved');
}

export function publishPreviewDetailsRequested(
  bus: OrchestrationBus,
  payload: TopicPayload<'ui.previewDetailsRequested'>,
): void {
  publishOrchestrationEvent(bus, 'ui.previewDetailsRequested', payload, 'client.previewDetailsRequested');
}

export function publishEditorSaved(
  bus: OrchestrationBus,
  payload: TopicPayload<'ui.editorSaved'>,
): void {
  publishOrchestrationEvent(bus, 'ui.editorSaved', payload, 'client.editorSaved');
}

export function publishEditorClosed(
  bus: OrchestrationBus,
  payload: TopicPayload<'ui.editorClosed'>,
): void {
  publishOrchestrationEvent(bus, 'ui.editorClosed', payload, 'client.editorClosed');
}

export function publishTaskCompleted(
  bus: OrchestrationBus,
  payload: TopicPayload<'task.completed'>,
): void {
  publishOrchestrationEvent(bus, 'task.completed', payload, 'internal.taskCompleted');
}
