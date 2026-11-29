import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ROADMAP_MESSAGE,
  isValidRoadmapRequestId,
  createRoadmapSnapshot,
  readRoadmapSnapshot,
  createRoadmapMessage,
  isRoadmapMessage,
} from '../public/roadmap/personal-transfer.js';

import {
  ROADMAP_STATUS,
} from '../shared/roadmap/personal.js';

import {
  createEmptyPlan,
} from '../shared/maker/plan.js';

import {
  loadRealCurriculum,
} from './helpers/curriculum.js';

const curriculum = loadRealCurriculum();

const REQUEST_ID =
  '123e4567-e89b-42d3-a456-426614174000';

const OTHER_REQUEST_ID =
  '123e4567-e89b-42d3-a456-426614174001';

const ORIGIN = 'http://localhost:3000';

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
      courseIds: ['computer-architecture'],
    },
  ];

  plan.otherEarnedCredits.general_elective = 10;
  plan.reviewPendingCount = 2;

  return plan;
}

function createSnapshot(
  plan = createPlan(),
  admissionYear = 2023
) {
  return createRoadmapSnapshot({
    plan,
    curriculum,
    admissionYear,
  });
}

test('로드맵에 필요한 수강 계획 정보만 추출한다', () => {
  const snapshot = createSnapshot();

  assert.deepEqual(snapshot, {
    schemaVersion: 1,
    curriculumId: 'ce-2023',
    admissionYear: 2023,

    completedCourses: [
      {
        courseId: 'digital-logic-1',
        termId: '2026-1',
      },
    ],

    inProgressCourses: [
      {
        courseId: 'data-structure-design',
        termId: '2026-2',
      },
    ],

    plannedTerms: [
      {
        termId: '2027-1',
        courseIds: ['computer-architecture'],
      },
    ],

    reviewPendingCount: 2,
  });
});

test('원본 성적 및 개인정보 관련 필드를 전달하지 않는다', () => {
  const plan = createPlan();

  plan.rawText = 'KLAS 원본';
  plan.studentName = '테스트 학생';
  plan.studentId = '2023000000';
  plan.completedCourses[0].grade = 'A0';

  const snapshot = createSnapshot(plan);

  assert.equal(snapshot.rawText, undefined);
  assert.equal(snapshot.studentName, undefined);
  assert.equal(snapshot.studentId, undefined);
  assert.equal(snapshot.otherEarnedCredits, undefined);

  assert.equal(
    snapshot.completedCourses[0].grade,
    undefined
  );

  assert.equal(
    snapshot.completedCourses[0].earnedCredits,
    undefined
  );
});

test('2022학번과 2023학번의 개인 로드맵을 생성한다', () => {
  for (const year of [2022, 2023]) {
    const snapshot = createSnapshot(
      createPlan(),
      year
    );

    const result = readRoadmapSnapshot(
      snapshot,
      curriculum
    );

    assert.equal(snapshot.admissionYear, year);
    assert.equal(result.admissionYear, year);
  }
});

test('문자열 입학년도를 정수로 정규화한다', () => {
  const snapshot = createSnapshot(
    createPlan(),
    ' 2023 '
  );

  assert.equal(snapshot.admissionYear, 2023);
});

test('지원하지 않는 입학년도의 전달을 거부한다', () => {
  for (const year of [2021, 2024, 2025, null, '']) {
    assert.throws(
      () => createSnapshot(createPlan(), year),
      /지원되지 않는 입학년도/
    );
  }
});

test('전달 데이터를 개인 로드맵 이수 상태로 변환한다', () => {
  const result = readRoadmapSnapshot(
    createSnapshot(),
    curriculum
  );

  assert.equal(result.curriculumId, 'ce-2023');
  assert.equal(result.admissionYear, 2023);
  assert.equal(result.reviewPendingCount, 2);

  assert.deepEqual(
    result.courseStates.get('digital-logic-1'),
    {
      status: ROADMAP_STATUS.COMPLETED,
      termId: '2026-1',
    }
  );

  assert.equal(
    result.courseStates.get(
      'data-structure-design'
    ).status,
    ROADMAP_STATUS.IN_PROGRESS
  );

  assert.equal(
    result.courseStates.get(
      'computer-architecture'
    ).status,
    ROADMAP_STATUS.PLANNED
  );

  assert.deepEqual(result.counts, {
    completed: 1,
    in_progress: 1,
    planned: 1,
    unregistered: curriculum.courses.length - 3,
  });
});

