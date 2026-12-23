import ePub, { type Book, type Contents, type Location, type Rendition } from "epubjs";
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

  async open(blob: Blob, cfi: string | undefined, settings: Settings) {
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
    // 位置表用于全书百分比与进度条跳转，后台生成不阻塞阅读
    this.book.locations.generate(800).then(() => {
      if (!this.disposed) this.events.onLocationsReady();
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
      this.events.onSelected(cfi, text, {
        x: (base?.left ?? host.left) + rect.left + rect.width / 2 - host.left,
        y: (base?.top ?? host.top) + rect.top - host.top,
      });
    });
    r.on("markClicked", (cfi: string) => this.events.onMarkClicked(cfi));
    r.on("keydown", (e: KeyboardEvent) => this.events.onKey(e));
    r.on("click", (e: MouseEvent) => this.events.onClick(e));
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
      html, body { background: ${t.bg} !important; color: ${t.fg} !important; }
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
    const styles = mark.type === "highlight"
      ? { fill: mark.color, "fill-opacity": "0.36", "mix-blend-mode": "multiply" }
      : { stroke: mark.color, "stroke-opacity": "0.95", "stroke-width": "2", "mix-blend-mode": "multiply" };
    const fn = mark.type === "highlight" ? r.annotations.highlight : r.annotations.underline;
    fn.call(r.annotations, mark.cfi, { id: mark.id }, undefined, "leaf-mark", styles);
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
    const cfi = this.currentCfi();
    if (!cfi || !this.book?.locations.length()) return 0;
    return this.book.locations.percentageFromCfi(cfi);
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
