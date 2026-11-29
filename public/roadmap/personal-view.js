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
