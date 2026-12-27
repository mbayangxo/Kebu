import { PDFDocument } from "pdf-lib";
import { registrationConfirmationCode, registrationSeat } from "./space-registration";

export async function downloadBoardingPass(name: string, verificationQr?: HTMLCanvasElement | null) {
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
  ctx.fillText("K DIRECTION     /     BOARDING PASS", 64, 80);
  ctx.fillStyle = "#11296a";
  ctx.font = "bold 86px Georgia";
  ctx.fillText(name, 64, 265, verificationQr ? 1250 : 1460);
  if (verificationQr) ctx.drawImage(verificationQr, 1360, 126, 220, 220);
  const code = registrationConfirmationCode({ name });
  for (const [label, value, x] of [
    ["FROM", "NYC", 64], ["TO", "DKR", 325], ["FLIGHT", "KD001", 566],
    ["SEAT", registrationSeat({ name }), 855], ["REFERENCE", code, 1110],
  ] as const) {
    ctx.font = "bold 28px Arial";
    ctx.fillText(label, x, 388);
    ctx.font = "bold 60px Arial";
    ctx.fillText(value, x, 470);
  }
  ctx.font = "30px Arial";
  ctx.fillText("Complimentary virtual cabin experience · Not valid for travel", 64, 588);
  const pdf = await PDFDocument.create();
  pdf.setTitle("K Direction · KD001 · " + code);
  const image = await pdf.embedPng(canvas.toDataURL());
  pdf.addPage([800, 330]).drawImage(image, { width: 800, height: 330 });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([new Uint8Array(await pdf.save())], { type: "application/pdf" }));
  link.download = "KD001-" + code + ".pdf";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
