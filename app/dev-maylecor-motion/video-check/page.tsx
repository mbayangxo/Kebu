"use client";
export default function VideoCheck() {
  const clip = "polygon(2% 8%, 22% 0%, 48% 6%, 70% 0%, 98% 10%, 94% 40%, 100% 62%, 90% 100%, 60% 94%, 30% 100%, 6% 90%, 0% 55%, 8% 30%)";
  return (
    <div style={{ background: "#111", padding: 40 }}>
      <video
        src="/may-design-draft/artist/yaw-laa-taan-preview.mp4"
        autoPlay muted loop playsInline
        style={{
          width: 420, height: 420, objectFit: "cover",
          clipPath: clip,
          filter: "drop-shadow(0 0 0 #ff1f7a) drop-shadow(3px 0 0 #ff1f7a) drop-shadow(-3px 0 0 #ff1f7a) drop-shadow(0 3px 0 #ff1f7a) drop-shadow(0 -3px 0 #ff1f7a)",
        }}
      />
    </div>
  );
}
