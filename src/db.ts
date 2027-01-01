import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { BookMeta, Bookmark, Mark, Settings } from "./types";

interface ReaderDB extends DBSchema {
  books: { key: string; value: BookMeta };
  files: { key: string; value: Blob };
  marks: { key: string; value: Mark; indexes: { "by-book": string } };
  bookmarks: { key: string; value: Bookmark; indexes: { "by-book": string } };
  kv: { key: string; value: any };
}

let connection: Promise<IDBPDatabase<ReaderDB>> | null = null;

function db() {
  if (!connection) {
    connection = openDB<ReaderDB>("leaf-reader", 1, {
      upgrade(d) {
        d.createObjectStore("books", { keyPath: "id" });
        d.createObjectStore("files");
        const marks = d.createObjectStore("marks", { keyPath: "id" });
        marks.createIndex("by-book", "bookId");
        const bookmarks = d.createObjectStore("bookmarks", { keyPath: "id" });
        bookmarks.createIndex("by-book", "bookId");
        d.createObjectStore("kv");
      },
    });
  }
  return connection;
}

export async function listBooks(): Promise<BookMeta[]> {
  const all = await (await db()).getAll("books");
  return all.sort((a, b) => b.lastReadAt - a.lastReadAt);
}

export async function getBook(id: string) {
  return (await db()).get("books", id);
}

export async function saveBook(meta: BookMeta, file: Blob) {
  const d = await db();
  const tx = d.transaction(["books", "files"], "readwrite");
  await tx.objectStore("books").put(meta);
  await tx.objectStore("files").put(file, meta.id);
  await tx.done;
}

export async function getBookFile(id: string) {
  return (await db()).get("files", id);
}

export async function deleteBook(id: string) {
  const d = await db();
  const tx = d.transaction(["books", "files", "marks", "bookmarks", "kv"], "readwrite");
  await tx.objectStore("books").delete(id);
  await tx.objectStore("files").delete(id);
  await tx.objectStore("kv").delete(`locations:${id}`);
  for (const store of ["marks", "bookmarks"] as const) {
    const idx = tx.objectStore(store).index("by-book");
    let cursor = await idx.openCursor(id);
    while (cursor) {
      await cursor.delete();
      cursor = await cursor.continue();
    }
  }
  await tx.done;
}

export async function touchBook(id: string, cfi: string, progress: number) {
  const d = await db();
  const meta = await d.get("books", id);
  if (!meta) return;
  // 位置表尚未就绪时不要用一个临时的 0 覆盖已有进度
  const next = progress > 0 ? progress : meta.progress;
  await d.put("books", { ...meta, cfi, progress: next, lastReadAt: Date.now() });
}

/** 位置表生成很慢，生成一次后缓存，下次打开书籍立即恢复精确进度 */
export async function getLocations(bookId: string): Promise<string | undefined> {
  return (await db()).get("kv", `locations:${bookId}`);
}

export async function saveLocations(bookId: string, json: string) {
  await (await db()).put("kv", json, `locations:${bookId}`);
}

export async function listMarks(bookId: string): Promise<Mark[]> {
  const all = await (await db()).getAllFromIndex("marks", "by-book", bookId);
  return all.sort((a, b) => a.createdAt - b.createdAt);
}

export async function saveMark(mark: Mark) {
  await (await db()).put("marks", mark);
}

export async function removeMark(id: string) {
  await (await db()).delete("marks", id);
}

export async function listBookmarks(bookId: string): Promise<Bookmark[]> {
  const all = await (await db()).getAllFromIndex("bookmarks", "by-book", bookId);
  return all.sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveBookmark(b: Bookmark) {
  await (await db()).put("bookmarks", b);
}

export async function removeBookmark(id: string) {
  await (await db()).delete("bookmarks", id);
}

export async function getSettings(): Promise<Settings | undefined> {
  return (await db()).get("kv", "settings");
}

export async function saveSettings(s: Settings) {
  await (await db()).put("kv", s, "settings");
}

export async function exportBackup(): Promise<string> {
  const d = await db();
  const [books, marks, bookmarks, settings] = await Promise.all([
    d.getAll("books"), d.getAll("marks"),
    d.getAll("bookmarks"), d.get("kv", "settings"),
  ]);
  const blobToData = (b: Blob) => new Promise<string>((resolve) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.readAsDataURL(b);
  });
  const keys = await d.getAllKeys("files");
  const files = await Promise.all(keys.map(async (key) => ({
    key,
    data: await blobToData((await d.get("files", key))!),
  })));
  return JSON.stringify({ version: 1, books, marks, bookmarks, settings, files });
}

export async function importBackup(json: string) {
  const data = JSON.parse(json);
  const d = await db();
  const files: Array<{ key: string; blob: Blob }> = [];
  for (const f of data.files ?? []) {
    files.push({ key: f.key, blob: await (await fetch(f.data)).blob() });
  }
  const tx = d.transaction(["books", "files", "marks", "bookmarks", "kv"], "readwrite");
  for (const b of data.books ?? []) await tx.objectStore("books").put(b);
  for (const m of data.marks ?? []) await tx.objectStore("marks").put(m);
  for (const b of data.bookmarks ?? []) await tx.objectStore("bookmarks").put(b);
  if (data.settings) await tx.objectStore("kv").put(data.settings, "settings");
  for (const f of files) await tx.objectStore("files").put(f.blob, f.key);
  await tx.done;
}
