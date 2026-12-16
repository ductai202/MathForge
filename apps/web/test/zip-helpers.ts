import { strToU8, zipSync } from "fflate";

export const t = (text: string) => [{ type: "text", text }];

export function examJson(code: string, images: string[] = [], title = `Đề ${code}`) {
  return {
    format: "ttc-exam/v1",
    exam: { title, code },
    groups: [],
    questions: [
      {
        type: "short_answer",
        number: 1,
        content: [...t("Câu 1"), ...images.map((src) => ({ type: "image", src }))],
        answer: "1",
      },
    ],
  };
}

export function makeZip(files: Record<string, unknown>, name = "bundle.zip"): File {
  const input: Record<string, Uint8Array> = {};
  for (const [k, v] of Object.entries(files)) {
    input[k] = v instanceof Uint8Array ? v : strToU8(typeof v === "string" ? v : JSON.stringify(v));
  }
  return new File([zipSync(input) as BlobPart], name, { type: "application/zip" });
}
