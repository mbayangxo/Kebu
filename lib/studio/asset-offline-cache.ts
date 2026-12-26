import type{AssetMeta}from"@/lib/studio/assets";const DB="kebu-studio-assets",VERSION=1,META="meta",BLOBS="blobs",MAX=150*1024*1024;
function open(){return new Promise<IDBDatabase>((resolve,reject)=>{const r=indexedDB.open(DB,VERSION);r.onupgradeneeded=()=>{const d=r.result;if(!d.objectStoreNames.contains(META))d.createObjectStore(META,{keyPath:"id"});if(!d.objectStoreNames.contains(BLOBS))d.createObjectStore(BLOBS,{keyPath:"id"})};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})}
export async function cacheAssetLibrary(rows:AssetMeta[]){const d=await open();try{await new Promise<void>((resolve,reject)=>{const tx=d.transaction(META,"readwrite"),st=tx.objectStore(META);for(const x of rows)st.put(x);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error)})}finally{d.close()}}
export async function readCachedAssetLibrary():Promise<AssetMeta[]>{const d=await open();try{return await new Promise((resolve,reject)=>{const r=d.transaction(META).objectStore(META).getAll();r.onsuccess=()=>resolve(r.result as AssetMeta[]);r.onerror=()=>reject(r.error)})}finally{d.close()}}
export async function cacheAssetBlob(asset:AssetMeta){const res=await fetch(asset.url,{credentials:"omit"});if(!res.ok)throw Error("Could not cache asset.");const blob=await res.blob();if(blob.size>25*1024*1024)throw Error("Asset exceeds offline item limit.");const d=await open();try{const current=await new Promise<Array<{id:string;url:string;blob:Blob;cachedAt:number}>>((resolve,reject)=>{const r=d.transaction(BLOBS).objectStore(BLOBS).getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)}),total=current.reduce((n,x)=>n+(x.blob?.size??0),0);if(total+blob.size>MAX)throw Error("Studio offline cache is full.");await new Promise<void>((resolve,reject)=>{const tx=d.transaction(BLOBS,"readwrite");tx.objectStore(BLOBS).put({id:asset.id,url:asset.url,blob,cachedAt:Date.now()});tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error)})}finally{d.close()}}
export async function resolveCachedAssetUrl(asset:AssetMeta){const d=await open();try{return await new Promise<string>((resolve,reject)=>{const r=d.transaction(BLOBS).objectStore(BLOBS).get(asset.id);r.onsuccess=()=>resolve(r.result?.blob?URL.createObjectURL(r.result.blob):asset.url);r.onerror=()=>reject(r.error)})}finally{d.close()}}
export async function reconcileAssetCache(liveIds:Set<string>){const d=await open();try{await new Promise<void>((resolve,reject)=>{const tx=d.transaction([META,BLOBS],"readwrite");for(const store of[META,BLOBS]){const st=tx.objectStore(store),r=st.openCursor();r.onsuccess=()=>{const c=r.result;if(!c)return;if(!liveIds.has(String(c.key)))c.delete();c.continue()}}tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error)})}finally{d.close()}}

/** Read keys only so opening the library doesn't load every full-sized image. */
export async function cachedAssetIds() {
  const db = await open();
  try {
    return await new Promise<Set<string>>((resolve,reject) => {
      const request = db.transaction(BLOBS).objectStore(BLOBS).getAllKeys();
      request.onsuccess = () => resolve(new Set(request.result.map(String)));
      request.onerror = () => reject(request.error);
    });
  } finally { db.close(); }
}

/** Remove the local copy only. Leave the library item and shared source alone. */
export async function removeOfflineAsset(id:string) {
  const db = await open();
  try {
    await new Promise<void>((resolve,reject) => {
      const tx = db.transaction(BLOBS,"readwrite");
      tx.objectStore(BLOBS).delete(id);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}
