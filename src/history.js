export class HistoryManager {
  constructor({ maxEntries, maxBytes }) {
    this.maxEntries = maxEntries;
    this.maxBytes = maxBytes;
    this.undoEntries = [];
    this.redoEntries = [];
    this.bytesUsed = 0;
  }

  get undoCount() {
    return this.undoEntries.length;
  }

  get redoCount() {
    return this.redoEntries.length;
  }

  push(entry) {
    for (const redoEntry of this.redoEntries) {
      this.bytesUsed -= redoEntry.byteSize;
    }
    this.redoEntries.length = 0;

    this.undoEntries.push(entry);
    this.bytesUsed += entry.byteSize;
    while (
      this.undoEntries.length > 1 &&
      (this.undoEntries.length > this.maxEntries || this.bytesUsed > this.maxBytes)
    ) {
      const evicted = this.undoEntries.shift();
      this.bytesUsed -= evicted.byteSize;
    }
  }

  peekUndo() {
    return this.undoEntries.length ? this.undoEntries[this.undoEntries.length - 1] : null;
  }

  takeUndo() {
    if (this.undoEntries.length === 0) return null;
    const entry = this.undoEntries.pop();
    this.redoEntries.push(entry);
    return entry;
  }

  takeRedo() {
    if (this.redoEntries.length === 0) return null;
    const entry = this.redoEntries.pop();
    this.undoEntries.push(entry);
    return entry;
  }
}
