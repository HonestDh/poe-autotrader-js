// Обновления через GitHub Releases.
//
// Своего сервера нет: electron-builder при сборке кладёт установщик и
// latest.yml в релиз репозитория, а программа читает latest.yml оттуда
// через electron-updater и по кнопке в меню «Файл» предлагает обновиться.

import { app, dialog } from 'electron';
import type { AppUpdater, UpdateInfo } from 'electron-updater';
import log from 'electron-log';

let updater: AppUpdater | null = null;
let onBeforeInstall: () => void = () => {};

// Разметка из тела релиза на экране не нужна — делаем короткий текст
function plainNotes(notes: UpdateInfo['releaseNotes']): string | undefined {
  if (!notes) return undefined;
  const text = Array.isArray(notes)
    ? notes.map((n) => (n && n.note) || '').join('\n')
    : String(notes);
  const clean = text
    .replace(/<[^>]+>/g, ' ')
    .replace(/[*_`#>]/g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 10)
    .join('\n')
    .slice(0, 800);
  return clean || undefined;
}

// Технические сообщения electron-updater переводим на понятный язык
function describeError(error: unknown): string {
  const raw = String((error as Error)?.message || error || '');
  if (/ENOTFOUND|EAI_AGAIN|ENETUNREACH|getaddrinfo/i.test(raw)) return 'Нет подключения к интернету';
  if (/ETIMEDOUT|timeout/i.test(raw)) return 'Сервер обновлений не ответил. Попробуйте позже';
  if (/404/.test(raw)) return 'Обновления не найдены: релиз ещё не опубликован';
  if (/403|rate limit/i.test(raw)) return 'GitHub временно ограничил запросы. Попробуйте позже';
  if (/ENOSPC/i.test(raw)) return 'Недостаточно места на диске для загрузки обновления';
  if (/sha512|checksum|signature/i.test(raw)) return 'Файл обновления повреждён. Загрузка отменена';
  if (/app-update\.yml/i.test(raw)) return 'Обновления доступны только в установленной версии программы';
  return raw || 'Неизвестная ошибка обновления';
}

function infoBox(message: string, detail?: string): void {
  dialog.showMessageBox({
    type: 'info',
    message,
    detail,
    buttons: ['OK'],
    noLink: true,
  });
}

function init(): AppUpdater {
  if (updater) return updater;

  // eslint-disable-next-line @typescript-eslint/no-var-requires
  updater = (require('electron-updater') as typeof import('electron-updater')).autoUpdater;
  const au = updater!;

  // Качаем не в фоне, а по согласию пользователя
  au.autoDownload = false;
  // Если скачали, но не установили — поставится при выходе
  au.autoInstallOnAppQuit = true;
  au.logger = log;

  au.on('update-available', async (info) => {
    const { response } = await dialog.showMessageBox({
      type: 'info',
      message: `Доступна новая версия ${info.version}`,
      detail: plainNotes(info.releaseNotes),
      buttons: ['Скачать', 'Позже'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    });
    if (response === 0) {
      au.downloadUpdate().catch((e) => infoBox('Ошибка загрузки обновления', describeError(e)));
    }
  });

  au.on('update-not-available', () => {
    infoBox('Обновлений нет', `У вас последняя версия: ${app.getVersion()}`);
  });

  au.on('update-downloaded', async (info) => {
    const { response } = await dialog.showMessageBox({
      type: 'info',
      message: `Версия ${info.version} загружена`,
      detail: 'Установить сейчас? Программа перезапустится.',
      buttons: ['Установить и перезапустить', 'При выходе'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    });
    if (response === 0) {
      onBeforeInstall();
      // setImmediate — чтобы диалог успел закрыться до выхода процесса
      setImmediate(() => au.quitAndInstall(true, true));
    }
  });

  au.on('error', (error) => infoBox('Ошибка обновления', describeError(error)));

  return au;
}

/** Проверка обновлений по нажатию пункта меню. */
export async function checkForUpdates(): Promise<void> {
  if (!app.isPackaged) {
    infoBox('Обновления доступны только в установленной версии программы');
    return;
  }
  try {
    await init().checkForUpdates();
  } catch (e) {
    // Об ошибке уже сообщает обработчик 'error', второй диалог не нужен
    log.warn('[updater] check failed:', e);
  }
}

/**
 * Регистрирует обработчики. onBeforeInstall вызывается перед установкой,
 * чтобы главное окно не перехватило закрытие (см. close-хендлер в index.ts).
 */
export function setupUpdater(beforeInstall: () => void): void {
  onBeforeInstall = beforeInstall;
  if (app.isPackaged) init();
}
