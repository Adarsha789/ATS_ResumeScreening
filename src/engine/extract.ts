/** PDF / DOCX / TXT text extraction. */
import { ExtractionError, MAX_EXTRACT_CHARS, normalizeDocument } from "./text";

const startsWith = (data: Uint8Array, bytes: number[]) => bytes.every((b, i) => data[i] === b);

/** Return "pdf", "docx" or "txt" from magic bytes (the extension is only a hint). */
export function sniffKind(data: Uint8Array, filename = ""): "pdf" | "docx" | "txt" {
  if (startsWith(data, [0x25, 0x50, 0x44, 0x46])) return "pdf"; // %PDF
  if (startsWith(data, [0x50, 0x4b, 0x03, 0x04])) return "docx"; // zip; the DOCX parser validates it
  if (filename.toLowerCase().endsWith(".txt")) return "txt";
  throw new ExtractionError("Unsupported file type. Upload a PDF, DOCX or TXT file.");
}

async function extractPdf(data: Uint8Array): Promise<string> {
  const { extractText } = await import("unpdf");
  try {
    const pages = Array.from({ length: 30 }, (_, i) => i + 1); // first 30 pages, like the Python engine
    const { text } = await extractText(new Uint8Array(data), { mergePages: false, pages });
    return text.join("\n");
  } catch (err) {
    if ((err as Error)?.name === "PasswordException") throw new ExtractionError("This PDF is password protected.");
    throw new ExtractionError("Could not read this PDF. It may be damaged.");
  }
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", apos: "'" };
const htmlText = (html: string) =>
  html
    .replace(/<br\s*\/?>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(amp|lt|gt|quot|#39|apos);/g, (_, e: string) => ENTITIES[e])
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)));

async function extractDocx(data: Uint8Array): Promise<string> {
  try {
    const mammoth = await import("mammoth");
    const { value: html } = await mammoth.convertToHtml({ buffer: Buffer.from(data) }, { ignoreEmptyParagraphs: false });
    // Like python-docx: body paragraphs first, then each table row as "cell | cell".
    const tables: string[] = [];
    const body = html.replace(/<table>[\s\S]*?<\/table>/g, (table) => {
      for (const row of table.match(/<tr>[\s\S]*?<\/tr>/g) ?? []) {
        const cells = row.match(/<t[dh][^>]*>[\s\S]*?<\/t[dh]>/g) ?? [];
        tables.push(cells.map((c) => htmlText(c.replace(/<\/p>\s*<p>/g, "\n"))).join(" | "));
      }
      return "";
    });
    const paragraphs = (body.match(/<(p|h[1-6]|li)[^>]*>[\s\S]*?<\/\1>/g) ?? []).map(htmlText);
    return [...paragraphs, ...tables].join("\n");
  } catch {
    throw new ExtractionError("Could not read this DOCX file.");
  }
}

export async function extractText(data: Uint8Array, filename = ""): Promise<string> {
  const kind = sniffKind(data, filename);
  let raw: string;
  if (kind === "pdf") raw = await extractPdf(data);
  else if (kind === "docx") raw = await extractDocx(data);
  else raw = new TextDecoder("utf-8", { fatal: false, ignoreBOM: true }).decode(data).replaceAll("�", "");
  return normalizeDocument(raw).slice(0, MAX_EXTRACT_CHARS);
}
