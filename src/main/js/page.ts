// What the page in Jenkins and the demo have in common: buttons, keys, and the loop that draws.
import type { Snapshot } from './model.ts';
import { Scene } from './scene.ts';

const POLL_MS = 2000;

/** Starts to show the snapshots. The returned function starts over, for example with another demo. */
export function show(read: () => Promise<Snapshot>): () => void {
  const canvas = document.querySelector('canvas')!;
  const query = new URLSearchParams(location.search);
  let effects = query.has('effects')
    ? query.get('effects') !== 'off'
    : !matchMedia('(prefers-reduced-motion: reduce)').matches;
  let scene = new Scene(canvas);
  let ready = false;

  async function poll(): Promise<void> {
    const current = scene;
    try {
      const snapshot = await read();
      if (current !== scene) return;
      scene.update(snapshot);
      scene.trouble = '';
      ready = true;
    } catch (error) {
      scene.trouble = (error as Error).message.toUpperCase();
    }
  }

  function applyEffects(): void {
    scene.effects = effects;
    document.body.classList.toggle('eco', !effects);
    document.getElementById('effects')!.textContent = `effects: ${effects ? 'on' : 'off'}`;
  }

  onAction('effects', () => {
    effects = !effects;
    applyEffects();
  });
  onAction('fullscreen', () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen();
  });
  hideButtonsWhenStill();
  applyEffects();

  let last = 0;
  function frame(time: number): void {
    requestAnimationFrame(frame);
    // Without effects, ten pictures a second are enough.
    if (!ready || (!effects && time - last < 100)) return;
    scene.draw(Math.min(0.1, (time - last) / 1000));
    last = time;
  }
  requestAnimationFrame(frame);

  async function pollForever(): Promise<void> {
    if (!document.hidden) await poll();
    setTimeout(pollForever, POLL_MS);
  }
  void pollForever();

  return () => {
    scene = new Scene(canvas);
    scene.effects = effects;
    ready = false;
    void poll();
  };
}

/** Runs the action for the button with this ID, and for the key with its first letter. */
export function onAction(id: string, action: () => void): void {
  document.getElementById(id)!.addEventListener('click', action);
  addEventListener('keydown', (e) => {
    if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === id[0]) action();
  });
}

function hideButtonsWhenStill(): void {
  let timer = 0;
  const awake = () => {
    document.body.classList.remove('still');
    clearTimeout(timer);
    timer = window.setTimeout(() => document.body.classList.add('still'), 3000);
  };
  addEventListener('pointermove', awake);
  awake();
}
