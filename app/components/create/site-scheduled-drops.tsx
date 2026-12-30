"use client";

import { useEffect, useState } from "react";
import { displayDate, dropStatus, sortDropsForDisplay, type DropRecurrence, type DropStatus } from "@/lib/create/scheduled-drops";

export type ScheduledDropsItem = {
  id?: string;
  title: string;
  description?: string;
  image?: string;
  revealAt: string;
  recurrence?: DropRecurrence;
  link?: string;
};

const STATUS_BADGE: Record<DropStatus, { bg: string; fg: string }> = {
  live: { bg: "#16a34a", fg: "#fff" },
  upcoming: { bg: "#f1f1f1", fg: "#333" },
  past: { bg: "#e5e5e5", fg: "#777" },
};

function formatWhen(date: Date): string {
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export function SiteScheduledDrops({
  heading = "Launches",
  subheading,
  items,
  upcomingLabel = "Coming",
  liveLabel = "Out now",
  background,
}: {
  heading?: string;
  subheading?: string;
  items: ScheduledDropsItem[];
  upcomingLabel?: string;
  liveLabel?: string;
  background?: string;
}) {
  // Recomputed on a real interval so a page left open rolls a recurring drop from "upcoming" to
  // "live" to the next cycle without needing a reload — the same live-clock approach SiteCountdown
  // already uses for its own target date.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);

  const sorted = sortDropsForDisplay(items, now);

  return (
    <section className="w-full py-12 px-5" style={{ background: background || undefined }} data-testid="scheduled-drops-section">
      {(heading || subheading) && (
        <div className="mx-auto mb-8 max-w-3xl text-center">
          {heading && <h2 className="text-2xl font-bold">{heading}</h2>}
          {subheading && <p className="mt-2 text-sm opacity-70">{subheading}</p>}
        </div>
      )}
      <div className="mx-auto grid max-w-5xl gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {sorted.map((item, i) => {
          const status = dropStatus(item, now);
          const badge = STATUS_BADGE[status];
          const label = status === "live" ? liveLabel : status === "upcoming" ? upcomingLabel : null;
          const card = (
            <div className="group flex h-full flex-col overflow-hidden rounded-xl border" data-testid="scheduled-drop-item" data-status={status}>
              {item.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={item.image} alt={item.title} className="h-40 w-full object-cover" />
              ) : null}
              <div className="flex flex-1 flex-col gap-1 p-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-semibold">{item.title}</h3>
                  {label && (
                    <span
                      className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide"
                      style={{ background: badge.bg, color: badge.fg }}
                      data-testid="scheduled-drop-badge"
                    >
                      {label}
                    </span>
                  )}
                </div>
                {item.description && <p className="text-sm opacity-70">{item.description}</p>}
                <p className="text-xs opacity-50" data-testid="scheduled-drop-date">{formatWhen(displayDate(item, now))}</p>
                {item.recurrence && item.recurrence !== "none" && (
                  <p className="mt-auto pt-2 text-xs opacity-50">Repeats {item.recurrence}</p>
                )}
              </div>
            </div>
          );
          return (
            <div key={item.id ?? `${item.title}-${i}`}>
              {item.link ? <a href={item.link}>{card}</a> : card}
            </div>
          );
        })}
      </div>
    </section>
  );
}

export { formatWhen };
