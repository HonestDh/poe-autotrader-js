export interface RegionRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export {};
interface RegionAPI {
  submit: (rect: RegionRect) => void;
  cancel: () => void;
}

declare global {
  interface Window {
    regionAPI: RegionAPI;
  }
}

const MIN_SIZE = 20;

const box = document.getElementById('box') as HTMLDivElement;
const sizeLabel = document.getElementById('size') as HTMLDivElement;

let startX = 0;
let startY = 0;
let drawing = false;

function render(x1: number, y1: number, x2: number, y2: number): void {
  const left = Math.min(x1, x2);
  const top = Math.min(y1, y2);
  const w = Math.abs(x2 - x1);
  const h = Math.abs(y2 - y1);

  box.style.display = 'block';
  document.body.classList.add('drawing');
  box.style.left = `${left}px`;
  box.style.top = `${top}px`;
  box.style.width = `${w}px`;
  box.style.height = `${h}px`;

  sizeLabel.style.display = 'block';
  sizeLabel.textContent = `${w} x ${h}`;
  sizeLabel.style.left = `${left + w / 2 - 20}px`;
  sizeLabel.style.top = `${top + h / 2}px`;
}

function reset(): void {
  drawing = false;
  document.body.classList.remove('drawing');
  box.style.display = 'none';
  sizeLabel.style.display = 'none';
}

document.addEventListener('mousedown', (event: MouseEvent) => {
  if (event.button !== 0) return;
  startX = event.screenX;
  startY = event.screenY;
  drawing = true;
  render(startX, startY, startX, startY);
});

document.addEventListener('mousemove', (event: MouseEvent) => {
  if (!drawing) return;
  render(startX, startY, event.screenX, event.screenY);
});

document.addEventListener('mouseup', (event: MouseEvent) => {
  if (!drawing || event.button !== 0) return;
  const x1 = Math.min(startX, event.screenX);
  const y1 = Math.min(startY, event.screenY);
  const w = Math.abs(event.screenX - startX);
  const h = Math.abs(event.screenY - startY);
  drawing = false;

  if (w > MIN_SIZE && h > MIN_SIZE) {
    window.regionAPI.submit({ x: x1, y: y1, w, h });
  } else {
    reset();
  }
});

document.addEventListener('keydown', (event: KeyboardEvent) => {
  if (event.key === 'Escape') {
    window.regionAPI.cancel();
  }
});

document.getElementById('cancel')?.addEventListener('click', () => {
  window.regionAPI.cancel();
});

document.getElementById('fullscreen')?.addEventListener('click', () => {
  window.regionAPI.submit({ x: 0, y: 0, w: 0, h: 0 });
});
