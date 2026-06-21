/** Route-scoped styles loaded after the shell paints. */
export function loadDeferredStyles(): void {
  void import('../styles/deferred.css');
}

/** People route styles. */
export function loadPeopleRouteStyles(): void {
  void import('../styles/routes/people-route.css');
}

/** Settings route styles. */
export function loadSettingsRouteStyles(): void {
  void import('../styles/routes/settings-route.css');
}

/** Library geo map styles. */
export function loadGeoRouteStyles(): void {
  void import('../styles/routes/geo-route.css');
}

/** Editor and lightbox feature styles. */
export function loadEditorFeatureStyles(): void {
  void import('../styles/features/editor-feature.css');
}

/** Wizard and tool feature styles. */
export function loadWizardFeatureStyles(): void {
  void import('../styles/features/wizard-feature.css');
}

/** Phone browser feature styles. */
export function loadPhoneFeatureStyles(): void {
  void import('../styles/features/phone-feature.css');
}
