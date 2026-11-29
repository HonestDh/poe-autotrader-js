import { app, BrowserWindow, ipcMain, Menu, Tray, nativeImage, screen } from 'electron';
import { spawn } from 'child_process';
import path from 'path';
import fs from 'fs';
import log from 'electron-log';
import {
  registerSettingsIpc,
  loadSettings,
  saveSettings,
  setSearchRegion,
  clearSearchRegion,
  AppSettings,
} from '../services/utils/config';
import { setFileLogging, setUiLogging, logEvent } from '../services/utils/logger';
import { findLiveTabs } from '../services/chrome/connector';
import { monitor } from '../services/chrome/websocket';
import { initMLDetector, getMLDetector } from '../services/ml/detector';
import { state } from '../services/state/global-state';
import { setupUpdater, checkForUpdates } from './updater';

// The GPU disk cache is not needed for this app and can fail to initialize
// (cache_util_win.cc / gpu_disk_cache errors) when several instances share it.
app.commandLine.appendSwitch('disable-gpu-shader-disk-cache');
app.commandLine.appendSwitch('disable-http-cache');

// Configure logging
log.transports.file.level = 'info';
log.transports.console.level = 'debug';
log.info('PoE AutoTrader starting...');

// Handle uncaught exceptions
process.on('uncaughtException', (error) => {
  log.error('Uncaught exception:', error);
  app.exit(1);
});

process.on('unhandledRejection', (reason) => {
  log.error('Unhandled rejection:', reason);
});

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let regionWindow: BrowserWindow | null = null;
let isQuitting = false;

const isDev = !app.isPackaged;

function applySettingsToState(settings: AppSettings): void {
  state.autotradeEnabled = settings.autotradeEnabled;
  state.teleportAnywayEnabled = settings.teleportAnywayEnabled;
  state.successPauseEnabled = settings.successPauseEnabled;
  state.pressF5AfterSuccess = settings.pressF5AfterSuccess;
  state.pressF5Delay = settings.pressF5Delay;
  state.selectedGame = settings.selectedGame;
  state.useMLDetector = settings.useMLDetector;
  state.fileLoggingEnabled = settings.fileLoggingEnabled;
  (state as unknown as Record<string, unknown>).randomDelayEnabled = settings.randomDelayEnabled;
  (state as unknown as Record<string, unknown>).randomDelayMin = settings.randomDelayMin;
  (state as unknown as Record<string, unknown>).randomDelayMax = settings.randomDelayMax;
}

function resolveRendererFile(name: string): string {
  return path.join(__dirname, '..', 'renderer', name);
}

function searchRegionLabel(settings: AppSettings): string {
  if (settings.searchRegionW === 0 || settings.searchRegionH === 0) {
    return 'Область поиска: весь экран';
  }
  return `Область поиска: (${settings.searchRegionX}, ${settings.searchRegionY}) ${settings.searchRegionW}×${settings.searchRegionH}`;
}

function setGame(game: 'poe' | 'poe2'): void {
  const current = loadSettings();
  current.selectedGame = game;
  state.selectedGame = game;
  saveSettings(current);
  mainWindow?.webContents.send('setting:changed', 'selectedGame', game);
  createMenu();
}