test('전달받은 데이터의 교육과정 ID가 다르면 거부한다', () => {
  const snapshot = createSnapshot();
  snapshot.curriculumId = 'ce-unknown';

  assert.throws(
    () => readRoadmapSnapshot(snapshot, curriculum),
    /교육과정 ID가 일치하지 않습니다/
  );
});

test('전달받은 데이터의 미지원 학번을 거부한다', () => {
  const snapshot = createSnapshot();
  snapshot.admissionYear = 2024;

  assert.throws(
    () => readRoadmapSnapshot(snapshot, curriculum),
    /지원되지 않는 입학년도/
  );
});

test('전달받은 데이터의 계약 버전과 학번 형식을 검증한다', () => {
  const snapshot = createSnapshot();

  assert.throws(
    () => readRoadmapSnapshot({
      ...snapshot,
      schemaVersion: 2,
    }, curriculum),
    TypeError
  );

  assert.throws(
    () => readRoadmapSnapshot({
      ...snapshot,
      admissionYear: '2023',
    }, curriculum),
    TypeError
  );
});

test('존재하지 않는 과목은 전달 전에 거부한다', () => {
  const plan = createPlan();

  plan.plannedTerms[0].courseIds.push(
    'unknown-course'
  );

  assert.throws(
    () => createSnapshot(plan),
    /존재하지 않는 과목 ID/
  );
});

test('전달받은 데이터의 중복 과목을 거부한다', () => {
  const snapshot = createSnapshot();

  snapshot.plannedTerms[0].courseIds.push(
    'digital-logic-1'
  );

  assert.throws(
    () => readRoadmapSnapshot(snapshot, curriculum),
    /중복 등록된 과목/
  );
});

test('손상된 전달 데이터의 배열 및 학기 형식을 거부한다', () => {
  const snapshot = createSnapshot();

  assert.throws(
    () => readRoadmapSnapshot({
      ...snapshot,
      completedCourses: null,
    }, curriculum),
    TypeError
  );

  snapshot.completedCourses[0].termId = '2026-3';

  assert.throws(
    () => readRoadmapSnapshot(snapshot, curriculum),
    TypeError
  );
});

test('스냅샷 생성 이후 원본 계획 변경의 영향을 받지 않는다', () => {
  const plan = createPlan();
  const snapshot = createSnapshot(plan);

  plan.completedCourses[0].termId = '2030-1';
  plan.plannedTerms[0].courseIds.push(
    'operating-systems'
  );

  assert.equal(
    snapshot.completedCourses[0].termId,
    '2026-1'
  );

  assert.deepEqual(
    snapshot.plannedTerms[0].courseIds,
    ['computer-architecture']
  );
});

test('빈 계획도 개인 로드맵으로 전달할 수 있다', () => {
  const plan = createEmptyPlan(
    curriculum.curriculumId
  );

  const result = readRoadmapSnapshot(
    createSnapshot(plan),
    curriculum
  );

  assert.deepEqual(result.counts, {
    completed: 0,
    in_progress: 0,
    planned: 0,
    unregistered: curriculum.courses.length,
  });
});

const EXPIRES_AT = 1796000030000;

test('UUID 형식의 요청 ID만 허용한다', () => {
  assert.equal(
    isValidRoadmapRequestId(REQUEST_ID),
    true
  );

  for (const value of [null, '', 123, 'invalid']) {
    assert.equal(
      isValidRoadmapRequestId(value),
      false
    );
  }
});

