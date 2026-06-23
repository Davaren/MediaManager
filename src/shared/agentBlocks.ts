import type { AgentToolId } from './agentTools';
import type {
  AssistantDisambiguation,
  AssistantGeneratedMedia,
  AssistantPendingAction,
  PhotoSummary,
  PhotosQueryOptions,
} from './types';

export type AssistantMessageBlock =
  | { type: 'text'; content: string }
  | { type: 'tool_step'; tool: AgentToolId; label: string; summary: string }
  | {
      type: 'photo_strip';
      photos: PhotoSummary[];
      total: number;
      /** Person avatars used as generation references (shown before library photos). */
      referenceAvatars?: { id: string; name: string }[];
    }
  | {
      type: 'search_result';
      filters: Partial<PhotosQueryOptions>;
      count: number;
      summary: string[];
      followUps?: string[];
      countOnly?: boolean;
    }
  | {
      type: 'similar_result';
      anchor: PhotoSummary;
      matches: { photo: PhotoSummary; distance: number }[];
    }
  | { type: 'person_list'; people: { id: string; name: string; photoCount: number }[] }
  | {
      type: 'describe_photo';
      photo: PhotoSummary;
      caption?: string;
      tags?: string[];
      scene?: string[];
      people?: string[];
    }
  | {
      type: 'generated_media';
      media: AssistantGeneratedMedia;
      referencePerson?: { id: string; name: string };
    }
  | { type: 'pending_action'; action: AssistantPendingAction }
  | {
      type: 'pending_generation';
      jobId: string;
      kind: 'image' | 'video';
      prompt?: string;
      subjectPersonName?: string;
      referencePhotoIds?: string[];
      referencePersonAvatar?: { id: string; name?: string };
    }
  | { type: 'disambiguation'; data: AssistantDisambiguation }
  | { type: 'did_you_mean'; personNames: string[] };

export const PHOTO_STRIP_MAX = 6;