function openRegionSelector(): void {
  if (regionWindow && !regionWindow.isDestroyed()) {
    regionWindow.focus();
    return;
  }

  const primary = screen.getPrimaryDisplay();
  regionWindow = new BrowserWindow({
    x: primary.bounds.x,
    y: primary.bounds.y,
    width: primary.bounds.width,
    height: primary.bounds.height,
    frame: false,
    resizable: false,
    movable: false,
    fullscreen: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    transparent: true,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'region.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  regionWindow.setAlwaysOnTop(true, 'screen-saver');
  regionWindow.setMenuBarVisibility(false);
  regionWindow.on('closed', () => {
    regionWindow = null;
  });

  if (isDev) {
    regionWindow.loadURL('http://localhost:5173/region.html');
  } else {
    regionWindow.loadFile(resolveRendererFile('region.html'));
  }
}

ipcMain.on('region:selected', (_, rect: { x: number; y: number; w: number; h: number }) => {
  const settings = loadSettings();
  if (rect.w === 0 || rect.h === 0) {
    clearSearchRegion(settings);
    logEvent('main', '[REGION] Поиск по всему экрану');
  } else {
    setSearchRegion(settings, rect.x, rect.y, rect.w, rect.h);
    logEvent('main', `[REGION] Область (${rect.x}, ${rect.y}) ${rect.w}x${rect.h}`);
  }
  saveSettings(settings);
  createMenu();
  regionWindow?.close();
});

ipcMain.on('region:cancelled', () => regionWindow?.close());
ipcMain.on('region:select', () => openRegionSelector());

ipcMain.on('app:launch-chrome', () => {
  const chromePath = process.env['PROGRAMFILES']
    ? path.join(process.env['PROGRAMFILES'], 'Google', 'Chrome', 'Application', 'chrome.exe')
    : 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  const userDataDir = path.join(process.env['TEMP'] ?? app.getPath('temp'), 'chromedata');
  fs.mkdirSync(userDataDir, { recursive: true });

  try {
    spawn(chromePath, [
      '--remote-debugging-port=9222',
      '--remote-allow-origins=*',
      `--user-data-dir=${userDataDir}`,
    ], { detached: true, stdio: 'ignore' }).unref();
    logEvent('main', '[INFO] Chrome запущен с remote-debugging портом 9222');
  } catch (e) {
    logEvent('main', `[ERR] Не удалось запустить Chrome: ${e}`);
  }
});

function createWindow(): void {
  log.info('Creating main window...');

  mainWindow = new BrowserWindow({
    width: 520,
    height: 650,
    title: 'PoE AutoTrader',
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
    show: false,
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
    log.info('Main window shown');
  });

  if (isDev) {
    mainWindow.loadURL('http://localhost:5173');
    mainWindow.webContents.openDevTools();
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.on('close', (event) => {
    // Clicking the window X should fully quit the app, not hide to tray.
    if (!isQuitting) {
      app.quit();
    }
  });

  createMenu();
}

function createMenu(): void {
  const settings = loadSettings();

  const toggleItem = (
    label: string,
    settingKey: keyof AppSettings,
    stateKey: keyof typeof state,
  ): Electron.MenuItemConstructorOptions => ({
    label,
    type: 'checkbox',
    checked: Boolean(settings[settingKey]),
    click: (menuItem) => {
      const value = menuItem.checked;
      (state as unknown as Record<string, unknown>)[stateKey] = value;
      const current = loadSettings();
      (current as unknown as Record<string, unknown>)[settingKey] = value;
      saveSettings(current);
      mainWindow?.webContents.send('setting:changed', settingKey, value);
      setTimeout(() => createMenu(), 0);
    },
  });

  const separator: Electron.MenuItemConstructorOptions = { type: 'separator' };

  // Settings-only toggle: nothing to mirror into the runtime state.
  const settingsToggleItem = (
    label: string,
    settingKey: keyof AppSettings,
  ): Electron.MenuItemConstructorOptions => ({
    label,
    type: 'checkbox',
    checked: Boolean(settings[settingKey]),
    click: (menuItem) => {
      const value = menuItem.checked;
      const current = loadSettings();
      (current as unknown as Record<string, unknown>)[settingKey] = value;
      saveSettings(current);
      mainWindow?.webContents.send('setting:changed', settingKey, value);
      setTimeout(() => createMenu(), 0);
    },
  });

  const uiLoggingItem: Electron.MenuItemConstructorOptions = {
    label: 'Логи в программе…',
    click: () => mainWindow?.webContents.send('menu:pick-log-categories'),
  };

  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: 'Файл',
      submenu: [
        { label: 'Проверить обновления…', click: () => void checkForUpdates() },
        separator,
        { label: 'Выход', click: () => app.quit() },
      ],
    },
    {
      label: 'Инструменты',
      submenu: [
        {
          label: 'Игра',
          submenu: [
            {
              label: 'PoE 2',
              type: 'radio',
              checked: settings.selectedGame === 'poe2',
              click: () => setGame('poe2'),
            },
            {
              label: 'PoE 1',
              type: 'radio',
              checked: settings.selectedGame === 'poe',
              click: () => setGame('poe'),
            },
          ],
        },
        {
          label: 'Chrome (Debug)',
          click: () => mainWindow?.webContents.send('menu:launch-chrome'),
        },
      ],
    },
    {
      label: 'Настройки',
      submenu: [
        toggleItem('Teleport Anyway', 'teleportAnywayEnabled', 'teleportAnywayEnabled'),
        separator,
        toggleItem('ML-детектор', 'useMLDetector', 'useMLDetector'),
        toggleItem('Логирование в файл', 'fileLoggingEnabled', 'fileLoggingEnabled'),
        uiLoggingItem,
        separator,
        {
          label: `F5 задержка: ${settings.pressF5Delay / 1000}с`,
          click: () => {
            log.info('menu:pick-f5-delay dispatched');
            mainWindow?.webContents.send('menu:pick-f5-delay');
          },
        },
        {
          label: `ML порог: ${settings.mlConfidenceThreshold.toFixed(2)}`,
          click: () => {
            log.info('menu:pick-ml-threshold dispatched');
            mainWindow?.webContents.send('menu:pick-ml-threshold');
          },
        },
        separator,
        settingsToggleItem('Случайная задержка', 'randomDelayEnabled'),
        {
          label: `Задержка: ${settings.randomDelayMin}–${settings.randomDelayMax}мс`,
          click: () => mainWindow?.webContents.send('menu:pick-random-delay'),
        },
        separator,
        {
          label: searchRegionLabel(settings),
          click: () => mainWindow?.webContents.send('menu:select-region'),
        },
      ],
    },
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

function createTray(): void {
  // Create a simple 16x16 icon for tray
  const iconPath = isDev
    ? path.join(__dirname, '..', 'resources', 'icon.ico')
    : path.join(process.resourcesPath, 'icon.ico');

  // Use default icon if not found
  let trayIcon: Electron.NativeImage;
  try {
    trayIcon = nativeImage.createFromPath(iconPath);
    if (trayIcon.isEmpty()) {
      trayIcon = nativeImage.createEmpty();
    }
  } catch {
    trayIcon = nativeImage.createEmpty();
  }

  tray = new Tray(trayIcon);
  tray.setToolTip('PoE AutoTrader');

  const contextMenu = Menu.buildFromTemplate([
    { label: 'Показать', click: () => mainWindow?.show() },
    { label: 'Выход', click: () => app.quit() },
  ]);

  tray.setContextMenu(contextMenu);
  tray.on('double-click', () => mainWindow?.show());
}

// IPC Handlers
ipcMain.handle('app:get-version', () => app.getVersion());
ipcMain.handle('app:get-path', (_, name: 'userData' | 'logs' | 'exe') => app.getPath(name));

// Renderer-side settings changes (dialogs, numeric inputs) must refresh the
// application menu too, otherwise its labels keep stale values.
ipcMain.handle('menu:refresh', () => {
  setTimeout(() => createMenu(), 0);
  return true;
});

ipcMain.on('window:minimize', () => mainWindow?.minimize());
ipcMain.on('window:maximize', () => {
  if (mainWindow?.isMaximized()) mainWindow.unmaximize();
  else mainWindow?.maximize();
});
ipcMain.on('window:close', () => mainWindow?.close());

registerSettingsIpc();

// Rebuild the application menu whenever settings change so that the
// F5-delay / ML-threshold / region labels stay in sync.
ipcMain.on('settings:set', () => createMenu());

ipcMain.handle('chrome:get-tabs', async () => {
  const settings = loadSettings();
  return findLiveTabs(settings.selectedGame);
});

const monitorAborts = new Map<string, boolean>();

ipcMain.handle('chrome:start-monitor', async (_, tabId: string, wsUrl: string, liveUrl: string) => {
  const settings = loadSettings();
  monitorAborts.set(tabId, false);
  state.running = true;
  monitor(tabId, wsUrl, liveUrl, settings).catch(e => logEvent(tabId, `[ERR] monitor: ${e}`));
  return true;
});

ipcMain.handle('chrome:stop-monitor', async () => {
  state.running = false;
  state.resetSession();
  return true;
});

ipcMain.handle('ml:init', async () => {
  const settings = loadSettings();
  if (!settings.useMLDetector) {
    return { useML: false, initialized: true };
  }
  if (getMLDetector().isInitialized()) {
    return {
      useML: getMLDetector().isUsingML(),
      initialized: true,
    };
  }
  logEvent('main', '[ML] Инициализация модели...');
  const timeout = new Promise<void>((resolve) =>
    setTimeout(() => {
      logEvent('main', '[ML] Таймаут инициализации (30с), продолжаем с fallback');
      resolve();
    }, 30000)
  );
  await Promise.race([
    initMLDetector(settings.mlModelPath, settings.mlConfidenceThreshold).catch((e) =>
      logEvent('main', `[ML] Ошибка инициализации: ${e}`)
    ),
    timeout,
  ]);
  return {
    useML: getMLDetector().isUsingML(),
    initialized: getMLDetector().isInitialized(),
  };
});

ipcMain.handle('state:get', () => ({
  running: state.running,
  autotradeEnabled: state.autotradeEnabled,
  selectedGame: state.selectedGame,
}));

ipcMain.handle('state:set', (_, key: string, value: unknown) => {
  (state as unknown as Record<string, unknown>)[key] = value;
  const settings = loadSettings();
  const settingsKeys: Array<keyof AppSettings> = [
    'autotradeEnabled',
    'teleportAnywayEnabled',
    'successPauseEnabled',
    'pressF5AfterSuccess',
    'pressF5Delay',
    'teleportAnywayDelay',
    'successPauseDuration',
    'clickDelay',
    'searchInterval',
    'selectedGame',
    'useMLDetector',
    'mlConfidenceThreshold',
    'mlSearchFullScreen',
    'mlMinBoxSize',
    'mlMaxBoxSize',
    'mlSaveDebug',
    'fileLoggingEnabled',
    'logCategories',
    'searchRegionX',
    'searchRegionY',
    'searchRegionW',
    'searchRegionH',
    'randomDelayEnabled',
    'randomDelayMin',
    'randomDelayMax',
  ];
  if ((settingsKeys as string[]).includes(key)) {
    (settings as unknown as Record<string, unknown>)[key] = value;
  }
  saveSettings(settings);
  return true;
});

app.whenReady().then(() => {
  log.info('App ready');
  const settings = loadSettings();
  applySettingsToState(settings);
  setFileLogging(settings.fileLoggingEnabled);
  setUiLogging(settings.logCategories);
  createWindow();
  createTray();
  // При установке обновления окно не должно перехватить закрытие
  setupUpdater(() => { isQuitting = true; });

  if (settings.useMLDetector) {
    initMLDetector(settings.mlModelPath, settings.mlConfidenceThreshold)
      .then(() => {
        const detector = getMLDetector();
        logEvent('main', detector.isUsingML()
          ? '[ML] ONNX-модель загружена'
          : '[ML] Используется fallback-детектор');
      })
      .catch((e) => logEvent('main', `[ML] Ошибка инициализации: ${e}`));
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  isQuitting = true;
  log.info('App quitting...');
  state.running = false;
  state.resetSession();
  // Release the tray so the app can fully exit on Windows.
  if (tray) {
    tray.destroy();
    tray = null;
  }
});
