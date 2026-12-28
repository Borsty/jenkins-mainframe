import { Demo, type Load } from './demo.ts';
import { Scene } from './scene.ts';

const POLL_MS = 2000;
const LOADS: Load[] = ['quiet', 'normal', 'busy'];

const query = new URLSearchParams(location.search);
const canvas = document.querySelector('canvas')!;
const button = (id: string) => document.getElementById(id) as HTMLButtonElement;

let load = LOADS.find((l) => l === query.get('load')) ?? 'normal';
let effects = query.has('effects')
  ? query.get('effects') !== 'off'
  : !matchMedia('(prefers-reduced-motion: reduce)').matches;
let demo: Demo;
let scene: Scene;

function restart(): void {
  demo = new Demo(load, Date.now(), Number(query.get('seed')) || undefined);
  scene = new Scene(canvas);
  scene.effects = effects;
  scene.update(demo.snapshot());
  button('load').textContent = `demo: ${load}`;
}

function showEffects(): void {
  scene.effects = effects;
  document.body.classList.toggle('eco', !effects);
  button('effects').textContent = `effects: ${effects ? 'on' : 'off'}`;
}

const actions: Record<string, () => void> = {
  load: () => {
    load = LOADS[(LOADS.indexOf(load) + 1) % LOADS.length];
    restart();
  },
  effects: () => {
    effects = !effects;
    showEffects();
  },
  fullscreen: () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen();
  },
};
for (const [id, action] of Object.entries(actions)) button(id).addEventListener('click', action);
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const id = Object.keys(actions).find((name) => name[0] === e.key.toLowerCase());
  if (id) actions[id]();
});

let hide = 0;
function awake(): void {
  document.body.classList.remove('still');
  clearTimeout(hide);
  hide = window.setTimeout(() => document.body.classList.add('still'), 3000);
}
addEventListener('pointermove', awake);
awake();

let last = 0;
function frame(time: number): void {
  requestAnimationFrame(frame);
  // Without effects, ten pictures a second are enough.
  if (!effects && time - last < 100) return;
  scene.draw(Math.min(0.1, (time - last) / 1000));
  last = time;
}

restart();
showEffects();
setInterval(() => {
  demo.advanceTo(Date.now());
  scene.update(demo.snapshot());
}, POLL_MS);
requestAnimationFrame(frame);
