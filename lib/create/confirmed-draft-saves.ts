type DraftWrite<T> = { value: T };

export class ConfirmedDraftSaves<T> {
  private pending = new Map<string, DraftWrite<T>>();
  private inFlight = new Map<string, Promise<void>>();

  get size() { return this.pending.size; }

  edit(key: string, value: T) {
    this.pending.set(key, { value });
  }

  value(key: string) {
    return this.pending.get(key)?.value;
  }

  clear() {
    this.pending.clear();
  }

  async save(key: string, write: (value: T, isCurrent: () => boolean) => Promise<boolean>) {
    const draft = this.pending.get(key);
    if (!draft) return;

    const previous = this.inFlight.get(key);
    const isCurrent = () => this.pending.get(key) === draft;
    const run = (previous ?? Promise.resolve()).catch(() => {}).then(async () => {
      if (!isCurrent()) return;
      const confirmed = await write(draft.value, isCurrent);
      if (confirmed && isCurrent()) this.pending.delete(key);
    });
    this.inFlight.set(key, run);
    try {
      await run;
    } finally {
      if (this.inFlight.get(key) === run) this.inFlight.delete(key);
    }
  }

  async flush(write: (key: string, value: T, isCurrent: () => boolean) => Promise<boolean>) {
    await Promise.all(Array.from(this.pending.keys(), (key) =>
      this.save(key, (value, isCurrent) => write(key, value, isCurrent))));
    return this.size === 0;
  }
}
