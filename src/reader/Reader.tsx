import { useEffect, useRef, useState } from "react";
import type { Location } from "epubjs";
import { getBook, getBookFile, listBookmarks, listMarks, removeBookmark, removeMark, saveBookmark, saveMark, touchBook } from "../db";
import { copyText, downloadBlob } from "../epub";
import { MARK_COLORS, type BookMeta, type Bookmark, type Mark, type MarkType, type SearchHit, type Settings } from "../types";
import { ReaderEngine } from "./engine";
import { ImageViewer, MarkMenu, SelectionBar, SidePanel, type PanelCtx, type PanelTab, type TocItem } from "./Ui";

interface Props {
  bookId: string;
  settings: Settings;
  onSettings: (p: Partial<Settings>) => void;
  onBack: () => void;
}

type Selection = { cfi: string; text: string; x: number; y: number };

export default function Reader({ bookId, settings, onSettings, onBack }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<ReaderEngine | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const marksRef = useRef<Mark[]>([]);
  const saveTimer = useRef<number | undefined>(undefined);
  const keyHandler = useRef<(e: KeyboardEvent) => void>(() => {});

  const [meta, setMeta] = useState<BookMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [panel, setPanel] = useState<PanelTab | null>(null);
  const [toc, setToc] = useState<TocItem[]>([]);
  const [marks, setMarks] = useState<Mark[]>([]);
  marksRef.current = marks;
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [markMode, setMarkMode] = useState<MarkType>("highlight");
  const [activeMark, setActiveMark] = useState<Mark | null>(null);
  const [image, setImage] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [chapter, setChapter] = useState("");
  const [locationsReady, setLocationsReady] = useState(false);
  const [toolbar, setToolbar] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [toast, setToast] = useState("");

  function notify(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(""), 2200);
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [m, blob, mk, bm] = await Promise.all([
        getBook(bookId), getBookFile(bookId), listMarks(bookId), listBookmarks(bookId),
      ]);
      if (cancelled) return;
      if (!m || !blob) { setError("书籍文件已丢失，请回到书架重新导入"); setLoading(false); return; }
      setMeta(m); setMarks(mk); setBookmarks(bm); setProgress(m.progress);
      const engine = new ReaderEngine(hostRef.current!, {
        onLocation: (loc: Location) => {
          const p = engineRef.current?.currentPercentage() ?? loc.start.percentage ?? 0;
          setProgress(p);
          setChapter(engineRef.current?.chapterOf(loc.start.href) ?? "");
          const cfi = loc.start.cfi;
          window.clearTimeout(saveTimer.current);
          saveTimer.current = window.setTimeout(() => void touchBook(bookId, cfi, p), 600);
        },
        onSelected: (cfi, text, pos) => { setSelection({ cfi, text, ...pos }); setActiveMark(null); },
        onMarkClicked: (cfi) => {
          const found = marksRef.current.find((x) => x.cfi === cfi);
          if (found) setActiveMark(found);
        },
        onImage: (src) => setImage(src),
        onKey: (e) => keyHandler.current(e),
        onClick: (e) => {
          const t = e.target as Element | null;
          if (t?.closest?.("a") || t?.tagName === "IMG" || t?.closest?.("svg")) return;
          if (e.view?.getSelection?.()?.toString()) return;
          setSelection(null);
          const w = hostRef.current?.clientWidth ?? window.innerWidth;
          if (e.clientX < w * 0.28) engineRef.current?.prev();
          else if (e.clientX > w * 0.72) engineRef.current?.next();
          else setToolbar((v) => !v);
        },
        onLocationsReady: () => {
          setLocationsReady(true);
          const engine = engineRef.current;
          const p = engine?.currentPercentage() ?? 0;
          setProgress(p);
          const cfi = engine?.currentCfi();
          if (cfi) void touchBook(bookId, cfi, p);
        },
      });
      engineRef.current = engine;
      try {
        await engine.open(blob, m.cfi, settingsRef.current);
        if (cancelled) return;
        setToc(engine.toc());
        mk.forEach((a) => engine.addMark(a));
      } catch (err) {
        setError(`打开失败：${String(err)}`);
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
      window.clearTimeout(saveTimer.current);
      engineRef.current?.destroy();
      engineRef.current = null;
    };
  }, [bookId]);

  useEffect(() => { engineRef.current?.applySettings(settings); }, [settings]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (!q || !engineRef.current) { setHits([]); setSearching(false); return; }
    setSearching(true);
    const timer = window.setTimeout(async () => {
      const res = await engineRef.current!.search(q);
      setHits(res);
      setSearching(false);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const goto = (target: string) => {
    engineRef.current?.display(target);
    setPanel(null); setSelection(null); setActiveMark(null);
  };

  const addMark = async (color: string, type: MarkType) => {
    if (!selection) return;
    const mark: Mark = {
      id: crypto.randomUUID(), bookId, cfi: selection.cfi, text: selection.text,
      color, type, chapter, createdAt: Date.now(),
    };
    await saveMark(mark);
    setMarks((prev) => [...prev, mark]);
    engineRef.current?.addMark(mark);
    engineRef.current?.clearSelection();
    setSelection(null);
    notify("已添加标注");
  };

  const updateMark = async (m: Mark, patch: Partial<Mark>) => {
    const next = { ...m, ...patch };
    if (next.color === m.color && next.type === m.type) return;
    engineRef.current?.removeMark(m);
    await saveMark(next);
    setMarks((prev) => prev.map((x) => (x.id === m.id ? next : x)));
    engineRef.current?.addMark(next);
    setActiveMark(next);
  };

  const deleteMark = async (id: string) => {
    const m = marks.find((x) => x.id === id);
    if (!m) return;
    engineRef.current?.removeMark(m);
    await removeMark(id);
    setMarks((prev) => prev.filter((x) => x.id !== id));
    setActiveMark(null);
  };

  const addBookmark = async () => {
    const engine = engineRef.current;
    const cfi = engine?.currentCfi();
    if (!engine || !cfi) return;
    const b: Bookmark = {
      id: crypto.randomUUID(), bookId, cfi,
      chapter: engine.chapterOf(engine.currentHref()),
      excerpt: engine.currentExcerpt(), note: "", createdAt: Date.now(),
    };
    await saveBookmark(b);
    setBookmarks((prev) => [b, ...prev]);
    setPanel("bookmarks");
    notify("已添加书签");
  };

  const exportMarks = () => {
    const body = marks.map((m) => `- **${m.type === "highlight" ? "高亮" : "下划线"}** · ${m.chapter || "正文"}\n  > ${m.text}`).join("\n\n");
    downloadBlob(new Blob([`# 《${meta?.title ?? "书籍"}》标注\n\n${body || "（暂无标注）"}\n`],
      { type: "text/markdown;charset=utf-8" }), `${meta?.title ?? "标注"}-标注.md`);
  };

  keyHandler.current = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
    if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === " ") {
      e.preventDefault(); engineRef.current?.next();
    } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
      e.preventDefault(); engineRef.current?.prev();
    } else if (e.key.toLowerCase() === "b" && !e.ctrlKey && !e.metaKey) {
      void addBookmark();
    } else if (e.key === "Escape") {
      setPanel(null); setSelection(null); setActiveMark(null); setImage(null);
    }
  };

  useEffect(() => {
    const h = (e: KeyboardEvent) => keyHandler.current(e);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  const panelCtx: PanelCtx = {
    tab: panel ?? "toc", setTab: setPanel, close: () => setPanel(null),
    toc, marks, bookmarks, settings, onSettings, onGoto: goto,
    onAddBookmark: () => void addBookmark(),
    onDeleteBookmark: (id) => { void removeBookmark(id); setBookmarks((p) => p.filter((b) => b.id !== id)); },
    onSaveBookmark: (b) => { void saveBookmark(b); setBookmarks((p) => p.map((x) => (x.id === b.id ? b : x))); },
    onDeleteMark: (id) => void deleteMark(id),
    onSaveMark: (m) => void updateMark(marks.find((x) => x.id === m.id) ?? m, { color: m.color }),
    onExportMarks: exportMarks,
    searchQuery, setSearchQuery, hits, searching,
  };

  return (
    <div className="reader">
      <header className={`reader-top ${toolbar ? "" : "hidden"}`}>
        <button className="btn ghost" onClick={onBack}>← 书架</button>
        <div className="reader-title"><strong title={meta?.title}>{meta?.title ?? "载入中"}</strong><small>{chapter}</small></div>
        <div className="top-actions">
          {(["toc", "bookmarks", "marks", "search", "settings"] as PanelTab[]).map((t) => (
            <button key={t} className={`btn ghost ${panel === t ? "on" : ""}`} onClick={() => setPanel(panel === t ? null : t)}>
              {{ toc: "目录", bookmarks: "书签", marks: "标注", search: "搜索", settings: "设置" }[t]}
            </button>
          ))}
        </div>
      </header>

      <div className="reader-stage">
        <div className="epub-host" ref={hostRef} />
        {loading && <div className="center-hint">正在打开书籍…</div>}
        {error && <div className="center-hint error">{error}</div>}
      </div>

      <footer className={`reader-bottom ${toolbar ? "" : "hidden"}`}>
        <button className="btn ghost" onClick={() => engineRef.current?.prev()}>← 上一页</button>
        <div className="progress-wrap">
          <input type="range" min="0" max="100" value={Math.round(progress * 100)} disabled={!locationsReady}
            onChange={(e) => {
              const p = +e.target.value / 100;
              const cfi = engineRef.current?.cfiFromPercentage(p);
              if (cfi) engineRef.current?.display(cfi);
              setProgress(p);
            }} />
          <small>{locationsReady ? `${Math.round(progress * 100)}%` : "正在计算全书进度…"}</small>
        </div>
        <button className="btn ghost" onClick={() => engineRef.current?.next()}>下一页 →</button>
      </footer>

      {selection && <SelectionBar sel={selection} mode={markMode} setMode={setMarkMode}
        onAdd={(c, t) => void addMark(c, t)} onCopy={() => { void copyText(selection.text); notify("文字已复制"); }}
        onClose={() => { setSelection(null); engineRef.current?.clearSelection(); }} />}

      {activeMark && <MarkMenu mark={activeMark}
        onChange={(patch) => void updateMark(activeMark, patch)}
        onDelete={() => void deleteMark(activeMark.id)}
        onCopy={() => { void copyText(activeMark.text); notify("文字已复制"); }}
        onClose={() => setActiveMark(null)} />}

      {image && <ImageViewer src={image} onClose={() => setImage(null)} />}
      {panel && <SidePanel ctx={panelCtx} />}
      {toast && <div className="toast">{toast}</div>}
      {!toolbar && <button className="toolbar-toggle" onClick={() => setToolbar(true)}>显示工具栏</button>}
      <div className="legend" title="标注颜色">{MARK_COLORS.map((c) => <i key={c.value} style={{ background: c.value }} />)}</div>
    </div>
  );
}
