import { PREP_STATUSES, type PrepStatus } from "@/lib/shop/order-type";

/**
 * Kitchen/fulfillment prep queue for a digital order (pickup, delivery or
 * dine-in — see lib/shop/order-type.ts). Same shape as lib/shop/delivery-progress.ts
 * (which tracks a courier's local-delivery journey) but a distinct axis: this
 * tracks the business PREPARING the order (kitchen for a restaurant, picking
 * for a shop) before it is ever handed to a courier or the customer.
 */
const steps = [
  { status: "received", label: "Received" },
  { status: "preparing", label: "Preparing" },
  { status: "ready", label: "Ready" },
  { status: "completed", label: "Completed" },
] as const;

export const PREP_STEPS = steps;

export function nextPrepStatuses(status: PrepStatus | null | undefined): PrepStatus[] {
  switch (status) {
    case null:
    case undefined:
      return ["received"];
    case "received":
      return ["preparing"];
    case "preparing":
      return ["ready"];
    case "ready":
      return ["completed"];
    default:
      return [];
  }
}

export function prepLabel(status: PrepStatus) {
  return steps.find((step) => step.status === status)?.label;
}

export function isPrepStatus(value: unknown): value is PrepStatus {
  return PREP_STATUSES.some((status) => status === value);
}
