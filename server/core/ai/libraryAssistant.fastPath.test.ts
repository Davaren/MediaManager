import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { routeAssistantIntent } from '../../../src/shared/assistantIntentRouter';
import { inferMediaKindFromMessage } from '../../../src/shared/assistantSearch';
import type { PersonWithStats } from '../../src/shared/types';

const PEOPLE: PersonWithStats[] = [
  { id: 'p1', name: 'Darren', photoCount: 10, faceCount: 1, createdAt: 0 },
  { id: 'p2', name: 'Sarah', photoCount: 5, faceCount: 1, createdAt: 0 },
  { id: 'p3', name: 'Tammara', photoCount: 25, faceCount: 20, createdAt: 0 },
];

describe('routeAssistantIntent', () => {
  it('direct-routes photos of person', () => {
    const routed = routeAssistantIntent({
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
    const routed = routeAssistantIntent({
      message: 'videos of Darren',
      people: PEOPLE,
      locations: [],
    });
    assert.equal(routed.kind, 'direct');
    if (routed.kind !== 'direct') return;
    assert.equal(routed.toolCall.args.kind, 'video');
  });

  it('direct-routes how many as count mode', () => {
    const routed = routeAssistantIntent({
      message: 'how many photos of Sarah',
      people: PEOPLE,
      locations: [],
    });
    assert.equal(routed.kind, 'direct');
    if (routed.kind !== 'direct') return;
    assert.equal(routed.toolCall.args.mode, 'count');
  });

  it('direct-routes list people', () => {
    const routed = routeAssistantIntent({
      message: 'list people',
      people: PEOPLE,
      locations: [],
    });
    assert.equal(routed.kind, 'direct');
    if (routed.kind !== 'direct') return;
    assert.equal(routed.toolCall.tool, 'listLibrary');
  });

  it('routes generate video to generateMedia not search', () => {
    const routed = routeAssistantIntent({
      message: 'generate a video of Darren at the beach',
      people: PEOPLE,
      locations: [],
    });
    assert.equal(routed.kind, 'direct');
    if (routed.kind !== 'direct') return;
    assert.equal(routed.toolCall.tool, 'generateMedia');
  });

  it('switches person on photos-of after prior Darren session', () => {
    const routed = routeAssistantIntent({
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
    const routed = routeAssistantIntent({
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
    const routed = routeAssistantIntent({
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
    const routed = routeAssistantIntent({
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
    const routed = routeAssistantIntent({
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
    const routed = routeAssistantIntent({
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
    const routed = routeAssistantIntent({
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
    const routed = routeAssistantIntent({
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
