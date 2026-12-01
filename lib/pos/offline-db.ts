"use client";

import type { PosQueuedSale } from "@/lib/pos/types";

/**
 * Real offline sale queue — IndexedDB, keyed by attemptId (the idempotency
 * key). A sale rung up with no connectivity is written here immediately and
 * stays here until the checkout API confirms it; a sale rung up while
 * online is written here too (so a connection drop mid-request still leaves
 * a durable, retryable record) and removed once confirmed. This is the
 * client half of the real-queue/real-sync requirement — lib/pos/sync.ts is
 * the flush side.
 */

const DB_NAME = "kebu-pos";
const DB_VERSION = 1;
const STORE = "queued_sales";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is not available in this browser."));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "attemptId" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Could not open the offline sales database."));
  });
}

async function withStore<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => T): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const store = tx.objectStore(STORE);
      let result: T;
      try {
        result = fn(store);
      } catch (err) {
        reject(err as Error);
        return;
      }
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error ?? new Error("Offline sales transaction failed."));
      tx.onabort = () => reject(tx.error ?? new Error("Offline sales transaction aborted."));
    });
  } finally {
    db.close();
  }
}

export async function enqueueSale(sale: PosQueuedSale): Promise<void> {
  await withStore("readwrite", (store) => {
    store.put(sale);
  });
}

export async function listQueuedSales(): Promise<PosQueuedSale[]> {
  // The cursor fills `out` asynchronously, but withStore only resolves once
  // the whole transaction's oncomplete fires — which waits for every
  // chained cursor.continue() to finish — so `out` is fully populated by
  // the time the caller sees it.
  return withStore("readonly", (store) => {
    const out: PosQueuedSale[] = [];
    const req = store.openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (cursor) {
        out.push(cursor.value as PosQueuedSale);
        cursor.continue();
      }
    };
    return out;
  });
}

export async function removeSale(attemptId: string): Promise<void> {
  await withStore("readwrite", (store) => {
    store.delete(attemptId);
  });
}

export async function updateSale(attemptId: string, patch: Partial<PosQueuedSale>): Promise<void> {
  await withStore("readwrite", (store) => {
    const getReq = store.get(attemptId);
    getReq.onsuccess = () => {
      const existing = getReq.result as PosQueuedSale | undefined;
      if (existing) store.put({ ...existing, ...patch });
    };
  });
}

/** Cached catalog for offline browsing — never used for pricing (the server always re-prices), only for display. */
const CATALOG_KEY = "catalog_cache";
export async function cacheCatalogSnapshot(businessId: string, snapshot: unknown): Promise<void> {
  try {
    localStorage.setItem(`kebu-pos-${CATALOG_KEY}-${businessId}`, JSON.stringify({ at: Date.now(), snapshot }));
  } catch {
    /* best-effort cache only */
  }
}
export function readCatalogSnapshot<T>(businessId: string): { at: number; snapshot: T } | null {
  try {
    const raw = localStorage.getItem(`kebu-pos-${CATALOG_KEY}-${businessId}`);
    return raw ? (JSON.parse(raw) as { at: number; snapshot: T }) : null;
  } catch {
    return null;
  }
}
