"use client";
import {useEffect,useRef} from "react";

/** Decorative teasers stay idle off screen. The case viewer owns deliberate playback. */
export function VisibleVideo({src,label}:{src:string;label?:string}){
  const ref=useRef<HTMLVideoElement>(null);
  useEffect(()=>{
    const video=ref.current;
    if(!video)return;
    const reduce=matchMedia("(prefers-reduced-motion: reduce)");
    const data=(navigator as Navigator & {connection?:{saveData?:boolean}}).connection;
    let visible=false;
    const sync=()=>{
      if(!visible||document.hidden||!navigator.onLine){video.pause();return}
      if(data?.saveData){video.pause();return}
      if(!video.hasAttribute("src"))video.src=src;
      if(reduce.matches){video.pause();video.preload="metadata";return}
      void video.play().catch(()=>{});
    };
    const observer=typeof IntersectionObserver==="function"?
      new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;sync()}):null;
    if(observer) observer.observe(video);
    else {visible=true;sync()}
    document.addEventListener("visibilitychange",sync);
    window.addEventListener("online",sync);
    window.addEventListener("offline",sync);
    reduce.addEventListener("change",sync);
    return ()=>{
      observer?.disconnect();
      document.removeEventListener("visibilitychange",sync);
      window.removeEventListener("online",sync);
      window.removeEventListener("offline",sync);
      reduce.removeEventListener("change",sync);
      video.pause();video.removeAttribute("src");video.load();
    };
  },[src]);
  return <video ref={ref} muted loop playsInline preload="none" aria-label={label||"Campaign video"}/>;
}
