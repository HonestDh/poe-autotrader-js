export interface TeleportData {
  ws: unknown;
  token: string;
  dataId: string;
  queryId: string;
  origin: string;
  referer: string;
  sentAt: number;
}

export interface PendingClick {
  x: number | null;
  y: number | null;
  icon: string | null;
  itemW: number;
  itemH: number;
}

class GlobalState {
  running = false;
  autotradeEnabled = false;
  useMLDetector = false;
  fileLoggingEnabled = false;
  pauseUntil = 0;
  teleportAnywayEnabled = false;
  selectedGame: 'poe' | 'poe2' = 'poe2';
  clickLocked = false;
  successPauseEnabled = false;
  successPauseUntil = 0;
  pressF5AfterSuccess = false;
  pressF5Delay = 5.0;
  teleportAnywayActive = false;
  randomDelayEnabled = false;
  lastTeleportData: TeleportData | null = null;
  pendingClicks: Map<string, PendingClick> = new Map();

  activeClickCancel: (() => void) | null = null;
  wsSendLock: Promise<void> = Promise.resolve();

  private processedTokensSet = new Set<string>();
  private processedTokensQueue: string[] = [];
  private readonly maxTokens = 500;

  // Callbacks for UI
  onDisconnect: (() => void) | null = null;

  get processedTokens(): Set<string> {
    return this.processedTokensSet;
  }

  addProcessedToken(token: string): void {
    if (this.processedTokensQueue.length >= this.maxTokens) {
      const oldest = this.processedTokensQueue.shift()!;
      this.processedTokensSet.delete(oldest);
    }
    this.processedTokensQueue.push(token);
    this.processedTokensSet.add(token);
  }

  resetClickLock(): void {
    this.clickLocked = false;
  }

  /** Aborts the in-flight click task (Python: cancel_active_click). */
  cancelActiveClick(): void {
    if (this.activeClickCancel) {
      this.activeClickCancel();
      this.activeClickCancel = null;
    }
  }

  clearPauses(): void {
    this.pauseUntil = 0;
    this.successPauseUntil = 0;
  }

  resetSession(): void {
    this.cancelActiveClick();
    this.pendingClicks.clear();
    this.lastTeleportData = null;
    this.teleportAnywayActive = false;
    this.clickLocked = false;
    this.pauseUntil = 0;
    this.successPauseUntil = 0;
    this.processedTokensSet.clear();
    this.processedTokensQueue.length = 0;
  }
}

export const state = new GlobalState();
export default state;
