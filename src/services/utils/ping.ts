import WebSocket from 'ws';

export interface PingResult {
  success: boolean;
  min?: number;
  max?: number;
  avg?: number;
  results?: number[];
  error?: string;
}

export async function pingWebSocket(wsUrl: string, count = 5): Promise<PingResult> {
  return new Promise((resolve) => {
    const results: number[] = [];
    let i = 0;

    const ws = new WebSocket(wsUrl);
    const timeout = setTimeout(() => {
      ws.terminate();
      resolve({ success: false, error: 'Timeout' });
    }, 10000);

    ws.on('error', (err) => {
      clearTimeout(timeout);
      resolve({ success: false, error: err.message });
    });

    ws.on('open', () => sendNext());

    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(data.toString());
        if (msg.id === 9000 + i - 1) {
          results.push(Date.now() - (ws as unknown as { _pingStart: number })._pingStart);
          if (i < count) {
            setTimeout(sendNext, 100);
          } else {
            clearTimeout(timeout);
            ws.close();
            resolve({
              success: true,
              min: Math.min(...results),
              max: Math.max(...results),
              avg: results.reduce((a, b) => a + b, 0) / results.length,
              results,
            });
          }
        }
      } catch { /* ignore */ }
    });

    function sendNext() {
      (ws as unknown as { _pingStart: number })._pingStart = Date.now();
      ws.send(JSON.stringify({ id: 9000 + i, method: 'Runtime.evaluate', params: { expression: '1+1' } }));
      i++;
    }
  });
}
