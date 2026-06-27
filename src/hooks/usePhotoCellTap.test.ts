import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePhotoCellTap } from './usePhotoCellTap';

describe('usePhotoCellTap', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('delays plain desktop clicks so double-click can cancel them', () => {
    const onSingle = vi.fn();
    const onDouble = vi.fn();
    const { result } = renderHook(() => usePhotoCellTap(false));

    act(() => {
      result.current.handleClick('photo-a', {}, { onSingle, onDouble });
    });

    expect(onSingle).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(250);
    });

    expect(onSingle).toHaveBeenCalledTimes(1);
    expect(onDouble).not.toHaveBeenCalled();
  });

  it('flushes a pending plain click before ctrl+click modifier select', () => {
    const onSingle = vi.fn();
    const onDouble = vi.fn();
    const onModifierSelect = vi.fn();
    const { result } = renderHook(() => usePhotoCellTap(false));

    act(() => {
      result.current.handleClick('photo-a', {}, { onSingle, onDouble, onModifierSelect });
    });

    act(() => {
      result.current.handleClick(
        'photo-b',
        { ctrlKey: true },
        { onSingle, onDouble, onModifierSelect },
      );
    });

    expect(onSingle).toHaveBeenCalledTimes(1);
    expect(onModifierSelect).toHaveBeenCalledTimes(1);

    act(() => {
      vi.advanceTimersByTime(250);
    });

    expect(onSingle).toHaveBeenCalledTimes(1);
    expect(onModifierSelect).toHaveBeenCalledTimes(1);
  });

  it('cancelPendingTap prevents a delayed plain click from firing', () => {
    const onSingle = vi.fn();
    const onDouble = vi.fn();
    const { result } = renderHook(() => usePhotoCellTap(false));

    act(() => {
      result.current.handleClick('photo-a', {}, { onSingle, onDouble });
    });

    act(() => {
      result.current.cancelPendingTap();
    });

    act(() => {
      vi.advanceTimersByTime(250);
    });

    expect(onSingle).not.toHaveBeenCalled();
  });

  it('simulates checkbox select after plain click without clearing multi-select', () => {
    const plainSelect = vi.fn();
    const checkboxToggle = vi.fn();
    const { result } = renderHook(() => usePhotoCellTap(false));

    act(() => {
      result.current.handleClick(
        'photo-a',
        {},
        {
          onSingle: plainSelect,
          onDouble: vi.fn(),
        },
      );
    });

    act(() => {
      result.current.cancelPendingTap();
      checkboxToggle();
    });

    act(() => {
      vi.advanceTimersByTime(250);
    });

    expect(checkboxToggle).toHaveBeenCalledTimes(1);
    expect(plainSelect).not.toHaveBeenCalled();
  });
});
