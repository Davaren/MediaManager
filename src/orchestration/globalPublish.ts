import type { OrchestrationTopic, TopicPayload } from './topics';

type PublishFn = <T extends OrchestrationTopic>(
  topic: T,
  payload: TopicPayload<T>,
  publisherId?: string,
) => void;

let globalPublish: PublishFn | null = null;

export function setGlobalOrchestrationPublish(publish: PublishFn | null): void {
  globalPublish = publish;
}

export function getGlobalOrchestrationPublish(): PublishFn | null {
  return globalPublish;
}
