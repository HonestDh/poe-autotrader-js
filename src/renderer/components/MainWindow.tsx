import React, { useState, useEffect, useCallback } from 'react';
import Checkboxes, { type SettingsShape } from './Checkboxes';
import LogTabs from './LogTabs';
import PingIndicator from './PingIndicator';
import { LOG_CATEGORIES, ALL_LOG_CATEGORY_IDS } from '@services/utils/log-categories';

interface Tab {
  id: string;
  url: string;
  wsUrl: string;
}

interface AppSettingsState {
  autotradeEnabled: boolean;
  teleportAnywayEnabled: boolean;
  teleportAnywayDelay: number;
  successPauseEnabled: boolean;
  successPauseDuration: number;
  pressF5AfterSuccess: boolean;
  pressF5Delay: number;
  clickDelay: number;
  searchInterval: number;
  useMLDetector: boolean;
  mlConfidenceThreshold: number;
  mlSearchFullScreen: boolean;
  mlMinBoxSize: number;
  mlMaxBoxSize: number;
  mlSaveDebug: boolean;
  fileLoggingEnabled: boolean;
  logCategories: string[];
  selectedGame: 'poe' | 'poe2';
  searchRegionX: number;
  searchRegionY: number;
  searchRegionW: number;
  searchRegionH: number;
  randomDelayEnabled: boolean;
  randomDelayMin: number;
  randomDelayMax: number;
}

const DEFAULT_SETTINGS: AppSettingsState = {
  autotradeEnabled: false,
  teleportAnywayEnabled: false,
  teleportAnywayDelay: 150,
  successPauseEnabled: false,
  successPauseDuration: 10000,
  pressF5AfterSuccess: false,
  pressF5Delay: 5000,
  clickDelay: 10000,
  searchInterval: 20,
  useMLDetector: true,
  mlConfidenceThreshold: 0.5,
  mlSearchFullScreen: true,
  mlMinBoxSize: 30,
  mlMaxBoxSize: 300,
  mlSaveDebug: false,
  fileLoggingEnabled: false,
  logCategories: ALL_LOG_CATEGORY_IDS,
  selectedGame: 'poe2',
  searchRegionX: 0,
  searchRegionY: 0,
  searchRegionW: 0,
  searchRegionH: 0,
  randomDelayEnabled: false,
  randomDelayMin: 20,
  randomDelayMax: 200,
};

const MAIN: 'main' = 'main';

const PRIMARY_TOGGLES = ['autotradeEnabled', 'successPauseEnabled'] as const;

interface PromptSpec {
  title: string;
  label: string;
  min: number;
  max: number;
  step: number;
  initial: number;
  apply: (value: number) => void;
  second?: {
    label: string;
    min: number;
    max: number;
    step: number;
    initial: number;
    apply: (value: number) => void;
  };
}

const PromptDialog: React.FC<{ spec: PromptSpec; onClose: () => void }> = ({ spec, onClose }) => {
  const [value, setValue] = useState(String(spec.initial));
  const [secondValue, setSecondValue] = useState(String(spec.second?.initial ?? 0));

  const submit = () => {
    const parsed = Number(value.replace(',', '.'));
    if (Number.isFinite(parsed)) {
      spec.apply(Math.min(spec.max, Math.max(spec.min, parsed)));
    }
    if (spec.second) {
      const parsedSecond = Number(secondValue.replace(',', '.'));
      if (Number.isFinite(parsedSecond)) {
        spec.second.apply(Math.min(spec.second.max, Math.max(spec.second.min, parsedSecond)));
      }
    }
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-title">{spec.title}</div>
        <label className="field">
          {spec.label}
          <input
            type="number"
            autoFocus
            min={spec.min}
            max={spec.max}
            step={spec.step}
            value={value}
            onChange={e => setValue(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') submit();
              if (e.key === 'Escape') onClose();
            }}
          />
        </label>
        {spec.second && (
          <label className="field">
            {spec.second.label}
            <input
              type="number"
              min={spec.second.min}
              max={spec.second.max}
              step={spec.second.step}
              value={secondValue}
              onChange={e => setSecondValue(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') submit();
                if (e.key === 'Escape') onClose();
              }}
            />
          </label>
        )}
        <div className="modal-actions">
          <button className="btn btn-ghost" onClick={onClose}>Отмена</button>
          <button className="btn btn-accent" onClick={submit}>Применить</button>
        </div>
      </div>
    </div>
  );
};

