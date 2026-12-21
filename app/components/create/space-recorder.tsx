"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import type { SpaceStageHandle } from "./immersive-space-stage";

export function SpaceRecorder({ stage, name }: {
  stage: RefObject<SpaceStageHandle | null>;
  name: string;
}) {
  const active = useRef<MediaRecorder | null>(null);
  const [recording, setRecording] = useState(false);
  const [message, setMessage] = useState("");
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => {
    window.clearTimeout(timer.current);
    const recorder = active.current;
    active.current = null;
    if (!recorder) return;
    if (recorder.state !== "inactive") recorder.stop();
    recorder.stream.getTracks().forEach(track => track.stop());
  }, []);

  function record() {
    if (active.current) {
      if (active.current.state !== "inactive") active.current.stop();
      return;
    }
    let stream: MediaStream | undefined;
    try {
      const mimeType = ["video/webm;codecs=vp8", "video/webm", "video/mp4"].find(type => MediaRecorder.isTypeSupported(type));
      if (!mimeType) throw new Error();
      stream = stage.current?.cameraStream();
      if (!stream) throw new Error();
      const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 6000000 });
      const chunks: Blob[] = [];
      const finish = () => {
        window.clearTimeout(timer.current);
        recorder.stream.getTracks().forEach(track => track.stop());
        active.current = null;
        setRecording(false);
      };
      recorder.ondataavailable = event => {
        if (event.data.size) chunks.push(event.data);
      };
      recorder.onerror = () => {
        if (recorder !== active.current) return;
        finish();
        setMessage("Recording interrupted. Start a new take.");
      };
      recorder.onstop = () => {
        if (recorder !== active.current) return;
        finish();
        if (!chunks.length) return setMessage("No frames captured. Move the camera during recording.");
        const link = document.createElement("a");
        link.href = URL.createObjectURL(new Blob(chunks, { type: mimeType }));
        link.download = name + (mimeType.startsWith("video/mp4") ? ".mp4" : ".webm");
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(link.href), 60000);
        setMessage("Camera clip ready. Check your downloads.");
      };
      recorder.start(1000);
      active.current = recorder;
      setRecording(true);
      setMessage("Recording the 3D view without sound. Move the camera or change chapters. Stops after 60 seconds.");
      timer.current = window.setTimeout(() => {
        if (recorder.state === "recording") recorder.stop();
      }, 60000);
    } catch {
      stream?.getTracks().forEach(track => track.stop());
      setMessage("Could not start recording. Check that the scene has loaded and this browser supports video capture.");
    }
  }

  return <>
    <button type="button" onClick={record}>{recording ? "Stop and download" : "Record camera"}</button>
    {message && <small role="status">{message}</small>}
  </>;
}
