import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useAsyncAction } from './useAsyncAction';

describe('useAsyncAction', () => {
  it('runs the async function and reports loading state', async () => {
    const fn = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => useAsyncAction(fn));

    expect(result.current.loading).toBe(false);

    await act(async () => {
      await result.current.run('arg');
    });

    expect(fn).toHaveBeenCalledWith('arg');
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it('captures errors from the async function', async () => {
    const fn = vi.fn().mockRejectedValue(new Error('boom'));
    const { result } = renderHook(() => useAsyncAction(fn));

    await act(async () => {
      await result.current.run();
    });

    expect(result.current.error).toBe('boom');
    expect(result.current.loading).toBe(false);
  });
});
