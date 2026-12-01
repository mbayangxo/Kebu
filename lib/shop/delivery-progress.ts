const steps = [
  { status: "preparing", label: "Preparing" },
  { status: "packed", label: "Packed" },
  { status: "out_for_delivery", label: "Out for delivery" },
  { status: "approaching", label: "Driver approaching" },
  { status: "delivered", label: "Delivered" },
] as const;

export const LOCAL_DELIVERY_STEPS = steps;
export type LocalDeliveryStatus = (typeof steps)[number]["status"];

export function nextDeliveryStatuses(status: LocalDeliveryStatus | null | undefined): LocalDeliveryStatus[] {
  switch (status) {
    case null:
    case undefined:
      return ["preparing"];
    case "preparing":
      return ["packed"];
    case "packed":
      return ["out_for_delivery"];
    case "out_for_delivery":
      return ["approaching", "delivered"];
    case "approaching":
      return ["delivered"];
    default:
      return [];
  }
}

export function deliveryLabel(status: LocalDeliveryStatus) {
  return steps.find((step) => step.status === status)?.label;
}

export function isLocalDeliveryStatus(value: unknown): value is LocalDeliveryStatus {
  return steps.some((step) => step.status === value);
}
