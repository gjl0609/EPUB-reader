import ePub, { type Book, type Contents, type Location, type Rendition } from "epubjs";
import { getLocations, saveLocations } from "../db";
import { THEMES, type Mark, type SearchHit, type Settings } from "../types";

export interface EngineEvents {
  onLocation: (loc: Location) => void;
  onSelected: (cfi: string, text: string, pos: { x: number; y: number }) => void;
  onMarkClicked: (cfi: string) => void;
  onImage: (src: string) => void;
  onKey: (e: KeyboardEvent) => void;
  onClick: (e: MouseEvent) => void;
  onLocationsReady: () => void;
}

const STYLE_ID = "leaf-reader-style";

/** 封装 epub.js 的全部细节：渲染、样式注入、标注、选区、搜索 */
export class ReaderEngine {
  book?: Book;
  rendition?: Rendition;
  private css = "";
  private settings?: Settings;
  private disposed = false;

  constructor(private host: HTMLElement, private events: EngineEvents) {}

  async open(blob: Blob, cfi: string | undefined, settings: Settings, bookId: string) {
    this.book = ePub(await blob.arrayBuffer());
    await this.book.ready;
    if (this.disposed) return;
    this.rendition = this.book.renderTo(this.host, {
      width: "100%",
      height: "100%",
      flow: "paginated",
      spread: "none",
    });
    this.bind();
    this.applySettings(settings);
    await this.rendition.display(cfi);
    if (this.disposed) return;

    // 位置表生成很慢：首次后台生成并缓存，之后打开直接 load，进度条立即可用
    try {
      const cached = await getLocations(bookId);
      if (this.disposed) return;
      if (cached) {
        this.book.locations.load(cached);
        this.events.onLocationsReady();
        return;
      }
    } catch { /* 缓存不可用时退回重新生成 */ }

    this.book.locations.generate(800).then(() => {
      if (this.disposed) return;
      try { void saveLocations(bookId, this.book!.locations.save()); } catch { /* 忽略写入失败 */ }
      this.events.onLocationsReady();
    }).catch(() => {});
  }

  private bind() {
    const r = this.rendition!;
    r.on("relocated", (loc: Location) => this.events.onLocation(loc));
    r.on("selected", (cfi: string, contents: Contents) => {
      const sel = contents.window.getSelection();
      const text = sel?.toString().trim() ?? "";
      if (!text || !sel || sel.rangeCount === 0) return;
      const rect = sel.getRangeAt(0).getBoundingClientRect();
      const iframe = contents.document.defaultView?.frameElement as HTMLIFrameElement | null;
      const base = iframe?.getBoundingClientRect();
      const host = this.host.getBoundingClientRect();
      // 工具条用 position:fixed 定位在视口坐标系，不要再减去 host 偏移
      this.events.onSelected(cfi, text, {
        x: (base?.left ?? host.left) + rect.left + rect.width / 2,
        y: (base?.top ?? host.top) + rect.top,
      });
    });
    r.on("markClicked", (cfi: string) => this.events.onMarkClicked(cfi));
    r.on("keydown", (e: KeyboardEvent) => this.events.onKey(e));
    r.on("click", (e: MouseEvent) => this.events.onClick(e));
    // 标注按章节重绘后要重新修正 marks-pane 生成的 SVG（下划线颜色 / rect 描边）
    r.hooks.render.register(() => requestAnimationFrame(() => this.decorateMarks()));
    r.hooks.content.register((contents: Contents) => {
      this.injectStyle(contents.document);
      const doc = contents.document;
      const onImage = (e: Event) => {
        const t = e.target as HTMLElement | null;
        if (t?.tagName === "IMG") {
          if (e.type === "contextmenu") e.preventDefault();
          this.events.onImage((t as HTMLImageElement).src);
        }
      };
      doc.addEventListener("click", onImage);
      doc.addEventListener("contextmenu", onImage);
    });
  }

