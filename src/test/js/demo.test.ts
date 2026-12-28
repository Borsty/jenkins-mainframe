import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Demo, type Load } from '../../main/js/demo.ts';

const START = Date.UTC(2026, 0, 5, 10);

for (const load of ['quiet', 'normal', 'busy'] as Load[]) {
  test(`${load}: every snapshot is consistent for half an hour`, () => {
    const demo = new Demo(load, START);
    let started = 0;
    const seen = new Set<string>();
    for (let s = 0; s < 1800; s += 2) {
      demo.advanceTo(START + s * 1000);
      const snap = demo.snapshot();
      const running = snap.nodes.flatMap((n) => n.executors).filter((e) => e !== null);
      const ids = [...running, ...snap.waiting].map((b) => b.id);
      assert.equal(new Set(ids).size, ids.length, 'a build is in one place only');
      assert.ok(running.filter((b) => b.uses.includes('db')).length <= 1, 'one build has the lock');
      const targets = new Set(snap.targets.map((t) => t.id));
      for (const b of running) {
        assert.ok(b.uses.every((u) => targets.has(u)));
        if (!seen.has(b.id)) started++;
        seen.add(b.id);
      }
      assert.ok(snap.waiting.length < 100, 'the queue does not grow forever');
      for (const w of snap.waiting) assert.ok(w.since <= snap.now);
      for (const p of snap.planned) assert.ok(p.at >= snap.now);
    }
    assert.ok(started > 10, `${started} builds started`);
  });
}

test('the same seed gives the same picture', () => {
  assert.deepEqual(new Demo('normal', START, 3).snapshot(), new Demo('normal', START, 3).snapshot());
});
