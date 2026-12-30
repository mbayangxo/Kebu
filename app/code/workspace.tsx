"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { type CodeFile, type CodeFiles, type CodeWorkspace, fileNames, filesSchema } from "@/lib/kebu-code/workspace";
import { storefrontLink, storefrontProductLink, storefrontSelectionUrl, storefrontSchema, type Storefront } from "@/lib/kebu-code/storefront";
import { isKebuCodePreviewMessage, makeRunnablePreview } from "@/lib/kebu-code/preview";
import { ComponentsPanel } from "./components-panel";
import styles from "./workspace.module.css";

type Project=Pick<CodeWorkspace,"id"|"title"|"revision">;
type Store={id:string;title:string};
type Product={id:string;name:string;price_label:string|null;track_stock:boolean|null;stock_qty:number|null;has_variants:boolean|null};
type Catalog={products:Product[];hasMore:boolean};
type Proposal={base:number;summary:string;files:CodeFiles;referenceWarnings?:string[]};
type PreviewLogEntry={level:"error"|"warn"|"log";message:string};
async function request(path="",body?:unknown){
  const r=await fetch("/api/code"+path,{cache:"no-store",...(body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
  const data=await r.json();
  if(!r.ok)throw new Error(data.error??"The workspace request failed.");
  return data;
}

export default function CodeWorkspaceView(){
  const [list,setList]=useState<Project[]>([]);
  const [project,setProject]=useState<CodeWorkspace>();
  const [draft,setDraft]=useState<CodeFiles>();
  const [file,setFile]=useState<CodeFile>("index.html");
  const [proposal,setProposal]=useState<Proposal>();
  const [preview,setPreview]=useState("");
  const [previewLog,setPreviewLog]=useState<PreviewLogEntry[]>([]);
  const [previewReady,setPreviewReady]=useState<null|{errorCount:number}>(null);
  const previewFrame=useRef<HTMLIFrameElement>(null);
  const [assistant,setAssistant]=useState(false);
  const [title,setTitle]=useState("");
  const [prompt,setPrompt]=useState("");
  const [store,setStore]=useState("");
  const [design,setDesign]=useState("");
  const [referenceUrls,setReferenceUrls]=useState<string[]>([]);
  const [uploadingReference,setUploadingReference]=useState(false);
  const [referenceWarnings,setReferenceWarnings]=useState<string[]>([]);
  const [stores,setStores]=useState<Store[]>([]);
  const [storeId,setStoreId]=useState("");
  const [checkoutUrl,setCheckoutUrl]=useState("");
  const [storefrontQuantity,setStorefrontQuantity]=useState("1");
  const [featuredProduct,setFeaturedProduct]=useState("");
  const [storefront,setStorefront]=useState<Storefront>();
  const [catalog,setCatalog]=useState<Catalog>();
  const [busy,setBusy]=useState(true);
  const [message,setMessage]=useState("");
  const [failure,setFailure]=useState("");
  const dirty=Boolean(project&&draft&&fileNames.some(name=>draft[name]!==project.files[name]));
  const changed=proposal&&project?fileNames.filter(name=>proposal.files[name]!==project.files[name]):[];

  function open(workspace:CodeWorkspace){
    setProject({ ...workspace, components: workspace.components ?? [], instances: workspace.instances ?? [] });setDraft(workspace.files);setProposal(undefined);setPreview("");setPreviewLog([]);setPreviewReady(null);setStoreId(workspace.store_project_id??"");setCatalog(undefined);setStorefront(undefined);setCheckoutUrl("");
    setList(items=>[{id:workspace.id,title:workspace.title,revision:workspace.revision},...items.filter(x=>x.id!==workspace.id)]);
  }
  useEffect(()=>{
    let cancelled=false;
    request().then(data=>{if(!cancelled){setAssistant(data.assistantAvailable===true);setList(data.workspaces);}})
      .catch(error=>{if(!cancelled)setFailure(error.message);}).finally(()=>{if(!cancelled)setBusy(false);});
    return ()=>{cancelled=true;};
  },[]);
  // The sandboxed preview iframe has no shared origin with this page, so this is the
  // only channel it can use to report runtime errors/console output/readiness back.
  // event.source is checked against the exact iframe window this page owns, so a
  // message cannot be spoofed by an unrelated frame elsewhere on the page.
  useEffect(()=>{
    function onMessage(event:MessageEvent){
      if(event.source!==previewFrame.current?.contentWindow)return;
      const data=event.data as unknown;
      if(!isKebuCodePreviewMessage(data))return;
      if(data.type==="ready"){setPreviewReady({errorCount:data.errorCount});return;}
      const entry:PreviewLogEntry=data.type==="error"?{level:"error",message:data.message}:{level:data.level,message:data.message};
      setPreviewLog(log=>[...log,entry].slice(-50));
    }
    window.addEventListener("message",onMessage);
    return ()=>window.removeEventListener("message",onMessage);
  },[]);
  async function run(work:()=>Promise<void>){
    if(busy)return;
    setBusy(true);setFailure("");setMessage("");
    try{await work();}catch(error){setFailure(error instanceof Error?error.message:"Something went wrong.");}
    finally{setBusy(false);}
  }
  function submit(e:FormEvent,work:()=>Promise<void>){e.preventDefault();void run(work);}
  async function save(files:CodeFiles){
    if(!project)return;
    const validated=filesSchema.safeParse(files);
    if(!validated.success)throw new Error("Check the source size limits and make sure index.html is not empty.");
    open((await request("",{action:"save",id:project.id,base:project.revision,files:validated.data})).workspace);
    setMessage("Revision saved.");
  }
  async function loadStorefront(){
    if(!project)throw new Error("Open a project first.");
    const data=await request("?id="+encodeURIComponent(project.id)+"&storefront=1");
    return storefrontSchema.parse(data.storefront);
  }
  async function download(withStorefront=false){
    if(!draft)return;
    const verified=withStorefront?await loadStorefront():null;
    const { sourceExport }=await import("@/lib/kebu-code/source-export");
    const objectURL=URL.createObjectURL(new Blob([await sourceExport(draft,verified??undefined)],{type:"application/zip"}));
    const anchor=document.createElement("a");anchor.href=objectURL;anchor.download="kebu-app-source.zip";anchor.click();
    window.setTimeout(()=>URL.revokeObjectURL(objectURL),30000);
    setMessage(verified?"Source and storefront page exported.":"Source exported.");
  }
  const loading=busy&&!project;
  return <main className={styles.shell}>
    <header className={styles.top}><Link href="/account">← Kebu account</Link><Link href="/code/documents" onClick={event=>{if((dirty||proposal)&&!window.confirm("Leave without saving your work?"))event.preventDefault();}}>Documents →</Link></header>
    <div className={styles.hero}><p>KEBU / WORKSPACE</p><h1>Kebu Code</h1><p>Create a document or build a web project. Review your work, save revisions, and export when ready.</p></div>
    {failure&&<p className={styles.problem} role="alert">{failure}</p>}{message&&<p className={styles.notice} role="status">{message}</p>}
    <div className={styles.layout}>
      <aside className={styles.card}><h2>Projects</h2>
        {list.length===0&&<p>{loading?"Loading workspaces…":"Create a private project to begin."}</p>}
        <div className={styles.projectList}>{list.map(item=><button type="button" className={styles.secondary} key={item.id} disabled={busy} aria-pressed={project?.id===item.id} onClick={()=>{
          if(dirty&&!window.confirm("Leave without saving your edits?"))return;
          void run(async()=>open((await request("?id="+encodeURIComponent(item.id))).workspace));
        }}>{item.title} · v{item.revision}</button>)}</div>
        <form className={styles.form} onSubmit={e=>submit(e,async()=>{
          if(dirty&&!window.confirm("Create a project and leave your unsaved edits?"))return;
          open((await request("",{action:"create",title})).workspace);setTitle("");
        })}><label htmlFor="code-title">Project name</label><input id="code-title" value={title} onChange={e=>setTitle(e.target.value)} required maxLength={80}/><button disabled={busy}>Create project</button></form>
      </aside>
      {project&&draft?<div className={styles.stack}>
        <section className={styles.card}><div className={styles.toolbar}><h2>{project.title}</h2><span>Revision {project.revision}{dirty?" · Unsaved edits":""}</span></div>
          <label htmlFor="code-file">Source file</label><select id="code-file" value={file} onChange={e=>setFile(e.target.value as CodeFile)}>{fileNames.map(name=><option key={name}>{name}</option>)}</select>
          <textarea className={styles.editor} aria-label={file+" source"} spellCheck={false} value={draft[file]} disabled={busy} onChange={e=>setDraft({...draft,[file]:e.target.value})}/>
          <div className={styles.toolbar}><button disabled={busy||!dirty} onClick={()=>void run(()=>save(draft))}>Save revision</button><button className={styles.secondary} onClick={()=>{setPreviewLog([]);setPreviewReady(null);setPreview(makeRunnablePreview(draft));}}>Run preview</button><button className={styles.secondary} disabled={busy} onClick={()=>void run(download)}>Download source</button></div>
          {preview&&<iframe ref={previewFrame} className={styles.preview} sandbox="allow-scripts" title="Isolated app preview" srcDoc={preview}/>}
          {preview&&<div className={styles.previewLog} role="status">
            <p>{previewReady===null?"Loading your app…":previewReady.errorCount===0?"Your app loaded with no runtime errors.":`Your app loaded with ${previewReady.errorCount} runtime error${previewReady.errorCount===1?"":"s"}.`}</p>
            {previewLog.length>0&&<ul>{previewLog.map((entry,index)=><li key={index} data-level={entry.level}>{entry.message}</li>)}</ul>}
          </div>}
          <p>Your real HTML, CSS and JavaScript run together here, isolated: the preview cannot read your Kebu session, call Kebu as you, or navigate this page. Errors and console output above come from your own app.js.</p>
        </section>
        <ComponentsPanel key={project.id} projects={list} project={project} request={request} onWorkspaceUpdated={open} dirty={dirty} />
        <section className={styles.card}><h2>Store connection</h2>
          <p>Connect a Kebu Store project you own to inspect its current catalog and stock. The catalog is read-only. Export a storefront link to send customers to Shop for orders and payments.</p>
          <div className={styles.toolbar}><button className={styles.secondary} disabled={busy} onClick={()=>void run(async()=>{setStores((await request("?stores=1")).stores);setMessage("Your stores loaded.");})}>Load my stores</button>
            {project.store_project_id&&<button className={styles.secondary} disabled={busy} onClick={()=>void run(async()=>{setCatalog(await request("?id="+encodeURIComponent(project.id)+"&catalog=1"));setMessage("Read current store catalog.");})}>Read catalog and stock</button>}</div>
          <form className={styles.form} onSubmit={e=>submit(e,async()=>{
            open((await request("",{action:"connectStore",id:project.id,base:project.revision,storeId:storeId||null})).workspace);
            setMessage(storeId?"Store connected.":"Store disconnected.");
          })}>
            <label htmlFor="code-store-connection">Store</label>
            <select id="code-store-connection" value={storeId} onChange={e=>setStoreId(e.target.value)}>
              <option value="">No connected store</option>
              {project.store_project_id&&!stores.some(item=>item.id===project.store_project_id)&&<option value={project.store_project_id}>Current store · load to see name</option>}
              {stores.map(item=><option key={item.id} value={item.id}>{item.title}</option>)}
            </select>
            <button disabled={busy||dirty||storeId===(project.store_project_id??"")}>Save store connection</button>
            {dirty&&<p>Save your source first to change the store connection.</p>}
          </form>
          {project.store_project_id&&<div className={styles.form}>
            <div className={styles.toolbar}>
              <button type="button" className={styles.secondary} disabled={busy} onClick={()=>void run(async()=>{
                setFeaturedProduct("");setStorefront(undefined);setStorefront(await loadStorefront());setMessage("Published storefront verified.");
              })}>Get storefront link</button>
              <button type="button" className={styles.secondary} disabled={busy} onClick={()=>void run(()=>download(true))}>Export with storefront page</button>
            </div>
            {storefront&&<>
              <a href={storefront.url} target="_blank" rel="noopener noreferrer">Open published storefront ↗</a>
              {Boolean(storefront.products?.length)&&<>
                <label htmlFor="storefront-product">Link destination</label>
                <select id="storefront-product" value={featuredProduct} onChange={event=>setFeaturedProduct(event.target.value)}>
                  <option value="">Storefront</option>
                  {storefront.products?.map(product=><option key={product.id} value={product.id}>{product.name}</option>)}
                </select>
              </>}
              {featuredProduct&&<>
                <label htmlFor="storefront-quantity">Suggested quantity</label>
                <input id="storefront-quantity" type="number" min={1} max={20} step={1} value={storefrontQuantity} onChange={event=>setStorefrontQuantity(event.target.value)}/>
                {Number.isInteger(Number(storefrontQuantity))&&Number(storefrontQuantity)>=1&&Number(storefrontQuantity)<=20&&<>
                  <label htmlFor="storefront-selection-url">Product and quantity link</label>
                  <input id="storefront-selection-url" readOnly value={storefrontSelectionUrl(storefront,featuredProduct,Number(storefrontQuantity))} onFocus={event=>event.currentTarget.select()}/>
                  <p>Shoppers confirm the quantity and any product options in Kebu Shop before it enters their cart.</p>
                </>}
              </>}
              <label htmlFor="storefront-html">Link to paste inside index.html</label>
              <input id="storefront-html" readOnly value={featuredProduct?storefrontProductLink(storefront,featuredProduct):storefrontLink(storefront)} onFocus={event=>event.currentTarget.select()}/>
              <p>The link opens Shop. Your exported files do not collect payment details. If you move or close the store, update any exported links.</p>
            </>}
          </div>}
          {project.store_project_id&&<div className={styles.form}>
            <h3>Hosted checkout for this app</h3>
            <p>Approve a seven-day link for this app revision. Saving a new revision, changing stores, or revoking links invalidates it. Shoppers review and pay on Kebu.</p>
            <div className={styles.toolbar}>
              <button type="button" className={styles.secondary} disabled={busy||dirty} onClick={()=>void run(async()=>{
                const data=await request("",{action:"checkoutApproval",id:project.id,base:project.revision,mode:"issue"});
                setCheckoutUrl(data.checkoutUrl);setMessage("Hosted checkout link approved.");
              })}>Approve checkout link</button>
              <button type="button" className={styles.secondary} disabled={busy||dirty} onClick={()=>{
                if(!window.confirm("Revoke all checkout links for this app revision?"))return;
                void run(async()=>{
                  open((await request("",{action:"checkoutApproval",id:project.id,base:project.revision,mode:"revoke"})).workspace);
                  setMessage("Previous checkout links revoked.");
                });
              }}>Revoke checkout links</button>
            </div>
            {checkoutUrl&&<>
              <label htmlFor="app-checkout-url">Approved checkout endpoint</label>
              <input id="app-checkout-url" readOnly value={checkoutUrl} onFocus={event=>event.currentTarget.select()}/>
              <p>In your app, add the selected items and navigate the shopper to the resulting URL:</p>
              <pre className={styles.documentReview}>{`const checkout = new URL(${JSON.stringify(checkoutUrl)});
checkout.searchParams.set("items", JSON.stringify([{ productId, quantity: 1 }]));
location.assign(checkout.href);`}</pre>
              <p>Include variantId when the product has options. Send up to 12 items, with a quantity from 1 to 20 each.</p>
            </>}
          </div>}
          {catalog&&<><h3>Active products</h3>
            {catalog.products.length===0&&<p>This store has no active products.</p>}
            <div className={styles.catalog}><table><thead><tr><th>Product</th><th>Price label</th><th>Stock</th></tr></thead><tbody>
              {catalog.products.map(product=><tr key={product.id}><td>{product.name}</td><td>{product.price_label??"—"}</td><td>{product.has_variants?"Check variants in Shop":product.track_stock?product.stock_qty??"Unavailable":"Not tracked"}</td></tr>)}
            </tbody></table></div>
            {catalog.hasMore&&<p>Showing the first 50 active products. For the full catalog, use Kebu Shop.</p>}
          </>}
        </section>
        <section className={styles.card}><h2>Ask Yande to change the app</h2><p>{assistant?"Yande proposes source changes from your last saved revision. You decide what to keep.":"AI generation is unavailable here. You can still edit, preview, save, and export code."}</p>
          <form className={styles.form} onSubmit={e=>submit(e,async()=>{
            setProposal(undefined);setReferenceWarnings([]);
            const result=await request("",{action:"propose",id:project.id,base:project.revision,prompt,design,store,imageUrls:referenceUrls.length?referenceUrls:undefined});
            setProposal(result);
            setReferenceWarnings(Array.isArray(result.referenceWarnings)?result.referenceWarnings:[]);
            setMessage("Proposal ready. Your source is unchanged.");
          })}><label htmlFor="code-prompt">Describe the change</label><textarea id="code-prompt" value={prompt} onChange={e=>setPrompt(e.target.value)} maxLength={1600} required/>
            <label htmlFor="code-design">Design direction (optional)</label><textarea id="code-design" value={design} onChange={e=>setDesign(e.target.value)} maxLength={1200} placeholder="Example: cream background, red accents, large flavor photos. Keep checkout and navigation unchanged."/>
            <label htmlFor="code-reference">Style reference (optional)</label>
            <input id="code-reference" type="file" aria-label="Upload a style reference image" accept="image/jpeg,image/png" multiple disabled={uploadingReference||referenceUrls.length>=4} onChange={e=>{
              const list=e.target.files;if(!list?.length)return;
              void (async()=>{
                setUploadingReference(true);
                try{
                  const form=new FormData();
                  Array.from(list).slice(0,4-referenceUrls.length).forEach(f=>form.append("files",f));
                  const res=await fetch("/api/create/draft-photos",{method:"POST",credentials:"include",body:form});
                  const data=await res.json().catch(()=>({}));
                  if(!res.ok){setFailure(typeof data.error==="string"?data.error:"Style reference upload failed.");return;}
                  const urls=Array.isArray(data.photoUrls)?data.photoUrls as string[]:[];
                  setReferenceUrls(prev=>[...prev,...urls].slice(0,4));
                }catch{setFailure("Network error uploading the style reference.");}
                finally{setUploadingReference(false);e.target.value="";}
              })();
            }}/>
            <p>Yande uses this only for style and mood — never copies its text, data, or layout into your app.</p>
            {referenceUrls.length>0&&<div className={styles.toolbar}>{referenceUrls.map(url=><span key={url}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt="" style={{height:40,width:40,objectFit:"cover",borderRadius:6}}/>
              <button type="button" className={styles.secondary} onClick={()=>setReferenceUrls(prev=>prev.filter(u=>u!==url))}>Remove</button>
            </span>)}</div>}
            <label htmlFor="code-store">Published Kebu store subdomain (optional)</label><input id="code-store" value={store} onChange={e=>setStore(e.target.value)} maxLength={63} pattern="[a-z0-9]+(-[a-z0-9]+)*"/><p>Yande can link to a published storefront. Checkout, loyalty, gift cards and royalty accounting aren’t connected to your code workspace.</p>
            <button disabled={!assistant||busy||dirty||uploadingReference}>Propose changes</button>{dirty&&<p>Save your edits before asking Yande for a proposal.</p>}
          </form>
          {referenceWarnings.length>0&&<p className={styles.problem} role="alert">Some style references were not used: {referenceWarnings.join(" ")}</p>}
          {proposal&&<div className={styles.proposal}><h3>Review changes</h3><p>{proposal.summary}</p>{changed.map(name=><details key={name}><summary>{name}</summary><div className={styles.compare}><div><h4>Saved</h4><pre>{project.files[name]}</pre></div><div><h4>Proposed</h4><pre>{proposal.files[name]}</pre></div></div></details>)}
            {changed.length===0&&<p>No source changes were proposed.</p>}
            <div className={styles.toolbar}><button disabled={busy||dirty||changed.length===0||proposal.base!==project.revision} onClick={()=>void run(()=>save(proposal.files))}>Save proposed revision</button><button className={styles.secondary} disabled={busy} onClick={()=>setProposal(undefined)}>Discard proposal</button></div>
          </div>}
        </section>
        <section className={styles.card}><h2>Revision history</h2>{!project.history.length&&<p>Previous versions will appear after your first save.</p>}{project.history.map(item=><div className={styles.toolbar} key={item.revision}><span>Revision {item.revision}</span><button className={styles.secondary} disabled={busy||dirty} onClick={()=>void run(async()=>{
          open((await request("",{action:"restore",id:project.id,base:project.revision,target:item.revision})).workspace);setMessage("Previous source restored as a new revision.");
        })}>Restore revision {item.revision}</button></div>)}</section>
      </div>:<section className={styles.card}><h2>Build your first browser app</h2><p>Open a project to work with HTML, CSS, and JavaScript. Your code is yours to download.</p></section>}
    </div>
  </main>;
}
