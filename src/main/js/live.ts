// The page in Jenkins
import type { Snapshot } from './model.ts';
import { show } from './page.ts';

const url = document.body.dataset.snapshot!;
// Only tells the open pages apart to count them, new each time
const page = Math.random().toString(36).slice(2);

show(async () => {
  const response = await fetch(`${url}?page=${page}`, { signal: AbortSignal.timeout(15_000) }).catch(() => {
    throw new Error('no connection to Jenkins');
  });
  if (response.status === 401 || response.status === 403) throw new Error('please sign in again');
  if (!response.ok) throw new Error(`Jenkins answers ${response.status}`);
  return (await response.json()) as Snapshot;
});
