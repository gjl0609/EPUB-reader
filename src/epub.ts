import ePub from "epubjs";
import type { BookMeta } from "./types";

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.readAsDataURL(blob);
  });
}

export async function readBookMeta(file: File): Promise<Omit<BookMeta, "id">> {
  const buffer = await file.arrayBuffer();
  const book = ePub(buffer);
  await book.ready;
  const md = await book.loaded.metadata;
  let cover: string | undefined;
  try {
    const url = await book.coverUrl();
    if (url) cover = await blobToDataUrl(await (await fetch(url)).blob());
  } catch { /* 无封面是常态 */ }
  const result: Omit<BookMeta, "id"> = {
    title: String(md.title || file.name.replace(/\.epub$/i, "")),
    author: String(md.creator || "未知作者"),
    cover,
    fileName: file.name,
    size: file.size,
    addedAt: Date.now(),
    lastReadAt: Date.now(),
    progress: 0,
  };
  book.destroy();
  return result;
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "absolute";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
}

export async function copyImage(src: string) {
  const blob = await (await fetch(src)).blob();
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
  bitmap.close();
  const png = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/png"));
  if (!png) throw new Error("图片转换失败");
  await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
