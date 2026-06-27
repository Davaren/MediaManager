import type { DocumentSnapshot } from './document';
import { randomId } from '../../../shared/randomId';

export interface HistoryEntry {
  id: string;
  name: string;
  snapshot: DocumentSnapshot;
}

const MAX_MEMORY_BYTES = 256 * 1024 * 1024;

function snapshotSize(s: DocumentSnapshot): number {
  return s.layers.reduce((n, l) => n + l.imageData.data.byteLength, 0);
}

export class HistoryManager {
  private entries: HistoryEntry[] = [];
  private index = -1;
  private memoryUsed = 0;

  get canUndo(): boolean {
    return this.index > 0;
  }

  get canRedo(): boolean {
    return this.index < this.entries.length - 1;
  }

  get items(): { id: string; name: string; current: boolean }[] {
    return this.entries.map((e, i) => ({ id: e.id, name: e.name, current: i === this.index }));
  }

  push(name: string, snapshot: DocumentSnapshot): void {
    this.entries = this.entries.slice(0, this.index + 1);
    const entry: HistoryEntry = { id: randomId(), name, snapshot };
    const size = snapshotSize(snapshot);
    this.entries.push(entry);
    this.memoryUsed += size;
    this.index = this.entries.length - 1;
    this.trim();
  }

  private trim(): void {
    while (this.memoryUsed > MAX_MEMORY_BYTES && this.entries.length > 2) {
      const removed = this.entries.shift()!;
      this.memoryUsed -= snapshotSize(removed.snapshot);
      this.index--;
    }
    if (this.index < 0) this.index = 0;
  }

  undo(): DocumentSnapshot | null {
    if (!this.canUndo) return null;
    this.index--;
    return structuredClone(this.entries[this.index].snapshot);
  }

  redo(): DocumentSnapshot | null {
    if (!this.canRedo) return null;
    this.index++;
    return structuredClone(this.entries[this.index].snapshot);
  }

  jumpTo(id: string): DocumentSnapshot | null {
    const idx = this.entries.findIndex((e) => e.id === id);
    if (idx < 0) return null;
    this.index = idx;
    return structuredClone(this.entries[idx].snapshot);
  }

  reset(name: string, snapshot: DocumentSnapshot): void {
    this.entries = [{ id: randomId(), name, snapshot }];
    this.index = 0;
    this.memoryUsed = snapshotSize(snapshot);
  }
}
