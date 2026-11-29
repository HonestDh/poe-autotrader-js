import React from 'react';

interface PingIndicatorProps {
  status: 'waiting' | 'connecting' | 'connected' | 'disconnected';
}

const STATUS: Record<PingIndicatorProps['status'], { text: string; className: string }> = {
  waiting: { text: 'Ожидание', className: 'waiting' },
  connecting: { text: 'Подключение…', className: 'pinging' },
  connected: { text: 'Подключено', className: 'connected' },
  disconnected: { text: 'Отключено', className: 'disconnected' },
};

const PingIndicator: React.FC<PingIndicatorProps> = ({ status }) => {
  const config = STATUS[status];
  return (
    <div className={`ping-indicator ${config.className}`}>
      <span className="ping-dot" />
      <span>{config.text}</span>
    </div>
  );
};

export default PingIndicator;
