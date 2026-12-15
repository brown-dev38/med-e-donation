"use client";

import QRCode from "qrcode";

export type QrImageDetails = {
  payload: string;
  fundName: string;
  accountName: string;
  /** e.g. "ธนาคารกรุงไทย · 512-0-12345-6" or "พร้อมเพย์ 0994000165552" */
  accountLine: string;
  /** Formatted amount ("1,000.00"), or null when the QR has no amount. */
  amount: string | null;
};

const WIDTH = 720;
const PAD = 56;
const NAVY = "#1a3761";

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = src;
  });
}

/** Splits Thai/English text into lines that fit, breaking between words (Thai has no spaces). */
function wrap(context: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines = 2) {
  const words = typeof Intl !== "undefined" && "Segmenter" in Intl
    ? Array.from(new Intl.Segmenter("th", { granularity: "word" }).segment(text), (part) => part.segment)
    : text.split(/(\s+)/);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    if (context.measureText(line + word).width <= maxWidth || !line) line += word;
    else { lines.push(line.trim()); line = word.trimStart(); }
  }
  if (line.trim()) lines.push(line.trim());
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = `${kept[maxLines - 1].replace(/.{0,1}$/, "")}…`;
    return kept;
  }
  return lines;
}

/**
 * Draws a shareable PNG: the official Thai QR Payment logo strip, the QR, and who / how much it pays,
 * so a donor can save it and open it in a banking app ("scan from gallery").
 */
export async function renderQrImage(details: QrImageDetails): Promise<Blob> {
  // Use the page's Thai font (next/font gives it a generated family name).
  const fontFamily = getComputedStyle(document.body).fontFamily || "sans-serif";
  await document.fonts?.ready;

  const qrSize = WIDTH - PAD * 2;
  const qrCanvas = document.createElement("canvas");
  await QRCode.toCanvas(qrCanvas, details.payload, { errorCorrectionLevel: "M", margin: 1, width: qrSize, color: { dark: "#0f2a3a", light: "#ffffff" } });
  const logo = await loadImage("/images/ThaiQR.jpg");

  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d")!;
  context.font = `650 30px ${fontFamily}`;
  const fundLines = wrap(context, details.fundName, WIDTH - PAD * 2);
  const headerHeight = WIDTH / 3; // the logo file is square; its centre strip is 3:1
  const height = headerHeight + 28 + qrSize + 28 + fundLines.length * 42 + 38 + 34 + 70 + 64;
  const scale = 2; // crisp on phone screens
  canvas.width = WIDTH * scale;
  canvas.height = height * scale;
  context.scale(scale, scale);

  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, WIDTH, height);
  context.fillStyle = NAVY;
  context.fillRect(0, 0, WIDTH, headerHeight);
  const sourceHeight = logo.naturalWidth / 3;
  context.drawImage(logo, 0, (logo.naturalHeight - sourceHeight) / 2, logo.naturalWidth, sourceHeight, 0, 0, WIDTH, headerHeight);

  let y = headerHeight + 28;
  context.drawImage(qrCanvas, PAD, y, qrSize, qrSize);
  y += qrSize + 28;

  context.textAlign = "center";
  context.textBaseline = "top";
  context.fillStyle = "#1f3b2f";
  context.font = `650 30px ${fontFamily}`;
  for (const line of fundLines) { context.fillText(line, WIDTH / 2, y); y += 42; }
  context.fillStyle = "#3d4f45";
  context.font = `500 25px ${fontFamily}`;
  context.fillText(details.accountName, WIDTH / 2, y, WIDTH - PAD * 2);
  y += 38;
  context.fillStyle = "#6e7d73";
  context.font = `400 22px ${fontFamily}`;
  context.fillText(details.accountLine, WIDTH / 2, y, WIDTH - PAD * 2);
  y += 34 + 14;

  // Amount pill
  const amountText = details.amount ? `ยอดบริจาค ${details.amount} บาท` : "ไม่ระบุยอด · กรอกจำนวนเงินในแอปธนาคาร";
  context.font = `${details.amount ? 650 : 500} ${details.amount ? 28 : 22}px ${fontFamily}`;
  const pillWidth = Math.min(WIDTH - PAD * 2, context.measureText(amountText).width + 48);
  context.fillStyle = details.amount ? "#e3f2e6" : "#f3f6f1";
  context.beginPath();
  context.roundRect((WIDTH - pillWidth) / 2, y, pillWidth, 52, 26);
  context.fill();
  context.fillStyle = details.amount ? "#24654a" : "#6e7d73";
  context.textBaseline = "middle";
  context.fillText(amountText, WIDTH / 2, y + 27, WIDTH - PAD * 2 - 24);
  y += 52 + 26;

  context.fillStyle = "#9aa59a";
  context.font = `400 18px ${fontFamily}`;
  context.fillText("MED UP e-Donation · คณะแพทยศาสตร์ มหาวิทยาลัยพะเยา", WIDTH / 2, y + 10);

  return new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("toBlob failed"))), "image/png"));
}

/** Saves a blob as a file (on phones the browser offers to save it to Photos / Files). */
export function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
