/** Photo path resolver for portrait avatar generation (configured at app startup). */

export interface PersonAvatarPhotoSource {
  sourcePath: string;
  photoId: string;
}

export type PersonAvatarPhotoResolver = (
  photoId: string,
) => Promise<PersonAvatarPhotoSource | null>;

let resolver: PersonAvatarPhotoResolver | null = null;

export function setPersonAvatarPhotoResolver(next: PersonAvatarPhotoResolver | null): void {
  resolver = next;
}

export function getPersonAvatarPhotoResolver(): PersonAvatarPhotoResolver | null {
  return resolver;
}

export async function resolvePersonAvatarPhotoSource(
  photoId: string,
): Promise<PersonAvatarPhotoSource | null> {
  if (!resolver) return null;
  return resolver(photoId);
}
