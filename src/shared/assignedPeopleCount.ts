export interface FacePersonRef {
  personId?: string | null;
}

/** Distinct assigned person IDs on a photo (unassigned background faces do not count). */
export function assignedPeopleCount(faces: FacePersonRef[]): number {
  const ids = new Set<string>();
  for (const face of faces) {
    if (face.personId) ids.add(face.personId);
  }
  return ids.size;
}

export function photoHasAssignedPeopleCount(faces: FacePersonRef[], count: number): boolean {
  return assignedPeopleCount(faces) === count;
}

/** True when the named person is assigned and no other person is assigned. */
export function isSoloAssignedPerson(faces: FacePersonRef[], personId: string): boolean {
  if (!faces.some((f) => f.personId === personId)) return false;
  return !faces.some((f) => f.personId && f.personId !== personId);
}

/** True when exactly one face was detected and it belongs to personId. */
export function isOnlyDetectedFaceForPerson(
  faces: FacePersonRef[],
  personId: string,
): boolean {
  return faces.length === 1 && faces[0]?.personId === personId;
}
