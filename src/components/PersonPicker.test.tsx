/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PersonPicker from './PersonPicker';
import type { PersonWithStats } from '../shared/types';

const people: PersonWithStats[] = [
  {
    id: 'p1',
    name: 'Alice Adams',
    photoCount: 3,
    faceCount: 4,
    createdAt: 1,
    thumbnailFaceId: 'f1',
  },
  {
    id: 'p2',
    name: 'Bob Baker',
    photoCount: 2,
    faceCount: 2,
    createdAt: 2,
    thumbnailFaceId: 'f2',
  },
];

describe('PersonPicker', () => {
  afterEach(() => cleanup());

  it('filters people by search query', () => {
    render(<PersonPicker people={people} onSelect={() => undefined} />);
    fireEvent.change(screen.getByPlaceholderText('Search people…'), { target: { value: 'bob' } });
    expect(screen.getByText('Bob Baker')).toBeTruthy();
    expect(screen.queryByText('Alice Adams')).toBeNull();
  });

  it('selects a filtered person on mouse down without losing the click', () => {
    const onSelect = vi.fn();
    const { container } = render(<PersonPicker people={people} onSelect={onSelect} />);
    const picker = container.querySelector('.person-picker')!;
    fireEvent.change(within(picker).getByPlaceholderText('Search people…'), {
      target: { value: 'bob' },
    });
    fireEvent.mouseDown(within(picker).getByText('Bob Baker'));
    expect(onSelect).toHaveBeenCalledWith(people[1]);
  });

  it('selects the highlighted person on Enter', () => {
    const onSelect = vi.fn();
    const { container } = render(<PersonPicker people={people} onSelect={onSelect} />);
    const picker = container.querySelector('.person-picker')!;
    const search = within(picker).getByPlaceholderText('Search people…');
    fireEvent.change(search, { target: { value: 'alice' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(onSelect).toHaveBeenCalledWith(people[0]);
  });
});
