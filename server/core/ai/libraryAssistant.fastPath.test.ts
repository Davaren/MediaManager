import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { routeAssistantNl } from '@modules/assistant/nl';
import { inferMediaKindFromMessage } from '../../../src/shared/assistantSearch';
import type { PersonWithStats } from '../../../src/shared/types';

const PEOPLE: PersonWithStats[] = [
  { id: 'p1', name: 'Darren', photoCount: 10, faceCount: 1, createdAt: 0 },
  { id: 'p2', name: 'Sarah', photoCount: 5, faceCount: 1, createdAt: 0 },
  { id: 'p3', name: 'Tammara', photoCount: 25, faceCount: 20, createdAt: 0 },
];

describe('routeAssistantNl fast path parity', () => {
  it('direct-routes photos of person', () => {
    const routed = routeAssistantNl({
      message: 'photos of Darren',
      people: PEOPLE,
      locations: [],
    });
    assert.equal(routed.kind, 'direct');
    if (routed.kind !== 'direct') return;
    assert.equal(routed.toolCall.tool, 'queryLibrary');
    assert.equal(routed.toolCall.args.mode, 'browse');
  });

  it('direct-routes videos of person with video kind', () => {
    const routed = routeAssistantNl({
      message: 'videos of Darren',
      people: PEOPLE,
      locations: [],
    });
    assert.equal(routed.kind, 'direct');
    if (routed.kind !== 'direct') return;
    assert.equal(routed.toolCall.args.kind, 'video');
  });

  it('direct-routes how many as count mode', () => {
    const routed = routeAssistantNl({
      message: 'how many photos of Sarah',
      people: PEOPLE,
      locations: [],
    });
    assert.equal(routed.kind, 'direct');
    if (routed.kind !== 'direct') return;
    assert.equal(routed.toolCall.args.mode, 'count');
  });

  it('direct-routes list people', () => {
    const routed = routeAssistantNl({
      message: 'list people',
      people: PEOPLE,
      locations: [],
    });
    assert.equal(routed.kind, 'direct');
    if (routed.kind !== 'direct') return;
    assert.equal(routed.toolCall.tool, 'listLibrary');
  });

  it('routes generate video to generateMedia not search', () => {
    const routed = routeAssistantNl({
      message: 'generate a video of Darren at the beach',
      people: PEOPLE,
      locations: [],
    });
    assert.equal(routed.kind, 'direct');
    if (routed.kind !== 'direct') return;
    assert.equal(routed.toolCall.tool, 'generateMedia');
  });

  it('switches person on photos-of after prior Darren session', () => {
    const routed = routeAssistantNl({
      message: 'photos of Tammara',
      people: PEOPLE,
      locations: [],
      session: {
        lastSearchFilters: { personIds: ['p1'] },
        lastUserIntent: 'photos of Darren',
      },
    });
    assert.equal(routed.kind, 'direct');
    if (routed.kind !== 'direct') return;
    assert.deepEqual(routed.toolCall.args.personIds, ['p3']);
  });

  it('returns disambiguation session route for ambiguous person name', () => {
    const people = [
      { id: 'c1', name: 'Chris One', photoCount: 5, faceCount: 4, createdAt: 0 },
      { id: 'c2', name: 'Chris Two', photoCount: 5, faceCount: 4, createdAt: 0 },
    ];
    const routed = routeAssistantNl({
      message: 'photos of Chris',
      people,
      locations: [],
    });
    assert.equal(routed.kind, 'session');
    if (routed.kind !== 'session') return;
    assert.match(routed.response.reply, /Which "Chris" did you mean/);
    assert.equal(routed.response.disambiguation?.options.length, 2);
  });

  it('direct-routes full name when stored as first name only', () => {
    const routed = routeAssistantNl({
      message: 'photos of Darren Downtain',
      people: PEOPLE,
      locations: [],
    });
    assert.equal(routed.kind, 'direct');
    if (routed.kind !== 'direct') return;
    assert.deepEqual(routed.toolCall.args.personIds, ['p1']);
    assert.equal(routed.toolCall.args.search, undefined);
  });

  it('direct-routes person or person with personMatch any', () => {
    const routed = routeAssistantNl({
      message: 'photos of Darren or Tammara',
      people: PEOPLE,
      locations: [],
    });
    assert.equal(routed.kind, 'direct');
    if (routed.kind !== 'direct') return;
    assert.deepEqual(routed.toolCall.args.personIds, ['p1', 'p3']);
    assert.equal(routed.toolCall.args.personMatch, 'any');
    assert.equal(routed.toolCall.args.tags, undefined);
  });

  it('direct-routes bare darren or tammara', () => {
    const routed = routeAssistantNl({
      message: 'darren or tammara',
      people: PEOPLE,
      locations: [],
    });
    assert.equal(routed.kind, 'direct');
    if (routed.kind !== 'direct') return;
    assert.deepEqual(routed.toolCall.args.personIds, ['p1', 'p3']);
    assert.equal(routed.toolCall.args.personMatch, 'any');
  });

  it('direct-routes darren without tammara', () => {
    const routed = routeAssistantNl({
      message: 'photos of Darren without Tammara',
      people: PEOPLE,
      locations: [],
    });
    assert.equal(routed.kind, 'direct');
    if (routed.kind !== 'direct') return;
    assert.deepEqual(routed.toolCall.args.personIds, ['p1']);
    assert.deepEqual(routed.toolCall.args.excludePersonIds, ['p3']);
  });

  it('direct-routes darren not tammara', () => {
    const routed = routeAssistantNl({
      message: 'darren not tammara',
      people: PEOPLE,
      locations: [],
    });
    assert.equal(routed.kind, 'direct');
    if (routed.kind !== 'direct') return;
    assert.deepEqual(routed.toolCall.args.personIds, ['p1']);
    assert.deepEqual(routed.toolCall.args.excludePersonIds, ['p3']);
  });

  it('blocks image generation when too many photos selected for person context', () => {
    const routed = routeAssistantNl({
      message: 'create a picture of Darren at the beach',
      people: PEOPLE,
      locations: [],
      context: {
        screen: 'library',
        screenLabel: 'Library',
        personId: 'p1',
        personName: 'Darren',
        selectedPhotoIds: ['a', 'b', 'c', 'd', 'e', 'f', 'g'],
      },
    });
    assert.equal(routed.kind, 'session');
    if (routed.kind !== 'session') return;
    assert.match(routed.response.reply, /at most 6/);
  });

  it('direct-routes scan for duplicates with location scope', () => {
    const routed = routeAssistantNl({
      message: 'scan for duplicates',
      people: PEOPLE,
      locations: [{ id: 'loc1', path: '/a', label: 'Folder A' }],
      context: {
        screen: 'library',
        screenLabel: 'Library',
        locationId: 'loc1',
        locationLabel: 'Folder A',
      },
      scopeLocationIds: ['loc1'],
    });
    assert.equal(routed.kind, 'direct');
    if (routed.kind !== 'direct') return;
    assert.equal(routed.toolCall.tool, 'libraryAction');
    assert.equal(routed.toolCall.args.action, 'scanDuplicates');
  });

  it('session hint when scan duplicates without scope', () => {
    const routed = routeAssistantNl({
      message: 'scan for duplicates',
      people: PEOPLE,
      locations: [],
    });
    assert.equal(routed.kind, 'session');
    if (routed.kind !== 'session') return;
    assert.match(routed.response.reply, /folder|location/i);
  });

  it('queryLibrary for find duplicate photos of person', () => {
    const routed = routeAssistantNl({
      message: 'find duplicate photos of Darren',
      people: PEOPLE,
      locations: [],
    });
    assert.equal(routed.kind, 'direct');
    if (routed.kind !== 'direct') return;
    assert.equal(routed.toolCall.tool, 'queryLibrary');
  });

  it('describeMedia for whats in this photo with focus', () => {
    const routed = routeAssistantNl({
      message: "what's in this photo",
      people: PEOPLE,
      locations: [],
      context: {
        screen: 'lightbox',
        screenLabel: 'Lightbox',
        focusPhotoId: 'photo-1',
      },
    });
    assert.equal(routed.kind, 'direct');
    if (routed.kind !== 'direct') return;
    assert.equal(routed.toolCall.tool, 'describeMedia');
  });

  it('llm for compound organize and duplicates', () => {
    const routed = routeAssistantNl({
      message: 'organize and find duplicates',
      people: PEOPLE,
      locations: [],
    });
    assert.equal(routed.kind, 'llm');
  });

  it('llm for why question', () => {
    const routed = routeAssistantNl({
      message: 'why are there so many photos of Darren?',
      people: PEOPLE,
      locations: [],
    });
    assert.equal(routed.kind, 'llm');
  });

  it('session for repair corrupt jpegs', () => {
    const routed = routeAssistantNl({
      message: 'repair corrupt jpegs',
      people: PEOPLE,
      locations: [],
    });
    assert.equal(routed.kind, 'session');
    if (routed.kind !== 'session') return;
    assert.match(routed.response.reply, /Repair photos/i);
  });

  it('generateMedia for edit photo to look like anime', () => {
    const routed = routeAssistantNl({
      message: 'edit this photo to look like anime',
      people: PEOPLE,
      locations: [],
      context: {
        screen: 'lightbox',
        screenLabel: 'Lightbox',
        focusPhotoId: 'photo-1',
      },
    });
    assert.equal(routed.kind, 'direct');
    if (routed.kind !== 'direct') return;
    assert.equal(routed.toolCall.tool, 'generateMedia');
  });

  it('undo route kind', () => {
    const routed = routeAssistantNl({
      message: 'undo',
      people: PEOPLE,
      locations: [],
    });
    assert.equal(routed.kind, 'undo');
  });

  it('clear route kind', () => {
    const routed = routeAssistantNl({
      message: 'clear search',
      people: PEOPLE,
      locations: [],
    });
    assert.equal(routed.kind, 'clear');
  });
});

describe('inferMediaKindFromMessage', () => {
  it('infers video from videos of X', () => {
    assert.equal(inferMediaKindFromMessage('videos of Darren'), 'video');
  });

  it('infers audio from music from year', () => {
    assert.equal(inferMediaKindFromMessage('music from 2002'), 'audio');
  });

  it('infers photo from photos of X', () => {
    assert.equal(inferMediaKindFromMessage('photos of Darren'), 'photo');
  });
});
