export const ROADMAP_STATUS = Object.freeze({
  COMPLETED: 'completed',
  IN_PROGRESS: 'in_progress',
  PLANNED: 'planned',
  UNREGISTERED: 'unregistered',
});

const TERM_PATTERN = /^\d{4}-(1|2|S|W)$/;

function isValidTermId(termId) {
  return (
    typeof termId === 'string' &&
    TERM_PATTERN.test(termId)
  );
}

// 수강 계획을 기준으로 교육과정의 과목별 이수 상태를 분류합니다.
export function buildPersonalRoadmap(plan, curriculum) {
  if (
    !plan ||
    !curriculum ||
    plan.schemaVersion !== 1 ||
    curriculum.schemaVersion !== 1 ||
    !Array.isArray(curriculum.courses) ||
    !Array.isArray(plan.completedCourses) ||
    !Array.isArray(plan.inProgressCourses) ||
    !Array.isArray(plan.plannedTerms)
  ) {
    throw new TypeError(
      '수강 계획 또는 교육과정 형식이 올바르지 않습니다.'
    );
  }

  if (
    typeof curriculum.curriculumId !== 'string' ||
    !curriculum.curriculumId.trim() ||
    plan.curriculumId !== curriculum.curriculumId
  ) {
    throw new Error(
      '수강 계획과 교육과정 ID가 일치하지 않습니다.'
    );
  }

  if (
    !Number.isSafeInteger(plan.reviewPendingCount) ||
    plan.reviewPendingCount < 0
  ) {
    throw new TypeError(
      '확인 필요 항목 수가 올바르지 않습니다.'
    );
  }

  const courseStates = new Map();

  const counts = {
    completed: 0,
    in_progress: 0,
    planned: 0,
    unregistered: 0,
  };

  // 모든 교육과정 과목을 미등록 상태로 초기화합니다.
  for (const course of curriculum.courses) {
    if (
      !course ||
      typeof course.id !== 'string' ||
      !course.id.trim()
    ) {
      throw new TypeError(
        '교육과정의 과목 ID가 올바르지 않습니다.'
      );
    }

    if (courseStates.has(course.id)) {
      throw new Error(
        `교육과정에 중복된 과목 ID가 있습니다: ${course.id}`
      );
    }

    courseStates.set(course.id, {
      status: ROADMAP_STATUS.UNREGISTERED,
      termId: null,
    });
  }

  counts.unregistered = courseStates.size;

  // 존재하지 않는 과목이나 중복 등록된 과목은 허용하지 않습니다.
  function registerCourse(courseId, status, termId) {
    if (!courseStates.has(courseId)) {
      throw new Error(
        `존재하지 않는 과목 ID: ${courseId}`
      );
    }

    if (!isValidTermId(termId)) {
      throw new TypeError(
        '학기 형식이 올바르지 않습니다.'
      );
    }

    const previous = courseStates.get(courseId);

    if (previous.status !== ROADMAP_STATUS.UNREGISTERED) {
      throw new Error(
        `중복 등록된 과목: ${courseId}`
      );
    }

    courseStates.set(courseId, {
      status,
      termId,
    });

    counts.unregistered -= 1;
    counts[status] += 1;
  }

  // 이수 완료 과목
  for (const course of plan.completedCourses) {
    registerCourse(
      course?.courseId,
      ROADMAP_STATUS.COMPLETED,
      course?.termId
    );
  }

  // 수강 중 과목
  for (const course of plan.inProgressCourses) {
    registerCourse(
      course?.courseId,
      ROADMAP_STATUS.IN_PROGRESS,
      course?.termId
    );
  }

  // 수강 예정 과목
  const registeredTerms = new Set();

  for (const term of plan.plannedTerms) {
    if (
      !term ||
      !isValidTermId(term.termId) ||
      !Array.isArray(term.courseIds)
    ) {
      throw new TypeError(
        '수강 예정 학기 정보가 올바르지 않습니다.'
      );
    }

    if (registeredTerms.has(term.termId)) {
      throw new Error(
        `중복 등록된 학기: ${term.termId}`
      );
    }

    registeredTerms.add(term.termId);

    for (const courseId of term.courseIds) {
      registerCourse(
        courseId,
        ROADMAP_STATUS.PLANNED,
        term.termId
      );
    }
  }

  return {
    curriculumId: curriculum.curriculumId,
    courseStates,
    counts,
    reviewPendingCount: plan.reviewPendingCount,
  };
}
