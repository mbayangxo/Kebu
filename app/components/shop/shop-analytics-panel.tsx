"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { KEBU } from "@/lib/kebu-brand";
import { mySiteDetailHref } from "@/lib/navigation/product-nav";
import {
  formatXof,
  type CommerceAnalyticsSummary,
  type CommerceInsight,
} from "@/lib/shop/commerce-insights";

const PERIOD_OPTIONS: { label: string; days: number }[] = [
  { label: "Today", days: 1 },
  { label: "7 days", days: 7 },
  { label: "30 days", days: 30 },
  { label: "90 days", days: 90 },
  { label: "Year", days: 365 },
];

function severityColor(s: CommerceInsight["severity"]): string {
  if (s === "act") return KEBU.orange;
  if (s === "watch") return "#B45309";
  return KEBU.muted;
}

function downloadEarningsCsv(summary: CommerceAnalyticsSummary, title: string | null, days: number) {
  const rows = [
    ["Date", "Orders", "Paid orders"],
    ...summary.byDay.map((d) => [d.day, String(d.orders), String(d.paid)]),
    [],
    ["Summary"],
    ["Total orders", String(summary.orders.total)],
    ["Paid orders (verified)", String(summary.orders.paid)],
    ["Pending payment", String(summary.orders.awaitingPayment)],
    ["Abandoned payment", String(summary.orders.abandonedPayment)],
    ["Failed payment", String(summary.orders.failed)],
    ["Unpaid (no attempt)", String(summary.orders.unpaid)],
    ["Fully refunded", String(summary.orders.refunded)],
    ["Partially refunded", String(summary.orders.partiallyRefunded)],
    ["Gross revenue (XOF)", String(summary.orders.grossRevenueXof)],
    ["Refunded (XOF)", String(summary.orders.totalRefundedXof)],
    ["Net revenue (XOF)", String(summary.orders.netRevenueXof)],
    ["Paid revenue, current (XOF)", String(summary.orders.revenuePaidXof)],
    ["B2B paid revenue (XOF)", String(summary.orders.paidBySegmentXof.b2b)],
    ["B2C paid revenue (XOF)", String(summary.orders.paidBySegmentXof.b2c)],
    ["Unclassified paid revenue (XOF)", String(summary.orders.paidBySegmentXof.unclassified)],
    ["Revenue pending (XOF)", String(summary.orders.revenueAtRiskXof)],
    ["Revenue abandoned (XOF)", String(summary.orders.revenueAbandonedXof)],
    [
      "Order-creation rate",
      summary.traffic.funnel?.orderCreationRate != null
        ? `${Math.round(summary.traffic.funnel.orderCreationRate * 10000) / 100}%`
        : "n/a",
    ],
    [
      "Paid-conversion rate",
      summary.traffic.funnel?.paidConversionRate != null
        ? `${Math.round(summary.traffic.funnel.paidConversionRate * 10000) / 100}%`
        : "n/a",
    ],
    ["Period (days)", String(days)],
    ["Generated", summary.generatedAt],
  ];
  const csv = rows.map((r) => r.join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${(title ?? "shop").replace(/\s+/g, "-").toLowerCase()}-earnings-${days}d.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/**
 * Owner shop analytics portal — real orders/carts/visits → patterns → next actions.
 */
export function ShopAnalyticsPanel({
  projectId,
  embedded = false,
}: {
  projectId: string;
  embedded?: boolean;
}) {
  const [days, setDays] = useState(30);
  const [summary, setSummary] = useState<CommerceAnalyticsSummary | null>(null);
  const [title, setTitle] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  // Yande Finance — a real, grounded Q&A over this same summary, not a
  // separate re-derived data source.
  const [financeMessages, setFinanceMessages] = useState<{ role: "user" | "assistant"; content: string }[]>([]);
  const [financeDraft, setFinanceDraft] = useState("");
  const [financeBusy, setFinanceBusy] = useState(false);
  const [financeError, setFinanceError] = useState<string | null>(null);

  async function askYandeFinance() {
    const message = financeDraft.trim();
    if (!message || financeBusy) return;
    setFinanceBusy(true);
    setFinanceError(null);
    const history = financeMessages;
    setFinanceMessages((prev) => [...prev, { role: "user", content: message }]);
    setFinanceDraft("");
    try {
      const res = await fetch(`/api/projects/${projectId}/yande-finance`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, history, days }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof data.error === "string" ? data.error : "Couldn't get a reply.");
      setFinanceMessages((prev) => [...prev, { role: "assistant", content: String(data.reply ?? "") }]);
    } catch (cause) {
      setFinanceError(cause instanceof Error ? cause.message : "Couldn't get a reply.");
      setFinanceMessages((prev) => prev.slice(0, -1));
      setFinanceDraft(message);
    } finally {
      setFinanceBusy(false);
    }
  }

  // Yande Sales — a real, grounded Q&A over real "frequently bought
  // together" pairs computed from this shop's own order history.
  const [salesMessages, setSalesMessages] = useState<{ role: "user" | "assistant"; content: string }[]>([]);
  const [salesDraft, setSalesDraft] = useState("");
  const [salesBusy, setSalesBusy] = useState(false);
  const [salesError, setSalesError] = useState<string | null>(null);

  async function askYandeSales() {
    const message = salesDraft.trim();
    if (!message || salesBusy) return;
    setSalesBusy(true);
    setSalesError(null);
    const history = salesMessages;
    setSalesMessages((prev) => [...prev, { role: "user", content: message }]);
    setSalesDraft("");
    try {
      const res = await fetch(`/api/projects/${projectId}/yande-sales`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, history, days }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof data.error === "string" ? data.error : "Couldn't get a reply.");
      setSalesMessages((prev) => [...prev, { role: "assistant", content: String(data.reply ?? "") }]);
    } catch (cause) {
      setSalesError(cause instanceof Error ? cause.message : "Couldn't get a reply.");
      setSalesMessages((prev) => prev.slice(0, -1));
      setSalesDraft(message);
    } finally {
      setSalesBusy(false);
    }
  }

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/shop-analytics?days=${days}`, {
        credentials: "include",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : "Could not load analytics.");
        setSummary(null);
        return;
      }
      setTitle(typeof data.project?.title === "string" ? data.project.title : null);
      setSummary(data.summary as CommerceAnalyticsSummary);
    } catch {
      setError("Network error.");
      setSummary(null);
    } finally {
      setLoading(false);
    }
  }, [projectId, days]);

  useEffect(() => {
    void load();
  }, [load]);

  const maxDay = Math.max(1, ...(summary?.byDay.map((d) => d.orders) ?? [1]));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          {!embedded ? (
            <p className="text-[10px] font-bold uppercase tracking-[0.2em]" style={{ color: KEBU.orange }}>
              Shop intelligence
            </p>
          ) : null}
          <h2 className="text-lg font-bold" style={{ color: KEBU.black }}>
            {title ? `${title} · Analytics` : "Analytics"}
          </h2>
          <p className="mt-1 text-sm leading-relaxed" style={{ color: KEBU.muted }}>
            Real orders, carts, and visits — what happened and what to do next.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* Period pill selector */}
          <div
            className="flex rounded-full p-0.5"
            style={{ background: "#F4F4F4", border: `1px solid ${KEBU.border}` }}
            role="group"
            aria-label="Time period"
          >
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.days}
                type="button"
                onClick={() => setDays(opt.days)}
                className="rounded-full px-3 py-1 text-[10px] font-bold transition-colors"
                style={{
                  background: days === opt.days ? KEBU.black : "transparent",
                  color: days === opt.days ? "#fff" : KEBU.muted,
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {summary ? (
            <button
              type="button"
              onClick={() => downloadEarningsCsv(summary, title, days)}
              className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider"
              style={{ border: `1px solid ${KEBU.border}`, color: KEBU.black, background: "#fff" }}
              title="Download earnings CSV"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
                <path d="M12 3v12M8 11l4 4 4-4M4 17v2a1 1 0 001 1h14a1 1 0 001-1v-2" />
              </svg>
              Download
            </button>
          ) : null}
          <Link
            href={mySiteDetailHref(projectId)}
            className="rounded-full px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider"
            style={{ border: `1px solid ${KEBU.border}`, color: KEBU.muted }}
          >
            Site visits
          </Link>
        </div>
      </div>

      {loading ? (
        <p className="text-sm" style={{ color: KEBU.muted }}>
          Learning from your shop data…
        </p>
      ) : null}
      {error ? (
        <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>
      ) : null}

      {summary && !loading ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {(
              [
                ["Orders created", String(summary.orders.total)],
                ["Paid (verified)", String(summary.orders.paid)],
                ["Net revenue", formatXof(summary.orders.netRevenueXof)],
                ["Refunded", formatXof(summary.orders.totalRefundedXof)],
              ] as const
            ).map(([label, value]) => (
              <div
                key={label}
                className="rounded-2xl px-4 py-3"
                style={{ background: KEBU.cream, border: `1px solid ${KEBU.border}` }}
              >
                <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: KEBU.muted }}>
                  {label}
                </p>
                <p className="mt-1 text-xl font-bold tabular-nums" style={{ color: KEBU.black }}>
                  {value}
                </p>
              </div>
            ))}
          </div>

          <section className="rounded-2xl border p-4">
            <h3 className="font-semibold">Paid revenue by buyer type</h3>
            <p className="text-xs">Orders without a buyer type stay unclassified.</p>
            <dl className="mt-2 grid gap-3 sm:grid-cols-3">
              {([["b2b", "Wholesale / B2B"], ["b2c", "Retail / B2C"], ["unclassified", "Unclassified"]] as const).map(([key,label]) =>
                <div key={key}><dt>{label}</dt><dd className="font-semibold">{formatXof(summary.orders.paidBySegmentXof[key])}</dd></div>
              )}
            </dl>
          </section>

          <section className="rounded-2xl border p-4" style={{ borderColor: KEBU.border }}>
            <h3 className="font-semibold" style={{ color: KEBU.black }}>
              Payment funnel — verified, not guessed
            </h3>
            <p className="mt-1 text-xs leading-relaxed" style={{ color: KEBU.muted }}>
              Only a webhook-confirmed JOKO/Wave/Paystack/Stripe payment (or your own WhatsApp
              confirmation) counts as <strong>Paid</strong>. An order being saved is tracked
              separately and is never shown as a purchase.
            </p>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
              {(
                [
                  ["Orders created", String(summary.orders.total)],
                  ["Pending payment", String(summary.orders.awaitingPayment)],
                  ["Abandoned payment", String(summary.orders.abandonedPayment)],
                  ["Failed payment", String(summary.orders.failed)],
                  ["Paid (verified)", String(summary.orders.paid)],
                  ["Partially refunded", String(summary.orders.partiallyRefunded)],
                  ["Fully refunded", String(summary.orders.refunded)],
                  ["Unpaid (no attempt)", String(summary.orders.unpaid)],
                ] as const
              ).map(([label, value]) => (
                <div key={label}>
                  <dt className="text-[10px] font-bold uppercase tracking-wider" style={{ color: KEBU.muted }}>
                    {label}
                  </dt>
                  <dd className="font-semibold tabular-nums" style={{ color: KEBU.black }}>
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 border-t pt-3 text-sm sm:grid-cols-3" style={{ borderColor: KEBU.border }}>
              {(
                [
                  ["Gross revenue", formatXof(summary.orders.grossRevenueXof)],
                  ["Refunded", formatXof(summary.orders.totalRefundedXof)],
                  ["Net revenue", formatXof(summary.orders.netRevenueXof)],
                  ["Pending money", formatXof(summary.orders.revenueAtRiskXof)],
                  ["Abandoned money", formatXof(summary.orders.revenueAbandonedXof)],
                ] as const
              ).map(([label, value]) => (
                <div key={label}>
                  <dt className="text-[10px] font-bold uppercase tracking-wider" style={{ color: KEBU.muted }}>
                    {label}
                  </dt>
                  <dd className="font-semibold tabular-nums" style={{ color: KEBU.black }}>
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
            <div className="mt-3 flex flex-wrap gap-4 border-t pt-3 text-xs" style={{ borderColor: KEBU.border }}>
              <p>
                <span className="font-semibold" style={{ color: KEBU.black }}>
                  Order-creation rate:{" "}
                  {summary.traffic.funnel?.orderCreationRate != null
                    ? `${Math.round(summary.traffic.funnel.orderCreationRate * 10000) / 100}%`
                    : "—"}
                </span>{" "}
                <span style={{ color: KEBU.muted }}>— checkout starts that produced an order record.</span>
              </p>
              <p>
                <span className="font-semibold" style={{ color: KEBU.orange }}>
                  Paid-conversion rate:{" "}
                  {summary.traffic.funnel?.paidConversionRate != null
                    ? `${Math.round(summary.traffic.funnel.paidConversionRate * 10000) / 100}%`
                    : "—"}
                </span>{" "}
                <span style={{ color: KEBU.muted }}>— visits that became a verified paid order. The number that matters.</span>
              </p>
            </div>
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <section>
              <h3 className="text-[10px] font-bold uppercase tracking-wider" style={{ color: KEBU.muted }}>
                Insights
              </h3>
              <ul className="mt-2 space-y-3">
                {summary.insights.map((ins) => (
                  <li
                    key={ins.id}
                    className="rounded-2xl p-3"
                    style={{ border: `1px solid ${KEBU.border}`, background: "#fff" }}
                  >
                    <p
                      className="text-[10px] font-bold uppercase tracking-wider"
                      style={{ color: severityColor(ins.severity) }}
                    >
                      {ins.severity} · {ins.confidence} confidence
                    </p>
                    <p className="mt-1 text-sm font-semibold" style={{ color: KEBU.black }}>
                      {ins.what}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed" style={{ color: KEBU.muted }}>
                      {ins.why}
                    </p>
                    <p className="mt-2 text-xs font-medium" style={{ color: KEBU.black }}>
                      Next: {ins.next}
                    </p>
                    {ins.href ? (
                      <Link
                        href={ins.href}
                        className="mt-2 inline-block text-[11px] font-bold uppercase tracking-wider underline"
                        style={{ color: KEBU.orange }}
                      >
                        Open
                      </Link>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>

            <section className="space-y-4">
              <div>
                <h3 className="text-[10px] font-bold uppercase tracking-wider" style={{ color: KEBU.muted }}>
                  Orders by day
                </h3>
                {summary.byDay.length === 0 ? (
                  <p className="mt-2 text-xs" style={{ color: KEBU.muted }}>
                    No daily order activity in this range.
                  </p>
                ) : (
                  <ul className="mt-2 space-y-1.5">
                    {summary.byDay.map((d) => (
                      <li key={d.day} className="flex items-center gap-2 text-xs">
                        <span className="w-24 shrink-0 font-mono opacity-70">{d.day}</span>
                        <span
                          className="h-2 rounded-full"
                          style={{
                            width: `${Math.max(8, Math.round((d.orders / maxDay) * 100))}%`,
                            background: KEBU.orange,
                            maxWidth: "70%",
                          }}
                          title={`${d.orders} orders, ${d.paid} paid`}
                        />
                        <span className="tabular-nums opacity-80">
                          {d.orders}
                          {d.paid ? ` · ${d.paid} paid` : ""}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div>
                <h3 className="text-[10px] font-bold uppercase tracking-wider" style={{ color: KEBU.muted }}>
                  Where orders came from
                </h3>
                {(summary.orderSources ?? []).length === 0 ? (
                  <p className="mt-2 text-xs" style={{ color: KEBU.muted }}>
                    No order channels yet.
                  </p>
                ) : (
                  <ul className="mt-2 space-y-1 text-xs">
                    {(summary.orderSources ?? []).map((s) => (
                      <li key={s.source} className="flex justify-between gap-2">
                        <span className="capitalize">{s.source}</span>
                        <span className="tabular-nums opacity-80">
                          {s.count} · {s.pct}%
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div>
                <h3 className="text-[10px] font-bold uppercase tracking-wider" style={{ color: KEBU.muted }}>
                  Where visitors are from
                </h3>
                {(summary.visitorSources?.countries ?? []).length === 0 ? (
                  <p className="mt-2 text-xs" style={{ color: KEBU.muted }}>
                    No geography yet — publish and get visits.
                  </p>
                ) : (
                  <ul className="mt-2 space-y-1 text-xs">
                    {(summary.visitorSources?.countries ?? []).slice(0, 6).map((c) => (
                      <li key={c.country} className="flex justify-between gap-2">
                        <span>{c.country}</span>
                        <span className="tabular-nums opacity-80">
                          {c.count} · {c.pct}%
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {(summary.visitorSources?.referrers ?? []).length > 0 ? (
                  <ul className="mt-2 space-y-1 text-xs opacity-90">
                    {(summary.visitorSources?.referrers ?? []).slice(0, 4).map((r) => (
                      <li key={r.referrer} className="flex justify-between gap-2">
                        <span className="truncate">{r.referrer}</span>
                        <span className="shrink-0 tabular-nums">{r.count}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>

              <div>
                <h3 className="text-[10px] font-bold uppercase tracking-wider" style={{ color: KEBU.muted }}>
                  How people chose to pay
                </h3>
                {summary.paymentMix.length === 0 ? (
                  <p className="mt-2 text-xs" style={{ color: KEBU.muted }}>
                    No payment preferences yet.
                  </p>
                ) : (
                  <ul className="mt-2 space-y-1 text-xs">
                    {summary.paymentMix.map((p) => (
                      <li key={p.preference} className="flex justify-between gap-2">
                        <span>{p.preference}</span>
                        <span className="tabular-nums opacity-80">
                          {p.count} · {p.pct}%
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div>
                <h3 className="text-[10px] font-bold uppercase tracking-wider" style={{ color: KEBU.muted }}>
                  Top products
                </h3>
                {summary.topProducts.length === 0 ? (
                  <p className="mt-2 text-xs" style={{ color: KEBU.muted }}>
                    No product sales in this range.
                  </p>
                ) : (
                  <ul className="mt-2 space-y-1 text-xs">
                    {summary.topProducts.map((p) => (
                      <li key={p.name} className="flex justify-between gap-2">
                        <span className="truncate">{p.name}</span>
                        <span className="shrink-0 tabular-nums opacity-80">
                          {p.units} units · {p.orders} orders
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div
                className="rounded-2xl p-3 text-xs leading-relaxed"
                style={{ background: KEBU.cream, color: KEBU.muted }}
              >
                <p>
                  Carts: {summary.carts.openAbandoned} open abandoned · {summary.carts.convertedInRange}{" "}
                  converted · {summary.carts.recoveredInRange} recovered
                </p>
                <p className="mt-1">
                  Customers identified: {summary.customers.uniqueKeys}
                  {summary.customers.repeatKeys
                    ? ` · ${summary.customers.repeatKeys} repeat`
                    : ""}
                </p>
                <p className="mt-1">
                  Site pageviews:{" "}
                  {summary.traffic.pageviews == null
                    ? "not available (apply site analytics migration / publish)"
                    : summary.traffic.pageviews}
                  {summary.traffic.orderPerView != null
                    ? ` · ~${Math.round(summary.traffic.orderPerView * 10000) / 100}% order/view`
                    : ""}
                </p>
                {summary.traffic.funnel ? (
                  <p className="mt-1">
                    Browser funnel (directional): {summary.traffic.funnel.productViews} product views →{" "}
                    {summary.traffic.funnel.addToCart} add to cart →{" "}
                    {summary.traffic.funnel.checkoutStart} checkout →{" "}
                    {summary.traffic.funnel.ordersCreatedClientSide} order confirmed by browser ·{" "}
                    {summary.traffic.funnel.paidOrders} actually paid (see Payment funnel above)
                  </p>
                ) : null}
                <p className="mt-2 text-[10px]">
                  Generated {new Date(summary.generatedAt).toLocaleString()} · data from Supabase
                </p>
              </div>
            </section>
          </div>
        </>
      ) : null}

      <section
        className="rounded-2xl p-4 sm:p-5"
        style={{ border: `1px solid ${KEBU.border}`, background: KEBU.cream }}
      >
        <p className="text-[10px] font-bold uppercase tracking-[0.2em]" style={{ color: KEBU.orange }}>
          Yande Finance
        </p>
        <h3 className="mt-1 text-base font-bold" style={{ fontFamily: "var(--font-fraunces)" }}>
          Ask about your real numbers
        </h3>
        <p className="mt-2 text-sm leading-relaxed" style={{ color: KEBU.muted }}>
          Answers only from this shop&apos;s real orders and revenue for the last {days} days — the same numbers
          shown above, never invented. It cannot issue a refund, change a price, or take any action; for that, use
          the tabs above directly.
        </p>
        {financeMessages.length > 0 && (
          <ul className="mt-3 space-y-2">
            {financeMessages.map((m, i) => (
              <li
                key={i}
                className="rounded-xl p-2.5 text-sm"
                style={{
                  background: m.role === "user" ? "#fff" : KEBU.white,
                  border: `1px solid ${KEBU.border}`,
                  marginLeft: m.role === "user" ? "20%" : 0,
                  marginRight: m.role === "assistant" ? "20%" : 0,
                }}
              >
                {m.content}
              </li>
            ))}
            {financeBusy && <li className="text-xs" style={{ color: KEBU.muted }}>…</li>}
          </ul>
        )}
        {financeError && (
          <p role="alert" className="mt-2 text-xs" style={{ color: "#B91C1C" }}>
            {financeError}
          </p>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void askYandeFinance();
          }}
          className="mt-3 flex flex-wrap gap-2"
        >
          <input
            value={financeDraft}
            onChange={(e) => setFinanceDraft(e.target.value)}
            placeholder="e.g. How much did I make this week?"
            disabled={financeBusy}
            className="min-w-[200px] flex-1 rounded-lg border px-3 py-2 text-sm"
            style={{ borderColor: KEBU.border }}
          />
          <button
            type="submit"
            disabled={financeBusy || !financeDraft.trim()}
            className="rounded-full px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
            style={{ background: KEBU.orange }}
          >
            Ask
          </button>
        </form>
        <p className="mt-3 text-[11px]" style={{ color: KEBU.muted }}>
          Not yet available: cart-abandonment / traffic Q&amp;A, and taking actions (campaigns, discounts, localized
          pages) on your confirmation — coming later.
        </p>
      </section>

      <section
        className="rounded-2xl p-4 sm:p-5"
        style={{ border: `1px solid ${KEBU.border}`, background: KEBU.cream }}
      >
        <p className="text-[10px] font-bold uppercase tracking-[0.2em]" style={{ color: KEBU.orange }}>
          Yande Sales
        </p>
        <h3 className="mt-1 text-base font-bold" style={{ fontFamily: "var(--font-fraunces)" }}>
          What sells together
        </h3>
        <p className="mt-2 text-sm leading-relaxed" style={{ color: KEBU.muted }}>
          Answers only from real &ldquo;bought together&rdquo; pairs computed from your own real orders — never a
          guessed bundle. It cannot create a discount or change your storefront; for that, use the tabs above.
        </p>
        {salesMessages.length > 0 && (
          <ul className="mt-3 space-y-2">
            {salesMessages.map((m, i) => (
              <li
                key={i}
                className="rounded-xl p-2.5 text-sm"
                style={{
                  background: m.role === "user" ? "#fff" : KEBU.white,
                  border: `1px solid ${KEBU.border}`,
                  marginLeft: m.role === "user" ? "20%" : 0,
                  marginRight: m.role === "assistant" ? "20%" : 0,
                }}
              >
                {m.content}
              </li>
            ))}
            {salesBusy && <li className="text-xs" style={{ color: KEBU.muted }}>…</li>}
          </ul>
        )}
        {salesError && (
          <p role="alert" className="mt-2 text-xs" style={{ color: "#B91C1C" }}>
            {salesError}
          </p>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void askYandeSales();
          }}
          className="mt-3 flex flex-wrap gap-2"
        >
          <input
            value={salesDraft}
            onChange={(e) => setSalesDraft(e.target.value)}
            placeholder="e.g. What should I bundle together?"
            disabled={salesBusy}
            className="min-w-[200px] flex-1 rounded-lg border px-3 py-2 text-sm"
            style={{ borderColor: KEBU.border }}
          />
          <button
            type="submit"
            disabled={salesBusy || !salesDraft.trim()}
            className="rounded-full px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
            style={{ background: KEBU.orange }}
          >
            Ask
          </button>
        </form>
        <p className="mt-3 text-[11px]" style={{ color: KEBU.muted }}>
          Needs at least two real orders containing the same two products to find a pattern — a new or low-volume
          shop may not have one yet, and it will say so honestly.
        </p>
      </section>
    </div>
  );
}
