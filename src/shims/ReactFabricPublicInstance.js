export function getInternalInstanceHandleFromPublicInstance(ref) {
  return ref?._internalInstanceHandle ?? null;
}
