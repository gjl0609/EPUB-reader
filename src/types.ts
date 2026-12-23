export type MarkType = "highlight" | "underline";

export interface BookMeta {
  id: string;
  title: string;
  author: string;
  cover?: string;
  fileName: string;
  size: number;
  addedAt: number;
  lastReadAt: number;
  progress: number;
  cfi?: string;
}

export interface Mark {
  id: string;
  bookId: string;
  cfi: string;
  text: string;
  color: string;
  type: MarkType;
  chapter: string;
  createdAt: number;
}

export interface Bookmark {
  id: string;
  bookId: string;
  cfi: string;
  chapter: string;
  excerpt: string;
  note: string;
  createdAt: number;
}

export type ThemeName = "light" | "sepia" | "dark";

export interface Settings {
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  margin: number;
  theme: ThemeName;
}

export interface SearchHit {
  cfi: string;
  excerpt: string;
  chapter: string;
}

export const MARK_COLORS = [
  { name: "黄", value: "#f0c33c" },
  { name: "绿", value: "#4fb883" },
  { name: "蓝", value: "#4a90e2" },
  { name: "粉", value: "#e8729b" },
  { name: "紫", value: "#9b7ae0" },
];

export const FONTS = [
  { name: "系统默认", value: "" },
  { name: "宋体 / 衬线", value: "Georgia, 'Songti SC', 'SimSun', 'Noto Serif CJK SC', serif" },
  { name: "黑体 / 无衬线", value: "'PingFang SC', 'Microsoft YaHei', 'Noto Sans CJK SC', system-ui, sans-serif" },
  { name: "等宽", value: "'Cascadia Code', Consolas, 'Courier New', monospace" },
];

export const THEMES: Record<ThemeName, { name: string; bg: string; fg: string; muted: string; ui: string; uiFg: string; border: string }> = {
  light: { name: "日间", bg: "#faf8f3", fg: "#2c2a26", muted: "#8b857a", ui: "#ffffff", uiFg: "#2c2a26", border: "#e8e3d9" },
  sepia: { name: "羊皮纸", bg: "#f2e5cd", fg: "#4a3a29", muted: "#8b7457", ui: "#f7eeda", uiFg: "#4a3a29", border: "#ddd0b4" },
  dark: { name: "夜间", bg: "#1c1d1f", fg: "#d6d3cc", muted: "#8b8a86", ui: "#26272a", uiFg: "#d6d3cc", border: "#3a3b3f" },
};

export const DEFAULT_SETTINGS: Settings = {
  fontFamily: "",
  fontSize: 18,
  lineHeight: 1.75,
  margin: 28,
  theme: "light",
};
