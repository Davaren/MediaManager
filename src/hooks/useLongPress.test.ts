import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLongPress } from './useLongPress';

describe('useLongPress', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('fires onLongPress after delay when pointer stays still', () => {
    const onLongPress = vi.fn();
    const { result } = renderHook(() =>
      useLongPress({ onLongPress, delayMs: 500 }),
    );

    const event = { button: 0, clientX: 10, clientY: 10 } as React.PointerEvent;

    act(() => {
      result.current.longPressHandlers.onPointerDown(event);
    });

    expect(onLongPress).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(500);
    });

    expect(onLongPress).toHaveBeenCalledTimes(1);
  });

  it('cancels when pointer moves beyond threshold', () => {
    const onLongPress = vi.fn();
    const { result } = renderHook(() =>
      useLongPress({ onLongPress, delayMs: 500, moveThresholdPx: 12 }),
    );

    act(() => {
      result.current.longPressHandlers.onPointerDown({
        button: 0,
        clientX: 0,
        clientY: 0,
      } as React.PointerEvent);
    });

    act(() => {
      result.current.longPressHandlers.onPointerMove({
        clientX: 20,
        clientY: 0,
      } as React.PointerEvent);
    });

    act(() => {
      vi.advanceTimersByTime(500);
    });

    expect(onLongPress).not.toHaveBeenCalled();
  });

  it('calls onClick when released before delay', () => {
    const onLongPress = vi.fn();
    const onClick = vi.fn();
    const { result } = renderHook(() =>
      useLongPress({ onLongPress, onClick, delayMs: 500 }),
    );

    const event = { button: 0, clientX: 5, clientY: 5 } as React.PointerEvent;

    act(() => {
      result.current.longPressHandlers.onPointerDown(event);
      result.current.longPressHandlers.onPointerUp(event);
    });

    expect(onLongPress).not.toHaveBeenCalled();
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
