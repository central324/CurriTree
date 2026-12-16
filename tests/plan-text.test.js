import test from 'node:test';
import assert from 'node:assert/strict';

import { formatPlanText } from '../public/maker/plan-text.js';

const curriculum = {
  courses: [
    { id: 'sys', name: '시스템프로그래밍', credits: 3 },
    { id: 'oop', name: '객체지향프로그래밍설계', credits: 3 },
    { id: 'os', name: '운영체제', credits: 3 },
    { id: 'lab', name: '공학실험', credits: 1 },
    { id: 'c', name: 'C프로그래밍', credits: 3 },
  ],
};

function makePlan(overrides = {}) {
  return {
    schemaVersion: 1,
    curriculumId: 'ce-2023',
    completedCourses: [],
    inProgressCourses: [],
    plannedTerms: [],
    otherEarnedCredits: {},
    reviewPendingCount: 0,
    ...overrides,
  };
}

test('수강 중·수강 예정 과목을 학기별로 정리하고 전공 학점 합계를 표시', () => {
  const plan = makePlan({
    inProgressCourses: [{ courseId: 'sys', termId: '2026-2' }],
    plannedTerms: [{ termId: '2027-1', courseIds: ['oop', 'os'] }],
  });

  assert.equal(formatPlanText(plan, curriculum), [
    '커리트리 수강 계획',
    '',
    '[2026년 2학기] 전공 3학점',
    '- 시스템프로그래밍 (3학점) - 수강 중',
    '',
    '[2027년 1학기] 전공 6학점',
    '- 객체지향프로그래밍설계 (3학점)',
    '- 운영체제 (3학점)',
  ].join('\n'));
});

test('학기를 1학기, 여름학기, 2학기, 겨울학기 순으로 정렬', () => {
  const plan = makePlan({
    plannedTerms: [
      { termId: '2028-1', courseIds: ['c'] },
      { termId: '2027-W', courseIds: ['lab'] },
      { termId: '2027-2', courseIds: ['os'] },
      { termId: '2027-S', courseIds: ['oop'] },
    ],
  });

  const headers = formatPlanText(plan, curriculum)
    .split('\n')
    .filter(line => line.startsWith('['));

  assert.deepEqual(headers, [
    '[2027년 여름학기] 전공 3학점',
    '[2027년 2학기] 전공 3학점',
    '[2027년 겨울학기] 전공 1학점',
    '[2028년 1학기] 전공 3학점',
  ]);
});

test('같은 학기의 수강 중 과목과 수강 예정 과목을 합쳐 학점을 계산', () => {
  const plan = makePlan({
    inProgressCourses: [{ courseId: 'sys', termId: '2026-2' }],
    plannedTerms: [{ termId: '2026-2', courseIds: ['lab'] }],
  });

  assert.match(formatPlanText(plan, curriculum), /\[2026년 2학기\] 전공 4학점/);
});

test('이수 완료 과목과 취득 학점은 복사 내용에서 제외', () => {
  const plan = makePlan({
    completedCourses: [{ courseId: 'c', termId: '2023-1', earnedCredits: 3 }],
    plannedTerms: [{ termId: '2027-1', courseIds: ['os'] }],
  });

  const text = formatPlanText(plan, curriculum);
  assert.doesNotMatch(text, /C프로그래밍/);
  assert.doesNotMatch(text, /2023년/);
});

test('과목이 없는 학기는 표시하지 않음', () => {
  const plan = makePlan({
    plannedTerms: [
      { termId: '2027-1', courseIds: [] },
      { termId: '2027-2', courseIds: ['os'] },
    ],
  });

  assert.doesNotMatch(formatPlanText(plan, curriculum), /2027년 1학기/);
});

test('수강 중·수강 예정 과목이 없으면 안내 문구를 표시', () => {
  const plan = makePlan({
    completedCourses: [{ courseId: 'c', termId: '2023-1', earnedCredits: 3 }],
  });

  assert.equal(
    formatPlanText(plan, curriculum),
    '커리트리 수강 계획\n\n수강 중이거나 수강 예정인 과목이 없습니다.',
  );
});
