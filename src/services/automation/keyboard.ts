// eslint-disable-next-line @typescript-eslint/no-require-imports
const robot = require('@hurdlegroup/robotjs');

export function pressKey(key: string): void {
  robot.keyTap(key);
}

export function pressF5(): void {
  robot.keyTap('f5');
}

export function pressEscape(): void {
  robot.keyTap('escape');
}

export function moveMouse(x: number, y: number): void {
  robot.moveMouse(x, y);
}
