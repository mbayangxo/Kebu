import { PDFDocument } from "pdf-lib";
import { registrationConfirmationCode, registrationSeat } from "./space-registration";

export type PassField = { label: string; value: string };

/**
 * A real, generic browser-rendered PDF pass/ticket (ledger D26/D27
 * follow-up — genericized so a second business can actually use it, not
 * only K-Direction's boarding pass). Draws the same visual design
 * (colour, grid, typography) the original K-Direction-only version
 * always had — only the brand line, the registrant's name, the field
 * labels/values and the footer/filename are configurable per business.
 */
export async function downloadGeneratedPass(opts: {
  brandLine: string;
  name: string;
  fields: PassField[];
  footer: string;
  pdfTitle: string;
  filenamePrefix: string;
  code: string;
  verificationQr?: HTMLCanvasElement | null;
}) {
  const canvas = document.createElement("canvas");
  canvas.width = 1600;
  canvas.height = 660;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.fillStyle = "#f5f6fc";
  ctx.fillRect(0, 0, 1600, 660);
  ctx.fillStyle = "#11296a";
  ctx.fillRect(0, 0, 1600, 124);
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 40px Arial";
  ctx.fillText(opts.brandLine, 64, 80);
  ctx.fillStyle = "#11296a";
  ctx.font = "bold 86px Georgia";
  ctx.fillText(opts.name, 64, 265, opts.verificationQr ? 1250 : 1460);
  if (opts.verificationQr) ctx.drawImage(opts.verificationQr, 1360, 126, 220, 220);
  const usableWidth = 1600 - 64 - 64;
  const step = opts.fields.length > 1 ? usableWidth / (opts.fields.length - 1) : 0;
  opts.fields.forEach((field, i) => {
    const x = 64 + step * i;
    ctx.font = "bold 28px Arial";
    ctx.fillText(field.label, x, 388);
    ctx.font = "bold 60px Arial";
    ctx.fillText(field.value, x, 470);
  });
  ctx.font = "30px Arial";
  ctx.fillText(opts.footer, 64, 588);
  const pdf = await PDFDocument.create();
  pdf.setTitle(opts.pdfTitle);
  const image = await pdf.embedPng(canvas.toDataURL());
  pdf.addPage([800, 330]).drawImage(image, { width: 800, height: 330 });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([new Uint8Array(await pdf.save())], { type: "application/pdf" }));
  link.download = `${opts.filenamePrefix}-${opts.code}.pdf`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

/**
 * K-Direction's own boarding pass — a thin, named config layer over the
 * shared generic pass above. Preserves its original visual content
 * byte-for-byte (same brand line, FROM/TO/FLIGHT/SEAT/REFERENCE fields,
 * footer, filename); only the drawing code underneath it is now shared.
 */
export async function downloadBoardingPass(name: string, verificationQr?: HTMLCanvasElement | null) {
  const code = registrationConfirmationCode({ name });
  await downloadGeneratedPass({
    brandLine: "K DIRECTION     /     BOARDING PASS",
    name,
    fields: [
      { label: "FROM", value: "NYC" },
      { label: "TO", value: "DKR" },
      { label: "FLIGHT", value: "KD001" },
      { label: "SEAT", value: registrationSeat({ name }) },
      { label: "REFERENCE", value: code },
    ],
    footer: "Complimentary virtual cabin experience · Not valid for travel",
    pdfTitle: "K Direction · KD001 · " + code,
    filenamePrefix: "KD001",
    code,
    verificationQr,
  });
}
