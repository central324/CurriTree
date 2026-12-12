const categories = [
  'general_required', 'general_elective', 'foundation_required',
  'foundation_elective', 'free_elective',
];

function requirePlan(condition, message = '필수 항목이나 데이터 형식을 확인해 주세요.') {
  if (!condition) throw new Error(message);
}

// 계약에 정의된 값만 새 객체에 복사한다. KLAS 원문과 화면 상태는 제외한다.
export function cleanPlan(plan, curriculum) {
  requirePlan(plan?.schemaVersion === 1, '수강 계획 버전 1만 지원합니다.');
  requirePlan(plan.curriculumId === curriculum.curriculumId,
    '계획에 맞는 교육과정을 선택해 주세요.');
  requirePlan(Number.isSafeInteger(plan.reviewPendingCount) && plan.reviewPendingCount >= 0);
  requirePlan([plan.completedCourses, plan.inProgressCourses, plan.plannedTerms].every(Array.isArray));

  const valid = new Set(curriculum.courses.map(course => course.id));
  const used = new Set();
  const terms = new Set();

  function course(id) {
    requirePlan(typeof id === 'string' && valid.has(id), '교육과정에 없는 과목입니다.');
    requirePlan(!used.has(id), '중복된 과목이 있습니다.');
    used.add(id);
    return id;
  }

  function term(id) {
    requirePlan(typeof id === 'string' && /^\d{4}-[12SW]$/.test(id), '학기 형식을 확인해 주세요.');
    return id;
  }

  function credits(value) {
    requirePlan(Number.isFinite(value) && value >= 0, '학점 값을 확인해 주세요.');
    return value;
  }

  function record(item) {
    return { courseId: course(item?.courseId), termId: term(item.termId) };
  }

  return {
    schemaVersion: 1,
    curriculumId: curriculum.curriculumId,
    completedCourses: plan.completedCourses.map(item => ({
      ...record(item), earnedCredits: credits(item.earnedCredits),
    })),
    inProgressCourses: plan.inProgressCourses.map(record),
    otherEarnedCredits: Object.fromEntries(categories.map(key =>
      [key, credits(plan.otherEarnedCredits?.[key])])),
    plannedTerms: plan.plannedTerms.map(item => {
      const termId = term(item?.termId);
      requirePlan(!terms.has(termId), '중복된 계획 학기가 있습니다.');
      terms.add(termId);
      requirePlan(Array.isArray(item.courseIds));
      return { termId, courseIds: item.courseIds.map(course) };
    }),
    reviewPendingCount: plan.reviewPendingCount,
  };
}

export function parsePlan(text, curriculum) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('올바른 수강 계획 JSON이 아닙니다.');
  }
  return cleanPlan(data, curriculum);
}

export function planStore(curriculum, storage = () => window.localStorage) {
  const key = 'curritree:maker:v1:' + curriculum.curriculumId;
  function access(action) {
    try {
      return action(storage(), key);
    } catch (error) {
      throw new Error(error.name === 'QuotaExceededError'
        ? '브라우저 저장 공간이 부족합니다.'
        : '브라우저 저장소 접근 권한을 확인해 주세요.');
    }
  }

  function read() {
    const text = access((store, id) => store.getItem(id));
    requirePlan(text !== null, '이 교육과정에 저장된 계획이 없습니다.');
    return text;
  }

  return {
    exists: () => access((store, id) => store.getItem(id) !== null),
    save(plan) {
      const text = JSON.stringify(cleanPlan(plan, curriculum));
      access((store, id) => store.setItem(id, text));
    },
    load: () => parsePlan(read(), curriculum),
    remove() {
      read();
      access((store, id) => store.removeItem(id));
    },
  };
}

// 응답이 도착하기 전에 사용자가 수정한 내용은 교체하지 않는다.
export async function validateRestore(plan, isCurrent, request = fetch) {
  const response = await request('/api/validate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(plan),
  });
  requirePlan(response.ok, '수강 계획 검증에 실패했습니다.');
  const result = await response.json();
  requirePlan(result?.schemaVersion === 1 && result.summary && result.checks &&
    Array.isArray(result.warnings) && ['met', 'unmet', 'unknown'].includes(result.overallStatus),
    '검증 결과를 확인할 수 없습니다.');
  requirePlan(isCurrent(), '작업 중 계획이 변경되어 불러오기를 취소했습니다.');
  return result;
}
