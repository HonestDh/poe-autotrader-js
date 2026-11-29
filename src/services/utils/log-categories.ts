export interface LogCategory {
  id: string;
  label: string;
}

// Each category is matched against the raw log line, in order. The first
// match wins, so more specific markers must come before generic ones.
const CATEGORY_RULES: Array<{ id: string; test: (line: string) => boolean }> = [
  { id: 'error', test: l => l.includes('[ERR]') || l.includes('[FAIL]') || l.includes('ошибка') },
  { id: 'ok', test: l => l.includes('[OK]') || l.includes('успеш') },
  { id: 'warn', test: l => l.includes('[WARN]') },
  { id: 'skip', test: l => l.includes('[SKIP]') },
  { id: 'pause', test: l => l.includes('[PAUSE]') || l.includes('[UNPAUSE]') },
  { id: 'perf', test: l => l.includes('[PERF]') },
  { id: 'ml', test: l => l.includes('[ML]') },
  { id: 'click', test: l => l.includes('[CLICK]') },
  { id: 'delay', test: l => l.includes('[DELAY]') },
  { id: 'latency', test: l => l.includes('[LATENCY]') },
  { id: 'trade', test: l => l.includes('[AUTOTRADE]') || l.includes('Teleport') || l.includes('[HO]') },
  { id: 'cancel', test: l => l.includes('[CANCEL]') },
  { id: 'region', test: l => l.includes('[REGION]') },
  { id: 'cdp', test: l => l.includes('[CDP]') },
  { id: 'info', test: l => l.includes('[INFO]') },
];

export const LOG_CATEGORIES: LogCategory[] = [
  { id: 'ml', label: 'ML-детектор' },
  { id: 'perf', label: 'Производительность' },
  { id: 'click', label: 'Клики' },
  { id: 'trade', label: 'Трейд / телепорт' },
  { id: 'delay', label: 'Случайная задержка' },
  { id: 'latency', label: 'Латентность' },
  { id: 'ok', label: 'Успешные операции' },
  { id: 'error', label: 'Ошибки' },
  { id: 'warn', label: 'Предупреждения' },
  { id: 'skip', label: 'Пропуски' },
  { id: 'pause', label: 'Паузы' },
  { id: 'info', label: 'Информация' },
  { id: 'cancel', label: 'Отмены' },
  { id: 'region', label: 'Область поиска' },
  { id: 'cdp', label: 'Chrome / CDP' },
  { id: 'misc', label: 'Прочее' },
];

export const ALL_LOG_CATEGORY_IDS: string[] = LOG_CATEGORIES.map(c => c.id);

export function logCategory(line: string): string {
  for (const rule of CATEGORY_RULES) {
    if (rule.test(line)) return rule.id;
  }
  return 'misc';
}

export function isCategoryEnabled(line: string, enabled: string[]): boolean {
  return enabled.includes(logCategory(line));
}
