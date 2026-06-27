import type { ApiRouteDefinition } from '../../src/shared/routes';
import { createAiHttpHandlers } from './ai';
import { createAssistantHttpHandlers } from './assistant';
import { createEditorHttpHandlers } from './editor';
import { createGeoHttpHandlers } from './geo';
import { createLocationsHttpHandlers } from './locations';
import { createPeopleHttpHandlers } from './people';
import { createPhotosHttpHandlers } from './photos';
import { createPhoneHttpHandlers } from './phone';
import { createSettingsHttpHandlers } from './settings';
import { createToolsHttpHandlers } from './tools';
import { createStartupHttpHandlers } from './startup';
import type { HttpHandlerContext, HttpRouteHandler } from './types';

export function createManifestHttpHandlers(): Record<string, HttpRouteHandler> {
  return {
    ...createPhoneHttpHandlers(),
    ...createPeopleHttpHandlers(),
    ...createAssistantHttpHandlers(),
    ...createEditorHttpHandlers(),
    ...createSettingsHttpHandlers(),
    ...createToolsHttpHandlers(),
    ...createLocationsHttpHandlers(),
    ...createPhotosHttpHandlers(),
    ...createGeoHttpHandlers(),
    ...createAiHttpHandlers(),
    ...createStartupHttpHandlers(),
  };
}

export async function dispatchManifestRoute(
  route: ApiRouteDefinition,
  context: HttpHandlerContext,
  manifestHandlers: Record<string, HttpRouteHandler>,
  customHandlers: Record<string, HttpRouteHandler>,
): Promise<boolean> {
  const handler = manifestHandlers[route.name] ?? customHandlers[route.name];
  if (!handler) return false;
  await handler(context);
  return true;
}