  private buildCss(s: Settings) {
    const t = THEMES[s.theme];
    const family = s.fontFamily ? `font-family: ${s.fontFamily} !important;` : "";
    return `
      /* 让 iframe 内容透明，标注 SVG 才能置于文字下方而不糊字；底色由 .reader-stage 提供 */
      html, body { background: transparent !important; color: ${t.fg} !important; }
      body {
        ${family}
        font-size: ${s.fontSize}px !important;
        line-height: ${s.lineHeight} !important;
        text-align: justify;
        word-wrap: break-word;
        -webkit-hyphens: auto; hyphens: auto;
      }
      p, div, li, blockquote, dd, dt, td, span {
        font-size: 1em !important; line-height: inherit !important;
      }
      h1, h2, h3, h4, h5, h6 { line-height: 1.35 !important; }
      img, svg { max-width: 100% !important; height: auto !important; }
      a { color: ${t.fg} !important; }
      ::selection { background: rgba(74, 144, 226, .34) !important; }
      .${"epubjs-hl"}, .epubjs-ul { cursor: pointer; }
    `;
  }

  private injectStyle(doc: Document) {
    let style = doc.getElementById(STYLE_ID);
    if (!style) {
      style = doc.createElement("style");
      style.id = STYLE_ID;
      doc.head.appendChild(style);
    }
    style.textContent = this.css;
  }

  applySettings(s: Settings) {
    const changedMargin = this.settings && this.settings.margin !== s.margin;
    this.settings = s;
    this.css = this.buildCss(s);
    if (!this.rendition) return;
    const contents = this.rendition.getContents() as unknown as Contents[];
    contents.forEach((c) => this.injectStyle(c.document));
    const stage = this.host.parentElement;
    if (stage) stage.style.padding = `0 ${s.margin}px`;
    if (changedMargin) {
      requestAnimationFrame(() => {
        if (this.rendition && this.host.clientWidth) {
          this.rendition.resize(this.host.clientWidth, this.host.clientHeight);
        }
      });
    }
  }

  addMark(mark: Mark) {
    const r = this.rendition;
    if (!r) return;
    // underline 的 <g> 不能带 stroke：marks-pane 的点击区 rect 会继承它描成"框"
    const styles = mark.type === "highlight"
      ? { fill: mark.color, "fill-opacity": "0.42" }
      : { stroke: "none", "stroke-opacity": "0", "mix-blend-mode": "normal" };
    const fn = mark.type === "highlight" ? r.annotations.highlight : r.annotations.underline;
    fn.call(r.annotations, mark.cfi,
      { id: mark.id, color: mark.color, type: mark.type }, undefined, "leaf-mark", styles);
    this.decorateMarks();
  }

  /** 修正 marks-pane 生成的 SVG：下划线是彩色细线，高亮是无描边的色块 */
  private decorateMarks() {
    this.host.querySelectorAll<SVGGElement>('g[ref="leaf-mark"]').forEach((g) => {
      const color = g.dataset.color || "#f0c33c";
      if (g.dataset.type === "underline") {
        g.removeAttribute("stroke");
        g.removeAttribute("stroke-width");
        g.removeAttribute("stroke-opacity");
        g.querySelectorAll("rect").forEach((rect) => rect.setAttribute("stroke", "none"));
        g.querySelectorAll("line").forEach((line) => {
          line.setAttribute("stroke", color);
          line.setAttribute("stroke-width", "2");
          line.setAttribute("stroke-opacity", "0.95");
        });
      } else {
        g.querySelectorAll("rect").forEach((rect) => {
          rect.setAttribute("fill", color);
          rect.setAttribute("stroke", "none");
        });
      }
    });
  }

  removeMark(mark: Mark) {
    this.rendition?.annotations.remove(mark.cfi, mark.type);
  }

