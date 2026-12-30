"use client";
import { RegistrationGate, GeneratedPassDownload } from "./registration-gate";
import type { RegistrationField, RegistrationValues } from "@/lib/create/space-registration";

const storageKey = "kebu.kd001.receipt";
const fields: RegistrationField[] = [{ id: "name", label: "Passenger name", type: "text", required: true }];
/** Exported so PassQR's verify link and this component always agree on which event scope they mean. */
export const EVENT = "kd001";

/** K-Direction's own thin configuration of the shared, generic `RegistrationGate`. */
export function BoardingRegistration({ onPass }: { onPass: (values: RegistrationValues, receipt: string) => void }) {
  return (
    <RegistrationGate
      event={EVENT}
      fields={fields}
      storageKey={storageKey}
      submitLabel="Print boarding pass"
      reopenLabel="Reopen last pass"
      onPass={onPass}
    />
  );
}

export function PassDownload({ name }: { name: string }) {
  return (
    <GeneratedPassDownload
      label="Download PDF"
      build={async () => {
        const { downloadBoardingPass } = await import("@/lib/create/boarding-pass-pdf");
        await downloadBoardingPass(name);
      }}
    />
  );
}
