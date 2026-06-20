import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { validateToolArgs, buildOpenAiTools, toolIdFromName } from './registry.js';
import { DEFAULT_AI_SETTINGS } from '../../../../src/shared/types.js';

describe('agent tool registry', () => {
  it('validates queryLibrary args', () => {
    const result = validateToolArgs('queryLibrary', {
      mode: 'browse',
      personNames: ['Sarah'],
      nsfwOnly: true,
    });
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.deepEqual(result.args.personNames, ['Sarah']);
      assert.equal(result.args.nsfwOnly, true);
    }
  });

  it('validates queryLibrary sample mode with count', () => {
    const result = validateToolArgs('queryLibrary', {
      mode: 'sample',
      count: 5,
      personNames: ['Bob'],
    });
    assert.equal(result.ok, true);
  });

  it('preserves excludePersonIds through queryLibrary validation', () => {
    const result = validateToolArgs('queryLibrary', {
      mode: 'browse',
      personIds: ['p1'],
      excludePersonIds: ['p2'],
    });
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.deepEqual(result.args.personIds, ['p1']);
      assert.deepEqual(result.args.excludePersonIds, ['p2']);
    }
  });

  it('validates generateMedia image', () => {
    const result = validateToolArgs('generateMedia', {
      kind: 'image',
      prompt: 'create a picture of a woman on the beach',
    });
    assert.equal(result.ok, true);
  });

  it('rejects generateMedia without prompt', () => {
    const result = validateToolArgs('generateMedia', { kind: 'image' });
    assert.equal(result.ok, false);
  });

  it('coerces string personNames for generateMedia', () => {
    const result = validateToolArgs('generateMedia', {
      kind: 'image',
      prompt: 'running on the beach',
      personNames: 'Tammara',
    });
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.deepEqual(result.args.personNames, ['Tammara']);
    }
  });

  it('coerces singular personName for generateMedia video', () => {
    const result = validateToolArgs('generateMedia', {
      kind: 'video',
      prompt: 'she runs and does a cartwheel',
      personName: 'Tammara',
      referenceGeneratedImage: 'true',
    });
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.deepEqual(result.args.personNames, ['Tammara']);
      assert.equal(result.args.referenceGeneratedImage, true);
    }
  });

  it('builds OpenAI tools for enabled catalog', () => {
    const tools = buildOpenAiTools(DEFAULT_AI_SETTINGS);
    assert.ok(tools.length > 0);
    assert.ok(tools.some((t) => t.function.name === 'queryLibrary'));
  });

  it('maps legacy tool alias', () => {
    assert.equal(toolIdFromName('searchPhotosByDate'), 'queryLibrary');
    assert.equal(toolIdFromName('searchPhotos'), 'queryLibrary');
  });
});
