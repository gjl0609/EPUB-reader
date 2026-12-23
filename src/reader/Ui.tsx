import { useState } from "react";
import type { Bookmark, Mark, MarkType, SearchHit, Settings } from "../types";
import { DEFAULT_SETTINGS, FONTS, MARK_COLORS, THEMES } from "../types";
import { copyImage, downloadBlob } from "../epub";

export type PanelTab = "toc" | "marks" | "bookmarks" | "search" | "settings";
export interface TocItem { href: string; label: string }

export interface PanelCtx {
  tab: PanelTab;
  setTab: (t: PanelTab) => void;
  close: () => void;
  toc: TocItem[];
  marks: Mark[];
  bookmarks: Bookmark[];
  settings: Settings;
  onSettings: (p: Partial<Settings>) => void;
  onGoto: (target: string) => void;
  onAddBookmark: () => void;
  onDeleteBookmark: (id: string) => void;
  onSaveBookmark: (b: Bookmark) => void;
  onDeleteMark: (id: string) => void;
  onSaveMark: (m: Mark) => void;
  onExportMarks: () => void;
  searchQuery: string;
  setSearchQuery: (v: string) => void;
  hits: SearchHit[];
  searching: boolean;
}

function ColorRow({ value, onPick }: { value: string; onPick: (c: string) => void }) {
  return (
    <div className="color-row">
      {MARK_COLORS.map((c) => (
        <button key={c.value} title={c.name} aria-label={c.name}
          className={`color-dot ${value === c.value ? "on" : ""}`}
          style={{ background: c.value }} onClick={() => onPick(c.value)} />
      ))}
    </div>
  );
}

export function SelectionBar({ sel, mode, setMode, onAdd, onCopy, onClose }: {
  sel: { cfi: string; text: string; x: number; y: number };
  mode: MarkType;
  setMode: (m: MarkType) => void;
  onAdd: (c: string, t: MarkType) => void;
  onCopy: () => void;
  onClose: () => void;
}) {
  return (
    <div className="selection-bar" style={{ left: `clamp(160px, ${sel.x}px, calc(100% - 160px))`, top: `max(62px, ${sel.y - 10}px)` }}>
      <div className="selection-main">
        <button className="mini" onClick={onCopy}>复制</button>
        <span className="sep" />
        <ColorRow value="" onPick={(c) => onAdd(c, mode)} />
        <span className="sep" />
        <button className="mini" onClick={() => setMode(mode === "highlight" ? "underline" : "highlight")}>
          {mode === "highlight" ? "高亮 ▾" : "下划线 ▾"}
        </button>
        <button className="mini close" onClick={onClose}>×</button>
      </div>
    </div>
  );
}

export function MarkMenu({ mark, onChange, onDelete, onCopy, onClose }: {
  mark: Mark;
  onChange: (patch: Partial<Mark>) => void;
  onDelete: () => void;
  onCopy: () => void;
  onClose: () => void;
}) {
  return (
    <div className="overlay" onClick={onClose}>
      <div className="mark-menu" onClick={(e) => e.stopPropagation()}>
        <p className="mark-quote">“{mark.text.slice(0, 120)}{mark.text.length > 120 ? "…" : ""}”</p>
        <small>{mark.chapter || "正文"}</small>
        <ColorRow value={mark.color} onPick={(color) => onChange({ color })} />
        <div className="row">
          <button className={`btn small ${mark.type === "highlight" ? "primary" : ""}`} onClick={() => onChange({ type: "highlight" })}>高亮</button>
          <button className={`btn small ${mark.type === "underline" ? "primary" : ""}`} onClick={() => onChange({ type: "underline" })}>下划线</button>
          <button className="btn small" onClick={onCopy}>复制文字</button>
          <button className="btn small danger" onClick={onDelete}>删除</button>
        </div>
      </div>
    </div>
  );
}

export function ImageViewer({ src, onClose }: { src: string; onClose: () => void }) {
  const [tip, setTip] = useState("");
  const doCopy = async () => {
    try { await copyImage(src); setTip("图片已复制到剪贴板"); }
    catch { setTip("复制失败，可改用「另存为」"); }
  };
  const doSave = async () => {
    const blob = await (await fetch(src)).blob();
    const ext = blob.type.split("/")[1]?.replace("jpeg", "jpg") || "png";
    downloadBlob(blob, `插图-${Date.now()}.${ext}`);
  };
  return (
    <div className="overlay" onClick={onClose}>
      <div className="image-viewer" onClick={(e) => e.stopPropagation()}>
        <img src={src} alt="书中插图" />
        <div className="row">
          <button className="btn small" onClick={doCopy}>复制图片</button>
          <button className="btn small" onClick={doSave}>另存为</button>
          <button className="btn small" onClick={onClose}>关闭</button>
        </div>
        {tip && <small className="tip">{tip}</small>}
      </div>
    </div>
  );
}

const TABS: Array<{ key: PanelTab; label: string }> = [
  { key: "toc", label: "目录" }, { key: "bookmarks", label: "书签" },
  { key: "marks", label: "标注" }, { key: "search", label: "搜索" },
  { key: "settings", label: "设置" },
];

