import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ROADMAP_STATUS,
  buildPersonalRoadmap,
} from '../shared/roadmap/personal.js';

import {
  createEmptyPlan,
} from '../shared/maker/plan.js';

import {
  loadRealCurriculum,
} from './helpers/curriculum.js';

const curriculum = loadRealCurriculum();

function createPlan() {
  const plan = createEmptyPlan(curriculum.curriculumId);

  plan.completedCourses = [
    {
      courseId: 'digital-logic-1',
      termId: '2026-1',
      earnedCredits: 3,
    },
  ];

  plan.inProgressCourses = [
    {
      courseId: 'data-structure-design',
      termId: '2026-2',
    },
  ];

  plan.plannedTerms = [
    {
      termId: '2027-1',
      courseIds: [
        'computer-architecture',
        'system-programming',
      ],
    },
  ];

  return plan;
}

test('빈 수강 계획은 모든 과목을 미등록 상태로 분류한다', () => {
  const plan = createEmptyPlan(curriculum.curriculumId);
  const result = buildPersonalRoadmap(plan, curriculum);

  assert.deepEqual(result.counts, {
    completed: 0,
    in_progress: 0,
    planned: 0,
    unregistered: curriculum.courses.length,
  });

  for (const course of curriculum.courses) {
    assert.deepEqual(
      result.courseStates.get(course.id),
      {
        status: ROADMAP_STATUS.UNREGISTERED,
        termId: null,
      }
    );
  }
});

test('이수 완료 과목과 실제 이수 학기를 분류한다', () => {
  const result = buildPersonalRoadmap(
    createPlan(),
    curriculum
  );

  assert.deepEqual(
    result.courseStates.get('digital-logic-1'),
    {
      status: ROADMAP_STATUS.COMPLETED,
      termId: '2026-1',
    }
  );
});

test('수강 중 과목과 수강 학기를 분류한다', () => {
  const result = buildPersonalRoadmap(
    createPlan(),
    curriculum
  );

  assert.deepEqual(
    result.courseStates.get('data-structure-design'),
    {
      status: ROADMAP_STATUS.IN_PROGRESS,
      termId: '2026-2',
    }
  );
});

test('수강 예정 과목과 예정 학기를 분류한다', () => {
  const result = buildPersonalRoadmap(
    createPlan(),
    curriculum
  );

  for (const courseId of [
    'computer-architecture',
    'system-programming',
  ]) {
    assert.deepEqual(
      result.courseStates.get(courseId),
      {
        status: ROADMAP_STATUS.PLANNED,
        termId: '2027-1',
      }
    );
  }
});

test('상태별 과목 수의 합은 전체 교육과정 과목 수와 일치한다', () => {
  const result = buildPersonalRoadmap(
    createPlan(),
    curriculum
  );

  assert.deepEqual(result.counts, {
    completed: 1,
    in_progress: 1,
    planned: 2,
    unregistered: curriculum.courses.length - 4,
  });

  const total = Object.values(result.counts).reduce(
    (sum, count) => sum + count,
    0
  );

  assert.equal(total, curriculum.courses.length);
  assert.equal(
    result.courseStates.size,
    curriculum.courses.length
  );
});

test('확인 필요 항목 수를 유지한다', () => {
  const plan = createPlan();
  plan.reviewPendingCount = 3;

  const result = buildPersonalRoadmap(
    plan,
    curriculum
  );

  assert.equal(result.reviewPendingCount, 3);
});

test('수강 계획과 교육과정 ID가 다르면 거부한다', () => {
  const plan = createPlan();
  plan.curriculumId = 'ce-unknown';

  assert.throws(
    () => buildPersonalRoadmap(plan, curriculum),
    /교육과정 ID가 일치하지 않습니다/
  );
});

test('교육과정에 없는 과목 ID는 거부한다', () => {
  const plan = createPlan();

  plan.completedCourses.push({
    courseId: 'unknown-course',
    termId: '2026-1',
    earnedCredits: 3,
  });

  assert.throws(
    () => buildPersonalRoadmap(plan, curriculum),
    /존재하지 않는 과목 ID/
  );
});

test('서로 다른 이수 상태에 동일한 과목이 등록되면 거부한다', () => {
  const plan = createPlan();

  plan.inProgressCourses.push({
    courseId: 'digital-logic-1',
    termId: '2026-2',
  });

  assert.throws(
    () => buildPersonalRoadmap(plan, curriculum),
    /중복 등록된 과목/
  );
});

test('여러 계획 학기에 동일한 과목이 등록되면 거부한다', () => {
  const plan = createPlan();

  plan.plannedTerms.push({
    termId: '2027-2',
    courseIds: ['computer-architecture'],
  });

  assert.throws(
    () => buildPersonalRoadmap(plan, curriculum),
    /중복 등록된 과목/
  );
});

test('중복된 계획 학기는 거부한다', () => {
  const plan = createPlan();

  plan.plannedTerms.push({
    termId: '2027-1',
    courseIds: ['operating-systems'],
  });

  assert.throws(
    () => buildPersonalRoadmap(plan, curriculum),
    /중복 등록된 학기/
  );
});

test('잘못된 학기 형식은 거부한다', () => {
  const plan = createPlan();
  plan.completedCourses[0].termId = '2026-3';

  assert.throws(
    () => buildPersonalRoadmap(plan, curriculum),
    TypeError
  );
});

test('잘못된 계약 버전과 배열 형식은 거부한다', () => {
  const plan = createPlan();

  assert.throws(
    () => buildPersonalRoadmap({
      ...plan,
      schemaVersion: 2,
    }, curriculum),
    TypeError
  );

  assert.throws(
    () => buildPersonalRoadmap({
      ...plan,
      plannedTerms: null,
    }, curriculum),
    TypeError
  );
});

test('잘못된 확인 필요 항목 수는 거부한다', () => {
  for (const value of [-1, 1.5, null, '3']) {
    const plan = createPlan();
    plan.reviewPendingCount = value;

    assert.throws(
      () => buildPersonalRoadmap(plan, curriculum),
      TypeError
    );
  }
});

test('원본 수강 계획과 교육과정 데이터를 변경하지 않는다', () => {
  const plan = createPlan();

  const originalPlan = structuredClone(plan);
  const originalCurriculum = structuredClone(curriculum);

  const result = buildPersonalRoadmap(
    plan,
    curriculum
  );

  assert.deepEqual(plan, originalPlan);
  assert.deepEqual(curriculum, originalCurriculum);

  result.courseStates.get(
    'digital-logic-1'
  ).termId = '2030-1';

  assert.deepEqual(plan, originalPlan);
  assert.deepEqual(curriculum, originalCurriculum);
});

test('수강 계획 변경 후 다시 분류하면 최신 상태를 반영한다', () => {
  const plan = createPlan();

  const before = buildPersonalRoadmap(
    plan,
    curriculum
  );

  plan.plannedTerms[0].courseIds = [
    'operating-systems',
  ];

  const after = buildPersonalRoadmap(
    plan,
    curriculum
  );

  assert.equal(
    before.courseStates.get(
      'computer-architecture'
    ).status,
    ROADMAP_STATUS.PLANNED
  );

  assert.equal(
    after.courseStates.get(
      'computer-architecture'
    ).status,
    ROADMAP_STATUS.UNREGISTERED
  );

  assert.deepEqual(
    after.courseStates.get('operating-systems'),
    {
      status: ROADMAP_STATUS.PLANNED,
      termId: '2027-1',
    }
  );

  assert.equal(after.counts.planned, 1);
});
