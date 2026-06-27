import type { PhotoRecord } from '../../src/shared/types';
import { collectDateSearchFields } from '../../src/shared/dateSearchFields';
import { recordSortDateMs } from '../../src/shared/recordSortDate';
import type { SearchFieldTexts } from '../../src/shared/searchIndex';
import { collectPlaceSearchTokens } from './geo/geoStore';
import { getAnalysisStore } from './ai/analysisStore';
import { getFacesStore } from './ai/facesStore';
import { getPeopleStore } from './ai/peopleStore';
import type { getMetadataStore } from './metadata';

type MetadataStore = ReturnType<typeof getMetadataStore>;

export function collectSearchFieldsForRecord(
  record: PhotoRecord,
  metadataStore: MetadataStore,
): SearchFieldTexts {
  const parts: string[] = [];
  if (record.name) parts.push(record.name);
  const metadata = metadataStore.getForSummary(record.id);
  if (metadata?.caption) parts.push(metadata.caption);
  if (metadata?.notes) parts.push(metadata.notes);
  for (const tag of metadata?.tags ?? []) parts.push(tag);

  const analysis = getAnalysisStore().get(record.id);
  for (const tag of analysis?.suggestedTags ?? []) parts.push(tag);
  if (analysis?.ollamaCaption) parts.push(analysis.ollamaCaption);
  for (const tag of analysis?.sceneTags ?? []) parts.push(tag.tag);

  const faces = getFacesStore().getByPhoto(record.id);
  const peopleStore = getPeopleStore();
  for (const face of faces) {
    if (!face.personId) continue;
    const name = peopleStore.get(face.personId)?.name;
    if (name) parts.push(name);
  }

  const dateTakenMs = recordSortDateMs({ ...record, metadata });
  if (dateTakenMs != null) {
    parts.push(...collectDateSearchFields(dateTakenMs));
  }
  parts.push(...collectPlaceSearchTokens(record.id));

  return parts.filter(Boolean);
}
