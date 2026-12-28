import { Demo, type Load } from './demo.ts';
import { onAction, show } from './page.ts';

const LOADS: Load[] = ['quiet', 'normal', 'busy'];
const query = new URLSearchParams(location.search);
const seed = Number(query.get('seed')) || undefined;

let load = LOADS.find((l) => l === query.get('load')) ?? 'normal';
let demo = new Demo(load, Date.now(), seed);

const restart = show(async () => {
  demo.advanceTo(Date.now());
  return demo.snapshot();
});
const label = () => (document.getElementById('load')!.textContent = `demo: ${load}`);
label();
onAction('load', () => {
  load = LOADS[(LOADS.indexOf(load) + 1) % LOADS.length];
  demo = new Demo(load, Date.now(), seed);
  label();
  restart();
});
