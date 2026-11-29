import {
  ROADMAP_STATUS,
} from '../../shared/roadmap/personal.js';

const STATUS_VIEW = Object.freeze({
  [ROADMAP_STATUS.COMPLETED]: {
    className: 'personal-completed',
    symbol: '✓',
    label: '이수 완료',
  },
  [ROADMAP_STATUS.IN_PROGRESS]: {
    className: 'personal-in-progress',
    symbol: '▶',
    label: '수강 중',
  },
  [ROADMAP_STATUS.PLANNED]: {
    className: 'personal-planned',
    symbol: '+',
    label: '수강 예정',
  },
  [ROADMAP_STATUS.UNREGISTERED]: {
    className: 'personal-unregistered',
    symbol: '·',
    label: '미등록',
  },
});

const PERSONAL_CLASSES = [
  'is-personal',
  ...Object.values(STATUS_VIEW).map(
    (item) => item.className
  ),
].join(' ');

// 과목의 이수 상태에 따른 표시 정보를 반환합니다.
export function getPersonalNodeView(
  personalRoadmap,
  courseId,
  baseLabel
) {
  const courseState =
    personalRoadmap?.courseStates.get(courseId);

  const view = courseState
    ? STATUS_VIEW[courseState.status]
    : null;

  if (!view) {
    return {
      className: '',
      label: baseLabel,
      statusLabel: null,
    };
  }

  return {
    className: `is-personal ${view.className}`,
    label: `${view.symbol} ${baseLabel}`,
    statusLabel: view.label,
  };
}

// 현재 그래프의 과목 노드에 개인 이수 상태를 반영합니다.
export function applyPersonalNodeStates(
  cy,
  personalRoadmap
) {
  cy.nodes('.course').forEach((node) => {
    const view = getPersonalNodeView(
      personalRoadmap,
      node.id(),
      node.data('baseLabel')
    );

    // 이전 이수 상태를 제거하되 다른 강조 클래스는 유지합니다.
    node.removeClass(PERSONAL_CLASSES);

    if (view.className) {
      node.addClass(view.className);
    }

    if (node.data('label') !== view.label) {
      node.data('label', view.label);
    }
  });
}

// 현재 보기 방식에 따라 개인 로드맵 사용 여부를 결정합니다.
export function getActivePersonalRoadmap(
  personalRoadmap,
  viewMode
) {
  return viewMode === 'personal'
    ? personalRoadmap ?? null
    : null;
}

// 진로 트랙과 개인 이수 상태를 함께 검사합니다.
export function matchesRoadmapFilters(
  course,
  {
    track = 'all',
    statusFilter = 'all',
    personalRoadmap = null,
  } = {}
) {
  if (!course) {
    return false;
  }

  if (
    track !== 'all' &&
    !course.tags.includes(track)
  ) {
    return false;
  }

  // 일반 로드맵에서는 이수 상태 필터를 적용하지 않습니다.
  if (!personalRoadmap || statusFilter === 'all') {
    return true;
  }

  const courseState =
    personalRoadmap.courseStates.get(course.id);

  return courseState?.status === statusFilter;
}

const PERSONAL_TERM_LABELS = {
  1: '1학기',
  2: '2학기',
  S: '여름학기',
  W: '겨울학기',
};

const STATUS_TERM_LABELS = {
  [ROADMAP_STATUS.COMPLETED]: '이수 학기',
  [ROADMAP_STATUS.IN_PROGRESS]: '수강 학기',
  [ROADMAP_STATUS.PLANNED]: '예정 학기',
};

// 수강 계획의 학기 ID를 사용자에게 표시할 형식으로 변환합니다.
export function formatPersonalTerm(termId) {
  if (typeof termId !== 'string') {
    return '확인 필요';
  }

  const match = /^(\d{4})-(1|2|S|W)$/.exec(termId);

  if (!match) {
    return '확인 필요';
  }

  const [, year, term] = match;

  return `${year}학년도 ${PERSONAL_TERM_LABELS[term]}`;
}

// 과목 상세 정보에 표시할 개인 이수 정보를 구성합니다.
export function getPersonalCourseDetail(
  personalRoadmap,
  courseId
) {
  const courseState =
    personalRoadmap?.courseStates.get(courseId);

  if (
    !courseState ||
    !Object.hasOwn(STATUS_VIEW, courseState.status)
  ) {
    return null;
  }

  const { status, termId } = courseState;
  const view = STATUS_VIEW[status];

  const termLabel = STATUS_TERM_LABELS[status] ?? null;

  return {
    status,
    symbol: view.symbol,
    statusLabel: view.label,
    termLabel,
    termText: termLabel
      ? formatPersonalTerm(termId)
      : null,
    note: status === ROADMAP_STATUS.UNREGISTERED
      ? '현재 수강 계획에 등록되지 않은 과목입니다.'
      : null,
  };
}
