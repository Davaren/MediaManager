import { describe, expect, it } from 'vitest';
import { assignedPeopleCount, isSoloAssignedPerson } from './assignedPeopleCount';

describe('assignedPeopleCount', () => {
  it('counts distinct assigned person ids', () => {
    expect(
      assignedPeopleCount([
        { personId: 'a' },
        { personId: 'a' },
        { personId: 'b' },
        { personId: null },
      ]),
    ).toBe(2);
  });

  it('detects solo assigned person', () => {
    const faces = [{ personId: 'a' }, { personId: null }];
    expect(isSoloAssignedPerson(faces, 'a')).toBe(true);
    expect(isSoloAssignedPerson([{ personId: 'a' }, { personId: 'b' }], 'a')).toBe(false);
  });
});
