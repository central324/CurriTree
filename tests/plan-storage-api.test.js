import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { app } from '../server/app.js';
import { parsePlan, validateRestore } from '../public/maker/plan-storage.js';

test('복원한 계획의 실제 /api/validate 응답과 학점 확인', async t => {
  const curriculum = JSON.parse(await readFile(
    new URL('../data/curricula/ce-2023.json', import.meta.url), 'utf8'));
  const plan = parsePlan(JSON.stringify({
    schemaVersion: 1,
    curriculumId: curriculum.curriculumId,
    reviewPendingCount: 1,
    completedCourses: [],
    inProgressCourses: [],
    otherEarnedCredits: {
      general_required: 0, general_elective: 0, foundation_required: 0,
      foundation_elective: 0, free_elective: 0,
    },
    plannedTerms: [{ termId: '2027-1', courseIds: [curriculum.courses[0].id] }],
  }), curriculum);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const result = await validateRestore(plan, () => true, (path, options) =>
    fetch('http://127.0.0.1:' + server.address().port + path, options));
  assert.equal(result.summary.plannedCredits, curriculum.courses[0].credits);
  assert.equal(result.checks.inputReview.status, 'unknown');
});
