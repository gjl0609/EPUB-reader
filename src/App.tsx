import { useEffect, useState, type CSSProperties } from "react";
import { DEFAULT_SETTINGS, THEMES, type Settings } from "./types";
import { getSettings, saveSettings } from "./db";
import Shelf from "./Shelf";
import Reader from "./reader/Reader";

export default function App() {
  const [bookId, setBookId] = useState<string | null>(null);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);

  useEffect(() => {
    getSettings().then((s) => s && setSettings({ ...DEFAULT_SETTINGS, ...s }));
  }, []);

  const updateSettings = (patch: Partial<Settings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      void saveSettings(next);
      return next;
    });
  };

  const t = THEMES[settings.theme];
  const themeVars = {
    "--bg": t.bg, "--fg": t.fg, "--muted": t.muted,
    "--ui": t.ui, "--ui-fg": t.uiFg, "--border": t.border,
  } as CSSProperties;

  return (
    <div className="app" style={themeVars} data-theme={settings.theme}>
      {bookId
        ? <Reader key={bookId} bookId={bookId} settings={settings} onSettings={updateSettings} onBack={() => setBookId(null)} />
        : <Shelf onOpen={setBookId} settings={settings} onSettings={updateSettings} />}
    </div>
  );
}
