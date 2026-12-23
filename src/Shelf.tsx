import { useEffect, useMemo, useRef, useState } from "react";
import { deleteBook, exportBackup, importBackup, listBooks, saveBook } from "./db";
import { readBookMeta, downloadBlob } from "./epub";
import { THEMES, type BookMeta, type Settings, type ThemeName } from "./types";

interface Props {
  onOpen: (id: string) => void;
  settings: Settings;
  onSettings: (patch: Partial<Settings>) => void;
}

export default function Shelf({ onOpen, settings, onSettings }: Props) {
  const [books, setBooks] = useState<BookMeta[]>([]);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);
  const backupRef = useRef<HTMLInputElement>(null);

  const refresh = () => void listBooks().then(setBooks);
  useEffect(refresh, []);
  useEffect(() => { folderRef.current?.setAttribute("webkitdirectory", ""); }, []);

  const shown = useMemo(() => books.filter((b) =>
    `${b.title} ${b.author} ${b.fileName}`.toLowerCase().includes(query.toLowerCase().trim())), [books, query]);

  async function importFiles(files: FileList | null) {
    if (!files) return;
    const list = Array.from(files).filter((f) => /\.epub$/i.test(f.name));
    if (!list.length) { setNotice("没有找到 .epub 文件"); return; }
    let added = 0, skipped = 0;
    for (const file of list) {
      setBusy(`正在导入 ${file.name}`);
      try {
        if (books.some((b) => b.fileName === file.name && b.size === file.size)) { skipped++; continue; }
        const meta = await readBookMeta(file);
        await saveBook({ ...meta, id: crypto.randomUUID() }, file);
        added++;
      } catch (e) {
        console.error(e);
        setNotice(`${file.name} 解析失败，可能不是有效的 epub`);
      }
    }
    setBusy("");
    setNotice(`导入完成：新增 ${added} 本${skipped ? `，跳过重复 ${skipped} 本` : ""}`);
    refresh();
  }

  async function doExport() {
    setBusy("正在生成备份");
    const json = await exportBackup();
    downloadBlob(new Blob([json], { type: "application/json" }), `叶读备份-${new Date().toISOString().slice(0, 10)}.json`);
    setBusy("");
    setNotice("备份已导出");
  }

  async function doImportBackup(file: File | undefined) {
    if (!file) return;
    setBusy("正在恢复备份");
    try { await importBackup(await file.text()); setNotice("备份已恢复"); refresh(); }
    catch { setNotice("备份文件无法识别"); }
    setBusy("");
  }

  async function remove(id: string, title: string) {
    if (!window.confirm(`从书架移除《${title}》？标注和书签也会一并删除。`)) return;
    await deleteBook(id);
    refresh();
  }

  return (
    <div className="shelf">
      <header className="shelf-head">
        <div className="brand">
          <span className="brand-mark">叶</span>
          <div>
            <h1>叶读</h1>
            <p>本地电子书阅读器</p>
          </div>
        </div>
        <div className="shelf-actions">
          <button className="btn primary" onClick={() => folderRef.current?.click()}>导入文件夹</button>
          <button className="btn" onClick={() => fileRef.current?.click()}>选择 epub</button>
          <button className="btn ghost" onClick={doExport}>导出备份</button>
          <button className="btn ghost" onClick={() => backupRef.current?.click()}>恢复备份</button>
          <div className="theme-switch" title="切换主题">
            {(Object.keys(THEMES) as ThemeName[]).map((k) => (
              <button key={k} className={settings.theme === k ? "on" : ""}
                onClick={() => onSettings({ theme: k })}>{THEMES[k].name}</button>
            ))}
          </div>
        </div>
      </header>

      <div className="shelf-sub">
        <input className="search-input" placeholder="搜索书名、作者、文件名…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <span className="count">共 {books.length} 本</span>
      </div>

      {(busy || notice) && <div className="banner">{busy || notice}</div>}

      {!books.length ? (
        <div className="empty">
          <div className="empty-icon">叶</div>
          <h2>书架还是空的</h2>
          <p>点击「导入文件夹」，选择存放 epub 的目录；书籍会保存在本机，之后离线也能阅读。</p>
          <button className="btn primary" onClick={() => folderRef.current?.click()}>开始导入</button>
        </div>
      ) : !shown.length ? (
        <div className="empty"><p>没有匹配的书籍</p></div>
      ) : (
        <div className="grid">
          {shown.map((b) => (
            <div className="book-card" key={b.id} onClick={() => onOpen(b.id)}>
              <div className="cover">
                {b.cover ? <img src={b.cover} alt="" /> : <span>{b.title.slice(0, 1)}</span>}
                <button className="cover-del" title="移除" onClick={(e) => { e.stopPropagation(); void remove(b.id, b.title); }}>×</button>
              </div>
              <div className="book-info">
                <h3 title={b.title}>{b.title}</h3>
                <p title={b.author}>{b.author}</p>
                <div className="progress-track"><i style={{ width: `${Math.round(b.progress * 100)}%` }} /></div>
                <small>{b.progress > 0 ? `已读 ${Math.round(b.progress * 100)}%` : "未开始"}</small>
              </div>
            </div>
          ))}
        </div>
      )}

      <input ref={fileRef} type="file" accept=".epub,application/epub+zip" multiple hidden
        onChange={(e) => { void importFiles(e.target.files); e.target.value = ""; }} />
      <input ref={folderRef} type="file" multiple hidden
        onChange={(e) => { void importFiles(e.target.files); e.target.value = ""; }} />
      <input ref={backupRef} type="file" accept=".json,application/json" hidden
        onChange={(e) => { void doImportBackup(e.target.files?.[0]); e.target.value = ""; }} />
    </div>
  );
}
