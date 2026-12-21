export type ProductDraftScope = { userId: string; businessId: string | null };

async function runDraftTransaction<T>(
  mode: IDBTransactionMode,
  request: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open("kebu-studio-product-drafts", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("drafts");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => resolve(open.result);
  });

  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction("drafts", mode);
      const result = request(tx.objectStore("drafts"));
      tx.oncomplete = () => resolve(result.result);
      tx.onabort = () => reject(tx.error ?? new Error("Product draft storage was interrupted."));
    });
  } finally {
    db.close();
  }
}

function draftKey(scope: ProductDraftScope) {
  return [scope.userId, scope.businessId ?? "personal"];
}

export async function saveProductDraft(scope: ProductDraftScope, draft: string): Promise<void> {
  await runDraftTransaction("readwrite", (store) => store.put(draft, draftKey(scope)));
}

export async function readProductDraft(scope: ProductDraftScope): Promise<string | null> {
  const draft: unknown = await runDraftTransaction("readonly", (store) => store.get(draftKey(scope)));
  return typeof draft === "string" ? draft : null;
}

/** Separate keys keep room drafts independent of packaging, including older two-part keys. */
export async function saveSpaceDraft(scope: ProductDraftScope, draft: string) {
  await runDraftTransaction("readwrite", store => store.put(draft, [...draftKey(scope), "space"]));
}

export async function readSpaceDraft(scope: ProductDraftScope): Promise<string | null> {
  const value = await runDraftTransaction("readonly", store => store.get([...draftKey(scope), "space"]));
  return typeof value === "string" ? value : null;
}
