// 수강 계획을 친구·선배에게 보여주기 쉬운 텍스트로 바꾼다.
// 개인 이수 정보가 퍼지지 않도록 이수 완료 과목과 취득 학점은 넣지 않는다.

const TERM_ORDER = { 1: 0, S: 1, 2: 2, W: 3 };
const TERM_LABELS = { 1: '1학기', S: '여름학기', 2: '2학기', W: '겨울학기' };

function termSortKey(termId) {
  const [year, semester] = termId.split('-');
  return Number(year) * 4 + TERM_ORDER[semester];
}

function termLabel(termId) {
  const [year, semester] = termId.split('-');
  return year + '년 ' + TERM_LABELS[semester];
}

export function formatPlanText(plan, curriculum) {
  const courses = new Map(curriculum.courses.map(course => [course.id, course]));
  const terms = new Map();

  function addCourse(termId, courseId, inProgress) {
    if (!terms.has(termId)) terms.set(termId, []);
    const course = courses.get(courseId);
    terms.get(termId).push({
      name: course?.name ?? courseId,
      credits: course?.credits ?? 0,
      inProgress,
    });
  }

  for (const { courseId, termId } of plan.inProgressCourses) {
    addCourse(termId, courseId, true);
  }
  for (const { termId, courseIds } of plan.plannedTerms) {
    for (const courseId of courseIds) addCourse(termId, courseId, false);
  }

  const lines = ['커리트리 수강 계획'];
  if (terms.size === 0) {
    lines.push('', '수강 중이거나 수강 예정인 과목이 없습니다.');
    return lines.join('\n');
  }

  const termIds = [...terms.keys()].sort((a, b) => termSortKey(a) - termSortKey(b));
  for (const termId of termIds) {
    const items = terms.get(termId);
    const total = items.reduce((sum, item) => sum + item.credits, 0);
    lines.push('', '[' + termLabel(termId) + '] 전공 ' + total + '학점');
    for (const item of items) {
      lines.push('- ' + item.name + ' (' + item.credits + '학점)'
        + (item.inProgress ? ' - 수강 중' : ''));
    }
  }
  return lines.join('\n');
}