  clearSelection() {
    const contents = this.rendition?.getContents() as unknown as Contents[] | undefined;
    contents?.forEach((c) => c.window.getSelection()?.removeAllRanges());
  }

  next() { void this.rendition?.next(); }
  prev() { void this.rendition?.prev(); }
  display(target: string) { void this.rendition?.display(target); }

  cfiFromPercentage(p: number): string | undefined {
    return this.book?.locations.cfiFromPercentage(p);
  }

  currentCfi(): string | undefined {
    return this.rendition?.location?.start?.cfi;
  }

  currentHref(): string | undefined {
    return this.rendition?.location?.start?.href;
  }

  currentExcerpt(): string {
    const contents = this.rendition?.getContents() as unknown as Contents[] | undefined;
    for (const c of contents ?? []) {
      const doc = c.document;
      const text = (doc?.querySelector("p")?.textContent || doc?.body?.textContent || "")
        .replace(/\s+/g, " ").trim();
      if (text) return text.slice(0, 80);
    }
    return "";
  }

  currentPercentage(): number {
    const loc = this.rendition?.location;
    if (!loc) return 0;
    if (this.book?.locations.length()) {
      const exact = this.book.locations.percentageFromCfi(loc.start.cfi);
      if (exact != null) return exact;
    }
    return this.estimatePercentage();
  }

  /** 位置表未就绪时按 spine 章节 + 章内页序立即估算，避免进度显示为 0 */
  private estimatePercentage(): number {
    const loc = this.rendition?.location;
    const spine = this.book?.spine;
    if (!loc || !spine) return 0;
    const first = Number(spine.first().index);
    const last = Number(spine.last().index);
    const index = Number(loc.start.index);
    if (![first, last, index].every(Number.isFinite)) return 0;
    const total = Math.max(1, last - first + 1);
    const d = loc.start.displayed as { page?: number; total?: number } | undefined;
    const within = d?.total && d.total > 1 ? Math.min(1, ((d.page ?? 1) - 1) / d.total) : 0;
    return Math.min(1, Math.max(0, (index - first + within) / total));
  }

  toc(): Array<{ href: string; label: string }> {
    const out: Array<{ href: string; label: string }> = [];
    const walk = (items: any[], depth = 0) => {
      for (const item of items ?? []) {
        out.push({ href: item.href, label: `${"　".repeat(depth)}${item.label?.trim() || "未命名章节"}` });
        if (item.subitems?.length) walk(item.subitems, depth + 1);
      }
    };
    walk(this.book?.navigation?.toc ?? []);
    return out;
  }

  chapterOf(href?: string): string {
    if (!href) return "";
    const clean = (s: string) => s.split("#")[0];
    const target = clean(href);
    let best = "";
    for (const item of this.toc()) {
      if (clean(item.href) === target) return item.label.trim();
      if (target.includes(clean(item.href)) || clean(item.href).includes(target)) best = item.label.trim();
    }
    return best || (this.rendition?.location?.start?.href ? "正文" : "");
  }

  async search(query: string): Promise<SearchHit[]> {
    const q = query.trim();
    if (!q || !this.book) return [];
    const hits: SearchHit[] = [];
    const tasks: Promise<void>[] = [];
    this.book.spine.each((section: any) => {
      tasks.push(
        Promise.resolve(section.load(this.book!.load.bind(this.book)))
          .then(() => {
            const found = section.find(q) as Array<{ cfi: string; excerpt: string }>;
            const chapter = this.chapterOf(section.href);
            for (const f of found.slice(0, 12)) {
              if (hits.length < 200) hits.push({ cfi: f.cfi, excerpt: f.excerpt, chapter });
            }
            section.unload();
          })
          .catch(() => {}),
      );
    });
    await Promise.all(tasks);
    return hits;
  }

  destroy() {
    this.disposed = true;
    this.rendition?.destroy();
    this.book?.destroy();
    this.rendition = undefined;
    this.book = undefined;
  }
}