export function SidePanel({ ctx }: { ctx: PanelCtx }) {
  const [filter, setFilter] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const s = ctx.settings;
  const shownMarks = filter ? ctx.marks.filter((m) => m.color === filter) : ctx.marks;

  return (
    <>
      <div className="panel-mask" onClick={ctx.close} />
      <aside className="side-panel">
        <nav className="panel-tabs">
          {TABS.map((t) => <button key={t.key} className={ctx.tab === t.key ? "on" : ""} onClick={() => ctx.setTab(t.key)}>{t.label}</button>)}
          <button className="panel-close" onClick={ctx.close}>×</button>
        </nav>

        <div className="panel-body">
          {ctx.tab === "toc" && (
            <ul className="list">
              {ctx.toc.length ? ctx.toc.map((item, i) => (
                <li key={i}><button onClick={() => ctx.onGoto(item.href)}>{item.label}</button></li>
              )) : <li className="hint">本书没有目录</li>}
            </ul>
          )}

          {ctx.tab === "bookmarks" && (
            <>
              <button className="btn primary wide" onClick={ctx.onAddBookmark}>+ 为当前页添加书签</button>
              <ul className="list cards">
                {ctx.bookmarks.map((b) => (
                  <li key={b.id}>
                    <button className="card-main" onClick={() => ctx.onGoto(b.cfi)}>
                      <strong>{b.chapter || "正文"}</strong>
                      <span>{b.note || b.excerpt || "（无摘录）"}</span>
                      <small>{new Date(b.createdAt).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}</small>
                    </button>
                    {editing === b.id ? (
                      <div className="row tight">
                        <input autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder="写点备注" />
                        <button className="mini" onClick={() => { ctx.onSaveBookmark({ ...b, note }); setEditing(null); }}>保存</button>
                      </div>
                    ) : (
                      <div className="row tight">
                        <button className="mini" onClick={() => { setEditing(b.id); setNote(b.note); }}>备注</button>
                        <button className="mini" onClick={() => ctx.onDeleteBookmark(b.id)}>删除</button>
                      </div>
                    )}
                  </li>
                ))}
                {!ctx.bookmarks.length && <li className="hint">还没有书签，翻到想记的页面点上方按钮</li>}
              </ul>
            </>
          )}

          {ctx.tab === "marks" && (
            <>
              <div className="panel-tools">
                <ColorRow value={filter ?? ""} onPick={(c) => setFilter(filter === c ? null : c)} />
                <button className="mini" onClick={ctx.onExportMarks}>导出</button>
              </div>
              <ul className="list cards">
                {shownMarks.map((m) => (
                  <li key={m.id} style={{ borderLeft: `3px solid ${m.color}` }}>
                    <button className="card-main" onClick={() => ctx.onGoto(m.cfi)}>
                      <span>“{m.text.slice(0, 160)}{m.text.length > 160 ? "…" : ""}”</span>
                      <small>{m.type === "highlight" ? "高亮" : "下划线"} · {m.chapter || "正文"}</small>
                    </button>
                    <div className="row tight">
                      <ColorRow value={m.color} onPick={(color) => ctx.onSaveMark({ ...m, color })} />
                      <button className="mini" onClick={() => ctx.onDeleteMark(m.id)}>删除</button>
                    </div>
                  </li>
                ))}
                {!shownMarks.length && <li className="hint">选中正文文字即可添加高亮或下划线</li>}
              </ul>
            </>
          )}

          {ctx.tab === "search" && (
            <>
              <input className="search-input wide" autoFocus placeholder="输入要查找的词句"
                value={ctx.searchQuery} onChange={(e) => ctx.setSearchQuery(e.target.value)} />
              {ctx.searching && <p className="hint">正在全书检索…</p>}
              <ul className="list cards">
                {ctx.hits.map((h, i) => (
                  <li key={i}><button className="card-main" onClick={() => ctx.onGoto(h.cfi)}>
                    <span>{h.excerpt}</span><small>{h.chapter || "正文"}</small>
                  </button></li>
                ))}
                {ctx.searchQuery && !ctx.searching && !ctx.hits.length && <li className="hint">没有找到匹配内容</li>}
              </ul>
            </>
          )}

          {ctx.tab === "settings" && (
            <div className="settings">
              <label>主题
                <div className="theme-switch wide">
                  {(Object.keys(THEMES) as Array<keyof typeof THEMES>).map((k) => (
                    <button key={k} className={s.theme === k ? "on" : ""} onClick={() => ctx.onSettings({ theme: k })}>{THEMES[k].name}</button>
                  ))}
                </div>
              </label>
              <label>字体
                <select value={s.fontFamily} onChange={(e) => ctx.onSettings({ fontFamily: e.target.value })}>
                  {FONTS.map((f) => <option key={f.name} value={f.value}>{f.name}</option>)}
                </select>
              </label>
              <label>字号 <b>{s.fontSize}px</b>
                <input type="range" min="14" max="30" step="1" value={s.fontSize} onChange={(e) => ctx.onSettings({ fontSize: +e.target.value })} />
              </label>
              <label>行距 <b>{s.lineHeight.toFixed(2)}</b>
                <input type="range" min="1.3" max="2.4" step="0.05" value={s.lineHeight} onChange={(e) => ctx.onSettings({ lineHeight: +e.target.value })} />
              </label>
              <label>页边距 <b>{s.margin}px</b>
                <input type="range" min="0" max="80" step="4" value={s.margin} onChange={(e) => ctx.onSettings({ margin: +e.target.value })} />
              </label>
              <button className="btn wide" onClick={() => ctx.onSettings(DEFAULT_SETTINGS)}>恢复默认</button>
              <p className="hint">设置会应用到所有书籍并自动保存。</p>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
