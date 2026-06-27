/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PersonPicker from './PersonPicker';
import type { PersonWithStats } from '../../../shared/types';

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
    const input = screen.getByPlaceholderText('Search or add a person…');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'bob' } });
    expect(screen.getByText('Bob Baker')).toBeTruthy();
    expect(screen.queryByText('Alice Adams')).toBeNull();
  });

  it('selects a filtered person on mouse down without losing the click', () => {
    const onSelect = vi.fn();
    const { container } = render(<PersonPicker people={people} onSelect={onSelect} />);
    const picker = container.querySelector('.person-picker')!;
    const input = within(picker).getByPlaceholderText('Search or add a person…');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'bob' } });
    fireEvent.mouseDown(within(picker).getByText('Bob Baker'));
    expect(onSelect).toHaveBeenCalledWith(people[1]);
  });

  it('selects the highlighted person on Enter', () => {
    const onSelect = vi.fn();
    const { container } = render(<PersonPicker people={people} onSelect={onSelect} />);
    const picker = container.querySelector('.person-picker')!;
    const search = within(picker).getByPlaceholderText('Search or add a person…');
    fireEvent.focus(search);
    fireEvent.change(search, { target: { value: 'alice' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(onSelect).toHaveBeenCalledWith(people[0]);
  });

  it('offers to create a new person when no match exists', () => {
    const onCreateNew = vi.fn();
    render(
      <PersonPicker people={people} onSelect={() => undefined} onCreateNew={onCreateNew} />,
    );
    const search = screen.getByPlaceholderText('Search or add a person…');
    fireEvent.focus(search);
    fireEvent.change(search, { target: { value: 'Charlie Chen' } });
    expect(screen.getByText(/Add/)).toBeTruthy();
    expect(screen.getByText('Charlie Chen')).toBeTruthy();
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(onCreateNew).toHaveBeenCalledWith('Charlie Chen');
  });

  it('does not reset query when suggestedId changes after user types', () => {
    const { rerender } = render(
      <PersonPicker
        people={people}
        resetKey="face-1"
        suggestedId={undefined}
        onSelect={() => undefined}
      />,
    );
    const search = screen.getByPlaceholderText('Search or add a person…');
    fireEvent.change(search, { target: { value: 'custom' } });
    rerender(
      <PersonPicker
        people={people}
        resetKey="face-1"
        suggestedId="p1"
        onSelect={() => undefined}
      />,
    );
    expect((search as HTMLInputElement).value).toBe('custom');
  });

  it('resets query when resetKey changes', () => {
    const { rerender } = render(
      <PersonPicker
        people={people}
        resetKey="face-1"
        initialQuery=""
        onSelect={() => undefined}
      />,
    );
    const search = screen.getByPlaceholderText('Search or add a person…');
    fireEvent.change(search, { target: { value: 'typed' } });
    rerender(
      <PersonPicker
        people={people}
        resetKey="face-2"
        initialQuery="Alice Adams"
        onSelect={() => undefined}
      />,
    );
    expect((search as HTMLInputElement).value).toBe('Alice Adams');
  });

  it('shows rename option when renaming an existing person', () => {
    const onRename = vi.fn();
    render(
      <PersonPicker
        people={people}
        onSelect={() => undefined}
        onCreateNew={() => undefined}
        onRename={onRename}
        renameFromName="Alice Adams"
      />,
    );
    const search = screen.getByPlaceholderText('Search or add a person…');
    fireEvent.focus(search);
    fireEvent.change(search, { target: { value: 'Alice A.' } });
    fireEvent.mouseDown(screen.getByText(/Rename/));
    expect(onRename).toHaveBeenCalledWith('Alice A.');
  });
});