test('메시지에 요청 ID와 공통 만료 시각을 포함한다', () => {
  for (const type of [
    ROADMAP_MESSAGE.READY,
    ROADMAP_MESSAGE.ACK,
    ROADMAP_MESSAGE.REJECT,
  ]) {
    assert.deepEqual(
      createRoadmapMessage(
        type,
        REQUEST_ID,
        EXPIRES_AT
      ),
      {
        type,
        requestId: REQUEST_ID,
        expiresAt: EXPIRES_AT,
      }
    );
  }

  const snapshot = createSnapshot();

  assert.deepEqual(
    createRoadmapMessage(
      ROADMAP_MESSAGE.SNAPSHOT,
      REQUEST_ID,
      EXPIRES_AT,
      snapshot
    ),
    {
      type: ROADMAP_MESSAGE.SNAPSHOT,
      requestId: REQUEST_ID,
      expiresAt: EXPIRES_AT,
      snapshot,
    }
  );
});

test('잘못된 메시지 종류와 요청 ID를 거부한다', () => {
  assert.throws(
    () => createRoadmapMessage(
      'unknown-message',
      REQUEST_ID,
      EXPIRES_AT
    ),
    TypeError
  );

  assert.throws(
    () => createRoadmapMessage(
      ROADMAP_MESSAGE.READY,
      'invalid',
      EXPIRES_AT
    ),
    TypeError
  );
});

test('잘못된 만료 시각과 누락된 스냅샷을 거부한다', () => {
  for (const expiresAt of [
    null,
    undefined,
    -1,
    0,
    1.5,
    '1796000030000',
    Infinity,
  ]) {
    assert.throws(
      () => createRoadmapMessage(
        ROADMAP_MESSAGE.READY,
        REQUEST_ID,
        expiresAt
      ),
      TypeError
    );
  }

  assert.throws(
    () => createRoadmapMessage(
      ROADMAP_MESSAGE.SNAPSHOT,
      REQUEST_ID,
      EXPIRES_AT
    ),
    TypeError
  );
});

function createExpectedMessage() {
  return {
    origin: ORIGIN,
    requestId: REQUEST_ID,
    expiresAt: EXPIRES_AT,
    type: ROADMAP_MESSAGE.READY,
  };
}

function createReadyEvent() {
  return {
    origin: ORIGIN,
    data: createRoadmapMessage(
      ROADMAP_MESSAGE.READY,
      REQUEST_ID,
      EXPIRES_AT
    ),
  };
}

test('현재 요청의 동일 출처 메시지를 허용한다', () => {
  assert.equal(
    isRoadmapMessage(
      createReadyEvent(),
      createExpectedMessage()
    ),
    true
  );
});

test('다른 출처의 메시지를 거부한다', () => {
  const event = {
    ...createReadyEvent(),
    origin: 'https://other.example',
  };

  assert.equal(
    isRoadmapMessage(
      event,
      createExpectedMessage()
    ),
    false
  );
});

test('다른 요청 ID와 메시지 종류를 거부한다', () => {
  const event = createReadyEvent();
  const expected = createExpectedMessage();

  assert.equal(
    isRoadmapMessage({
      ...event,
      data: {
        ...event.data,
        requestId: OTHER_REQUEST_ID,
      },
    }, expected),
    false
  );

  assert.equal(
    isRoadmapMessage({
      ...event,
      data: {
        ...event.data,
        type: ROADMAP_MESSAGE.ACK,
      },
    }, expected),
    false
  );
});

test('요청의 만료 시각과 일치하지 않는 메시지를 거부한다', () => {
  const event = createReadyEvent();

  assert.equal(
    isRoadmapMessage({
      ...event,
      data: {
        ...event.data,
        expiresAt: EXPIRES_AT + 1000,
      },
    }, createExpectedMessage()),
    false
  );
});

test('손상된 메시지와 기존 v1 메시지를 거부한다', () => {
  for (const data of [
    null,
    [],
    '',
    123,
    {},
    {
      type: 'curritree:roadmap-ready:v1',
      requestId: REQUEST_ID,
      expiresAt: EXPIRES_AT,
    },
  ]) {
    assert.equal(
      isRoadmapMessage({
        origin: ORIGIN,
        data,
      }, createExpectedMessage()),
      false
    );
  }
});
