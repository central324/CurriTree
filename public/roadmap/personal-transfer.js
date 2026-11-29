import {
  sanitizeMakerPlan,
} from '../klas/handoff.js';

import {
  getAdmissionYearSupport,
} from '../../shared/curriculum/admission-year.js';

import {
  buildPersonalRoadmap,
} from '../../shared/roadmap/personal.js';

export const ROADMAP_MESSAGE = Object.freeze({
  READY: 'curritree:roadmap-ready:v2',
  SNAPSHOT: 'curritree:roadmap-snapshot:v2',
  ACK: 'curritree:roadmap-ack:v2',
  REJECT: 'curritree:roadmap-reject:v2',
});

const REQUEST_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isObject(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value)
  );
}

export function isValidRoadmapRequestId(requestId) {
  return (
    typeof requestId === 'string' &&
    REQUEST_ID_PATTERN.test(requestId)
  );
}

// 선택한 입학년도가 교육과정의 지원 범위에 포함되는지 확인합니다.
function resolveAdmissionYear(admissionYear, curriculum) {
  const support = getAdmissionYearSupport({
    admissionYear,
    admissionYears: curriculum.admissionYears,
  });

  if (support.status !== 'supported') {
    throw new Error(
      '지원되지 않는 입학년도입니다.'
    );
  }

  return support.admissionYear;
}

// 현재 수강 계획에서 로드맵에 필요한 정보만 추출합니다.
export function createRoadmapSnapshot({
  plan,
  curriculum,
  admissionYear,
}) {
  if (!curriculum) {
    throw new TypeError(
      '교육과정 정보가 필요합니다.'
    );
  }

  const safePlan = sanitizeMakerPlan(plan);

  const year = resolveAdmissionYear(
    admissionYear,
    curriculum
  );

  // 존재하지 않는 과목, 중복 과목 및 학기 등을 검사합니다.
  buildPersonalRoadmap(safePlan, curriculum);

  return {
    schemaVersion: 1,
    curriculumId: safePlan.curriculumId,
    admissionYear: year,

    completedCourses: safePlan.completedCourses.map(
      ({ courseId, termId }) => ({
        courseId,
        termId,
      })
    ),

    inProgressCourses: safePlan.inProgressCourses.map(
      ({ courseId, termId }) => ({
        courseId,
        termId,
      })
    ),

    plannedTerms: safePlan.plannedTerms.map(
      ({ termId, courseIds }) => ({
        termId,
        courseIds: [...courseIds],
      })
    ),

    reviewPendingCount: safePlan.reviewPendingCount,
  };
}

// 로드맵에서 전달받은 데이터를 다시 검증합니다.
export function readRoadmapSnapshot(snapshot, curriculum) {
  if (
    !isObject(snapshot) ||
    snapshot.schemaVersion !== 1 ||
    !curriculum
  ) {
    throw new TypeError(
      '개인 로드맵 전달 데이터가 올바르지 않습니다.'
    );
  }

  const admissionYear = resolveAdmissionYear(
    snapshot.admissionYear,
    curriculum
  );

  if (snapshot.admissionYear !== admissionYear) {
    throw new TypeError(
      '전달된 입학년도 형식이 올바르지 않습니다.'
    );
  }

  const personalRoadmap = buildPersonalRoadmap(
    snapshot,
    curriculum
  );

  return {
    ...personalRoadmap,
    admissionYear,
  };
}

// 탭 사이에서 사용하는 메시지를 생성합니다.
export function createRoadmapMessage(
  type,
  requestId,
  expiresAt,
  snapshot
) {
  if (
    !Object.values(ROADMAP_MESSAGE).includes(type) ||
    !isValidRoadmapRequestId(requestId) ||
    !Number.isSafeInteger(expiresAt) ||
    expiresAt <= 0
  ) {
    throw new TypeError(
      '개인 로드맵 메시지 형식이 올바르지 않습니다.'
    );
  }

  const message = {
    type,
    requestId,
    expiresAt,
  };

  if (type === ROADMAP_MESSAGE.SNAPSHOT) {
    if (!isObject(snapshot)) {
      throw new TypeError(
        '개인 로드맵 데이터가 필요합니다.'
      );
    }

    message.snapshot = snapshot;
  }

  return message;
}

// 동일 출처에서 현재 요청과 일치하는 메시지만 허용합니다.
export function isRoadmapMessage(
  event,
  { origin, requestId, expiresAt, type }
) {
  if (
    !event ||
    typeof origin !== 'string' ||
    !origin ||
    origin === 'null' ||
    origin === '*' ||
    !isValidRoadmapRequestId(requestId) ||
    !Number.isSafeInteger(expiresAt) ||
    expiresAt <= 0 ||
    !Object.values(ROADMAP_MESSAGE).includes(type)
  ) {
    return false;
  }

  if (event.origin !== origin) {
    return false;
  }

  const data = event.data;

  return (
    isObject(data) &&
    data.type === type &&
    data.requestId === requestId &&
    data.expiresAt === expiresAt
  );
}
