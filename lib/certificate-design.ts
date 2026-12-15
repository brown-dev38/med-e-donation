// Look of the acknowledgement certificate. Shared by the PDF renderer, the design page and its live preview.

export const FRAME_STYLES = { double: "กรอบคู่", single: "กรอบเดี่ยว", none: "ไม่มีกรอบ" } as const;
export type FrameStyle = keyof typeof FRAME_STYLES;

export type CertificateDesign = {
  /** Organisation, heading, donor name and amount. */
  primaryColor: string;
  /** Frame and English subheading. */
  accentColor: string;
  textColor: string;
  paperColor: string;
  frameStyle: FrameStyle;
  showLogo: boolean;
  /** Percent, 5-100. */
  backgroundOpacity: number;
};

export const DEFAULT_CERTIFICATE_DESIGN: CertificateDesign = {
  primaryColor: "#204d3c", accentColor: "#b08d4a", textColor: "#243e34", paperColor: "#fffdf8", frameStyle: "double", showLogo: true, backgroundOpacity: 100,
};

type Colors = Pick<CertificateDesign, "primaryColor" | "accentColor" | "textColor" | "paperColor">;
export const DESIGN_PRESETS: { name: string; colors: Colors }[] = [
  { name: "เขียวทอง (เดิม)", colors: { primaryColor: "#204d3c", accentColor: "#b08d4a", textColor: "#243e34", paperColor: "#fffdf8" } },
  { name: "ม่วงพะเยา", colors: { primaryColor: "#5a2a82", accentColor: "#c29a3f", textColor: "#33263f", paperColor: "#fdfbff" } },
  { name: "น้ำเงินทอง", colors: { primaryColor: "#1d3f72", accentColor: "#b8913f", textColor: "#26344a", paperColor: "#fbfdff" } },
  { name: "แดงเลือดหมู", colors: { primaryColor: "#7a2331", accentColor: "#b3873f", textColor: "#412a2d", paperColor: "#fffcfa" } },
  { name: "เทาเรียบ", colors: { primaryColor: "#2b2f33", accentColor: "#8a9299", textColor: "#3b4147", paperColor: "#ffffff" } },
];

export const COLOR_FIELDS = { primaryColor: "สีหลัก (หัวเรื่อง ชื่อผู้บริจาค)", accentColor: "สีเน้น (กรอบ)", textColor: "สีข้อความ", paperColor: "สีพื้น" } as const;

const HEX = /^#[0-9a-f]{6}$/i;
export const MAX_BACKGROUND_BYTES = 3 * 1024 * 1024;

/** Reads and validates the design form. Returns null when any value is not one the form can produce. */
export function parseDesign(formData: FormData): CertificateDesign | null {
  const color = (name: keyof Colors) => {
    const value = formData.get(name);
    return typeof value === "string" && HEX.test(value) ? value.toLowerCase() : null;
  };
  const primaryColor = color("primaryColor"), accentColor = color("accentColor"), textColor = color("textColor"), paperColor = color("paperColor");
  const frameStyle = formData.get("frameStyle");
  const backgroundOpacity = Number(formData.get("backgroundOpacity"));
  if (!primaryColor || !accentColor || !textColor || !paperColor) return null;
  if (typeof frameStyle !== "string" || !Object.hasOwn(FRAME_STYLES, frameStyle)) return null;
  if (!Number.isInteger(backgroundOpacity) || backgroundOpacity < 5 || backgroundOpacity > 100) return null;
  return { primaryColor, accentColor, textColor, paperColor, frameStyle: frameStyle as FrameStyle, showLogo: formData.get("showLogo") === "on", backgroundOpacity };
}

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const value = parseInt(hex.slice(at, at + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, 1-21. */
export function contrast(a: string, b: string) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}
