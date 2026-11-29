import React, { useEffect, useRef } from 'react';

interface Tab {
  id: string;
  url: string;
}

interface LogTabsProps {
  tabs: Tab[];
  activeTabId: string | null;
  logs: Record<string, string[]>;
  onTabSelect: (id: string) => void;
}

function tabName(tab: Tab): string {
  try {
    const parts = new URL(tab.url).pathname.split('/').filter(Boolean);
    const name = parts[parts.length - 2] ?? parts[parts.length - 1] ?? tab.id;
    return name.slice(0, 6);
  } catch {
    return tab.id.slice(0, 6);
  }
}

function logClass(line: string): string {
  if (line.includes('[OK]') || line.includes('успеш')) return 'success';
  if (line.includes('[ERR]') || line.includes('[FAIL]') || line.includes('ошибка')) return 'error';
  if (line.includes('[WARN]') || line.includes('[PAUSE]') || line.includes('[SKIP]')) return 'warning';
  return 'info';
}

const LogLine = React.memo(function LogLine({ line }: { line: string }) {
  const index = line.indexOf('\t');
  const time = index >= 0 ? line.slice(0, index) : '';
  const text = index >= 0 ? line.slice(index + 1).replace(/\t/g, '  ') : line;
  return (
    <div className={`log-line ${logClass(line)}`}>
      <span className="log-time">{time}</span>
      <span>{text}</span>
    </div>
  );
});

const LogTabs: React.FC<LogTabsProps> = ({ tabs, activeTabId, logs, onTabSelect }) => {
  const logContainerRef = useRef<HTMLDivElement>(null);
  const pinnedToBottomRef = useRef(true);

  const handleScroll = (): void => {
    const el = logContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    pinnedToBottomRef.current = distanceFromBottom < 40;
  };

  useEffect(() => {
    if (logContainerRef.current && pinnedToBottomRef.current) {
      logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight;
    }
  }, [logs, activeTabId]);

  const currentTabId = activeTabId ?? 'main';
  const allLogs = logs[currentTabId] ?? [];
  const currentLogs = allLogs;

  return (
    <>
      <div className="tabs-header">
        <button
          className={`tab-button ${currentTabId === 'main' ? 'active' : ''}`}
          onClick={() => onTabSelect('main')}
        >
          ● Главная
        </button>
        {tabs.map(tab => (
          <button
            key={tab.id}
            className={`tab-button ${currentTabId === tab.id ? 'active' : ''}`}
            onClick={() => onTabSelect(tab.id)}
          >
            {tabName(tab)}
          </button>
        ))}
      </div>

      <div className="tab-content" ref={logContainerRef} onScroll={handleScroll}>
        {currentLogs.map((line, index) => <LogLine key={`${index}:${line}`} line={line} />)}
        {currentLogs.length === 0 && <div className="log-empty">Лог пуст — запустите мониторинг</div>}
      </div>
    </>
  );
};

export default LogTabs;
