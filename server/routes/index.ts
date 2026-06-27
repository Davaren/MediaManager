/**
 * HTTP route handlers — assembled from domain route modules.
 */
export type { HttpHandlerContext, HttpRouteHandler } from './types';
export { sendClientSettings } from './shared';
export { createEditorHttpHandlers } from './editor';
export { createPhoneHttpHandlers } from './phone';
export { createPeopleHttpHandlers } from './people';
export { createAssistantHttpHandlers } from './assistant';
export { createSettingsHttpHandlers } from './settings';
export { createToolsHttpHandlers } from './tools';
export { createLocationsHttpHandlers } from './locations';
export { createPhotosHttpHandlers } from './photos';
export { createGeoHttpHandlers } from './geo';
export { createAiHttpHandlers } from './ai';
export { createCustomHttpHandlers } from './custom';
export { createManifestHttpHandlers, dispatchManifestRoute } from './manifest';
export { handleHttpOnlyRoute, handleMediaRoute } from './media';
