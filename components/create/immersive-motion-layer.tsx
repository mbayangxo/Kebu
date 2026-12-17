"use client";
import { useEffect, useRef, type ReactNode } from "react";
import { sampleMotion, scrollProgress, videoTime, type MotionKeyframe } from "../../lib/create/immersive-motion-core";

export function ImmersiveMotionLayer({frames, children, scrubVideo = false}: {
  frames: readonly MotionKeyframe[];
  children: ReactNode;
  scrubVideo?: boolean;
}) {
  const anchor = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = anchor.current, target = layer.current;
    if (!host || !target) return;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    const render = () => {
      frame = 0;
      const rect = host.getBoundingClientRect();
      const progress = scrollProgress(window.innerHeight - rect.top, 0, window.innerHeight + rect.height);
      const pose = sampleMotion(frames, progress, preference.matches);
      target.style.transform = `translate3d(${pose.x}px,${pose.y}px,0) rotate(${pose.rotation}deg) scale(${pose.scale})`;
      target.style.opacity = String(pose.opacity);
      if (scrubVideo) {
        const video = target.querySelector("video");
        if (video && Number.isFinite(video.duration) && video.duration > 0) {
          video.pause();
          const time = videoTime(preference.matches ? 0 : progress, video.duration);
          if (Math.abs(video.currentTime - time) > 0.04) video.currentTime = time;
        }
      }
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(render); };
    window.addEventListener("scroll", schedule, {passive:true});
    window.addEventListener("resize", schedule);
    preference.addEventListener("change", schedule);
    host.addEventListener("loadedmetadata", schedule, true);
    const observer = new ResizeObserver(schedule);
    observer.observe(host);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      preference.removeEventListener("change", schedule);
      host.removeEventListener("loadedmetadata", schedule, true);
    };
  }, [frames, scrubVideo]);
  return <div ref={anchor}><div ref={layer}>{children}</div></div>;
}
