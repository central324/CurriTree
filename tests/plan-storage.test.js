import { saveMakerTransfer, consumeMakerTransfer } from '../public/klas/admission-handoff.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanPlan, parsePlan, planStore, validateRestore } from '../public/maker/plan-storage.js';

const curriculum = { curriculumId: 'ce-2023', courses: ['a', 'b', 'c'].map(id => ({ id })) };
const plan = {
  schemaVersion: 1,
  curriculumId: curriculum.curriculumId,
  completedCourses: [{ courseId: 'a', termId: '2025-S', earnedCredits: 3 }],
  inProgressCourses: [{ courseId: 'b', termId: '2026-2' }],
  otherEarnedCredits: {
    general_required: 1, general_elective: 2, foundation_required: 3,
    foundation_elective: 0, free_elective: 0,
  },
  plannedTerms: [{ termId: '2027-1', courseIds: ['c'] }],
  reviewPendingCount: 1,
};

function memory() {
  const data = new Map();
  return {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key),
  };
}

test('새로고침 후 명시적 복원, 교육과정 분리 및 삭제', () => {
  const storage = memory();
  const open = () => planStore(curriculum, () => storage);
  assert.throws(() => open().load(), /없습니다/);
  open().save(plan);
  const session = memory();
  const klas = { ...plan, reviewPendingCount: 2 };
  saveMakerTransfer(session, {
    plan: klas, curriculum: { ...curriculum, admissionYears: [2023] }, admissionYear: '2023',
  });
  assert.deepEqual(consumeMakerTransfer(session).plan, klas);
  assert.notDeepEqual(open().load(), klas);
  assert.deepEqual(open().load(), plan);
  assert.equal(planStore({ curriculumId: 'other' }, () => storage).exists(), false);
  open().remove();
  assert.equal(open().exists(), false);
});

test('JSON 왕복 시 원문과 중첩 개인정보 제외', () => {
  const input = structuredClone(plan);
  input.rawText = 'private';
  input.completedCourses[0].grade = 'private';
  input.otherEarnedCredits.name = 'private';
  const json = JSON.stringify(cleanPlan(input, curriculum));
  assert.deepEqual(parsePlan(json, curriculum), plan);
  assert.throws(() => parsePlan('{', curriculum), /JSON/);
});

for (const [name, patch] of Object.entries({
  version: { schemaVersion: 2 },
  curriculum: { curriculumId: 'other' },
  missing: { inProgressCourses: undefined },
  credits: { otherEarnedCredits: {} },
  negative: { reviewPendingCount: -1 },
  duplicate: { plannedTerms: [{ termId: '2027-2', courseIds: ['b'] }] },
  unknown: { plannedTerms: [{ termId: '2027-2', courseIds: ['x'] }] },
  term: { plannedTerms: [{ termId: ['2027-2'], courseIds: [] }] },
  repeatedTerm: { plannedTerms: [...plan.plannedTerms, { termId: '2027-1', courseIds: [] }] },
})) {
  test('기존 계획 보호 — ' + name, () => {
    const storage = memory();
    const store = planStore(curriculum, () => storage);
    store.save(plan);
    const invalid = { ...plan, ...patch };
    assert.throws(() => store.save(invalid));
    assert.throws(() => parsePlan(JSON.stringify(invalid), curriculum));
    assert.deepEqual(store.load(), plan);
  });
}

test('손상된 저장본, 접근 거부, 용량 부족', () => {
  assert.throws(() => planStore(curriculum, () => ({ getItem: () => '{' })).load(), /JSON/);
  assert.throws(() => planStore(curriculum, () => { throw new Error(); }).load(), /접근/);
  const full = { setItem() { throw new DOMException('', 'QuotaExceededError'); } };
  assert.throws(() => planStore(curriculum, () => full).save(plan), /공간/);
});

test('검증 실패 또는 대기 중 계획 변경 시 복원 중단', async () => {
  await assert.rejects(validateRestore(plan, () => true, async () => ({ ok: false })));
  const request = async () => Response.json({
    schemaVersion: 1, overallStatus: 'unknown', summary: {}, checks: {}, warnings: [],
  });
  await assert.rejects(validateRestore(plan, () => false, request), /변경/);
});