const LogCategoriesDialog: React.FC<{
  enabled: string[];
  onApply: (categories: string[]) => void;
  onClose: () => void;
}> = ({ enabled, onApply, onClose }) => {
  const [selected, setSelected] = useState<string[]>(enabled);

  const toggle = (id: string): void => {
    setSelected(prev => prev.includes(id) ? prev.filter(v => v !== id) : [...prev, id]);
  };

  const apply = (): void => {
    onApply(selected);
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal modal-log-categories" onClick={e => e.stopPropagation()}>
        <div className="modal-title">Логи в программе</div>
        <div className="log-categories-grid">
          {LOG_CATEGORIES.map(category => (
            <label key={category.id} className="log-category">
              <input
                type="checkbox"
                checked={selected.includes(category.id)}
                onChange={() => toggle(category.id)}
              />
              <span>{category.label}</span>
            </label>
          ))}
        </div>
        <div className="modal-actions">
          <button className="btn btn-ghost" onClick={onClose}>Отмена</button>
          <button className="btn btn-accent" onClick={apply}>Применить</button>
        </div>
      </div>
    </div>
  );
};

const MainWindow: React.FC = () => {
  const [running, setRunning] = useState(false);
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [logs, setLogs] = useState<Record<string, string[]>>({});
  const [connectionStatus, setConnectionStatus] = useState<'waiting' | 'connecting' | 'connected' | 'disconnected'>('waiting');
  const [settings, setSettings] = useState<AppSettingsState>(DEFAULT_SETTINGS);
  const [prompt, setPrompt] = useState<PromptSpec | null>(null);
  const [showLogCategories, setShowLogCategories] = useState(false);
  // Real detector state from the main process — `settings.useMLDetector` is
  // just the checkbox; this is whether the ONNX model actually loaded.
  const [mlActive, setMlActive] = useState(false);

  const addLog = useCallback((tabId: string, message: string) => {
    setLogs(prev => {
      const MAX_LOG_LINES = 500;
      const next = [...(prev[tabId] || []), `[${new Date().toLocaleTimeString()}] ${message}`];
      return { ...prev, [tabId]: next.length > MAX_LOG_LINES ? next.slice(-MAX_LOG_LINES) : next };
    });
  }, []);

  useEffect(() => {
    window.electron?.invoke('settings:load').then((loaded) => {
      if (!loaded) return;
      setSettings(prev => ({ ...prev, ...(loaded as Partial<AppSettingsState>) }));
      window.electron?.invoke('state:get').then((stateSnapshot) => {
        if (!stateSnapshot) return;
        const snapshot = stateSnapshot as { running?: boolean };
        if (typeof snapshot.running === 'boolean') setRunning(snapshot.running);
      });
    });
  }, []);

  const handleStart = useCallback(async () => {
    if (running) {
      await window.electron?.invoke('chrome:stop-monitor');
      setRunning(false);
      setConnectionStatus('waiting');
      addLog(MAIN, '[INFO] Остановка мониторинга...');
      return;
    }

    setConnectionStatus('connecting');
    addLog(MAIN, '[INFO] Подключение к Chrome...');

    const foundTabs = (await window.electron?.invoke('chrome:get-tabs') as Tab[] | null) ?? [];
    if (!foundTabs.length) {
      addLog(MAIN, '[ERR] Live-вкладки не найдены. Откройте Chrome с live-search.');
      setConnectionStatus('disconnected');
      return;
    }

    setTabs(foundTabs);
    setActiveTabId(foundTabs[0].id);
    const mlResult = await window.electron?.invoke('ml:init') as { useML?: boolean } | null;
    setMlActive(!!mlResult?.useML);
    await window.electron?.invoke('state:set', 'autotradeEnabled', settings.autotradeEnabled);

    for (const tab of foundTabs) {
      await window.electron?.invoke('chrome:start-monitor', tab.id, tab.wsUrl, tab.url);
    }

    setRunning(true);
    setConnectionStatus('connected');
    addLog(MAIN, `[INFO] Мониторинг запущен (${foundTabs.length} вкладок)`);
  }, [running, settings.autotradeEnabled, addLog]);

  // 'model' = ONNX loaded, 'fallback' = checkbox on but model failed to load,
  // 'off' = checkbox off.
  const mlStatus = settings.useMLDetector
    ? (mlActive
        ? { value: 'model', label: 'YOLO' }
        : { value: 'fallback', label: 'Fallback' })
    : { value: 'off', label: 'выключен' };

  const handleToggleSetting = useCallback((key: keyof AppSettingsState | keyof SettingsShape, value: boolean | number | string | string[]) => {
    setSettings(prev => ({ ...prev, [key]: value }));
    window.electron?.invoke('settings:set', key, value);
    window.electron?.invoke('menu:refresh');
  }, []);

  useEffect(() => {
    const unsubscribeLog = window.electron?.on('log:entry', (entry: unknown) => {
      const item = entry as { tabId: string; time: string; text: string; coords: string };
      const line = item.coords ? `${item.time}\t${item.text}\t${item.coords}` : `${item.time}\t${item.text}`;
      setLogs(prev => {
        const MAX_LOG_LINES = 500;
        const next = [...(prev[item.tabId] || []), line];
        return { ...prev, [item.tabId]: next.length > MAX_LOG_LINES ? next.slice(-MAX_LOG_LINES) : next };
      });
    });
    return () => unsubscribeLog?.();
  }, []);

  useEffect(() => {
    const unsubscribeMenu = window.electron?.onMenuAction((action) => {
      switch (action) {
        case 'launch-chrome':
          window.electron?.launchChrome();
          addLog(MAIN, '[INFO] Chrome запускается с remote-debugging...');
          break;
        case 'select-region':
          window.electron?.openRegionSelector();
          break;
        case 'pick-f5-delay': {
          setPrompt({
            title: 'Задержка перед нажатием F5',
            label: 'Секунды после клика',
            min: 0.5,
            max: 60,
            step: 0.5,
            initial: settings.pressF5Delay / 1000,
            apply: (value) => handleToggleSetting('pressF5Delay', value * 1000),
          });
          break;
        }
        case 'pick-ml-threshold': {
          setPrompt({
            title: 'ML порог уверенности',
            label: 'Минимальная уверенность детекции',
            min: 0,
            max: 1,
            step: 0.05,
            initial: settings.mlConfidenceThreshold,
            apply: (value) => handleToggleSetting('mlConfidenceThreshold', value),
          });
          break;
        }
        case 'pick-random-delay': {
          setPrompt({
            title: 'Границы случайной задержки',
            label: 'Минимум (мс)',
            min: 0,
            max: 60000,
            step: 1,
            initial: settings.randomDelayMin,
            apply: (value) => handleToggleSetting('randomDelayMin', Math.round(value)),
            second: {
              label: 'Максимум (мс)',
              min: 0,
              max: 60000,
              step: 1,
              initial: settings.randomDelayMax,
              apply: (value) => handleToggleSetting('randomDelayMax', Math.round(value)),
            },
          });
          break;
        }
        case 'pick-log-categories':
          setShowLogCategories(true);
          break;
      }
    });

    const unsubscribeSettings = window.electron?.onSettingToggle((setting, value) => {
      if (setting === 'teleportAnyway') handleToggleSetting('teleportAnywayEnabled', value);
    });

    const unsubscribeChanged = window.electron?.on('setting:changed', (key, value) => {
      setSettings(prev => ({ ...prev, [key as keyof AppSettingsState]: value as boolean | number | string | string[] }));
    });

    return () => {
      unsubscribeMenu?.();
      unsubscribeSettings?.();
      unsubscribeChanged?.();
    };
  }, [addLog, handleToggleSetting]);

  return (
    <div className="main-window">
      <header className="header-row">
        <div className="app-brand">
          <div className="app-logo">◆</div>
          <div>
            <div className="app-title">PoEAT</div>
          </div>
        </div>
        <div className="header-actions">
          <PingIndicator status={connectionStatus} />
          <button
            className={`btn ${running ? 'btn-error' : 'btn-success'}`}
            onClick={handleStart}
          >
            {running ? '■ Остановить' : '▶ Запустить'}
          </button>
        </div>
      </header>

      <section className="settings-panel">
        <div className="setting-block">
          <Checkboxes
            settings={settings}
            onToggle={handleToggleSetting}
            keys={PRIMARY_TOGGLES}
          />
        </div>
        <div className="setting-block">
          <div className="setting-row">
            <label className="field">
              <span className="field-label">Поиск</span>
              <input
                type="number"
                min={1}
                max={60}
                value={settings.clickDelay / 1000}
                onChange={(e) => handleToggleSetting('clickDelay', Number(e.target.value) * 1000)}
              />
              с
            </label>
            <label className="field">
              <span className="field-label">Пауза</span>
              <input
                type="number"
                min={0}
                step={1}
                value={settings.successPauseDuration / 1000}
                onChange={(e) => handleToggleSetting('successPauseDuration', Math.max(0, Number(e.target.value)) * 1000)}
              />
              с
            </label>
          </div>
        </div>
      </section>

      <div className="tabs-container">
        <LogTabs tabs={tabs} activeTabId={activeTabId} logs={logs} onTabSelect={setActiveTabId} />
      </div>

      <footer className="status-bar">
        <div className="status-group">
          <span className="status-item">
            <span className="status-key">Версия</span>
            <span className="status-value">1.0.0</span>
          </span>
          <span className="status-item">
            <span className="status-key">{tabs.length} вкладок</span>
          </span>
        </div>
        <div className="status-group">
          <span className="status-item">
            <span className="status-key">Игра</span>
            <span className="status-value">{settings.selectedGame === 'poe2' ? 'PoE 2' : 'PoE 1'}</span>
          </span>
          <span className="status-item">
            <span className="status-key">ML</span>
            <span className={mlStatus.value === 'model' ? 'status-value online' : mlStatus.value === 'fallback' ? 'status-value warn' : 'status-value offline'}>
              {mlStatus.label}
            </span>
          </span>
        </div>
      </footer>

      {prompt && <PromptDialog spec={prompt} onClose={() => setPrompt(null)} />}
      {showLogCategories && (
        <LogCategoriesDialog
          enabled={settings.logCategories}
          onApply={(categories) => handleToggleSetting('logCategories', categories)}
          onClose={() => setShowLogCategories(false)}
        />
      )}
    </div>
  );
};

export default MainWindow;
