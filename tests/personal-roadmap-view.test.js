import test from 'node:test';
import assert from 'node:assert/strict';

import {
  getPersonalNodeView,
  applyPersonalNodeStates,
  getActivePersonalRoadmap,
  matchesRoadmapFilters,
} from '../public/roadmap/personal-view.js';

import {
  buildPersonalRoadmap,
} from '../shared/roadmap/personal.js';

import {
  createEmptyPlan,
} from '../shared/maker/plan.js';

import {
  loadRealCurriculum,
} from './helpers/curriculum.js';

const curriculum = loadRealCurriculum();

function createPersonalRoadmap() {
  const plan = createEmptyPlan(
    curriculum.curriculumId
  );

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

  return buildPersonalRoadmap(
    plan,
    curriculum
  );
}

// Cytoscape 과목 노드의 동작을 테스트하기 위한 객체
function createNode(
  courseId,
  label,
  initialClasses = ['course']
) {
  const values = {
    baseLabel: label,
    label,
  };

  const classes = new Set(initialClasses);

  return {
    classes,

    id() {
      return courseId;
    },

    data(key, value) {
      if (arguments.length === 1) {
        return values[key];
      }

      values[key] = value;
    },

    addClass(value) {
      for (const name of value.split(/\s+/)) {
        classes.add(name);
      }
    },

    removeClass(value) {
      for (const name of value.split(/\s+/)) {
        classes.delete(name);
      }
    },
  };
}

function createGraph(nodes) {
  return {
    nodes(selector) {
      assert.equal(selector, '.course');
      return nodes;
    },
  };
}

test('일반 로드맵에서는 과목명과 기존 표시를 유지한다', () => {
  assert.deepEqual(
    getPersonalNodeView(
      null,
      'digital-logic-1',
      '디지털논리회로1'
    ),
    {
      className: '',
      label: '디지털논리회로1',
      statusLabel: null,
    }
  );
});

test('과목의 이수 상태별 클래스와 기호를 반환한다', () => {
  const personal = createPersonalRoadmap();

  const cases = [
    {
      id: 'digital-logic-1',
      name: '디지털논리회로1',
      className: 'personal-completed',
      symbol: '✓',
      statusLabel: '이수 완료',
    },
    {
      id: 'data-structure-design',
      name: '데이터구조설계',
      className: 'personal-in-progress',
      symbol: '▶',
      statusLabel: '수강 중',
    },
    {
      id: 'computer-architecture',
      name: '컴퓨터구조',
      className: 'personal-planned',
      symbol: '+',
      statusLabel: '수강 예정',
    },
    {
      id: 'operating-systems',
      name: '운영체제',
      className: 'personal-unregistered',
      symbol: '·',
      statusLabel: '미등록',
    },
  ];

  for (const item of cases) {
    assert.deepEqual(
      getPersonalNodeView(
        personal,
        item.id,
        item.name
      ),
      {
        className:
          `is-personal ${item.className}`,
        label:
          `${item.symbol} ${item.name}`,
        statusLabel:
          item.statusLabel,
      }
    );
  }
});

test('기존 학기 미지정 안내 문구를 유지한다', () => {
  const personal = createPersonalRoadmap();

  const result = getPersonalNodeView(
    personal,
    'eng-design-intro',
    '공학설계입문\n(학기 미지정)'
  );

  assert.equal(
    result.label,
    '· 공학설계입문\n(학기 미지정)'
  );
});

test('개인 이수 상태를 적용해도 기존 강조 클래스를 유지한다', () => {
  const node = createNode(
    'digital-logic-1',
    '디지털논리회로1',
    [
      'course',
      'is-selected',
      'is-focused',
    ]
  );

  applyPersonalNodeStates(
    createGraph([node]),
    createPersonalRoadmap()
  );

  assert.equal(
    node.data('label'),
    '✓ 디지털논리회로1'
  );

  assert.ok(node.classes.has('course'));
  assert.ok(node.classes.has('is-selected'));
  assert.ok(node.classes.has('is-focused'));
  assert.ok(node.classes.has('is-personal'));
  assert.ok(node.classes.has('personal-completed'));
});

test('여러 번 그래프를 갱신해도 상태 기호가 중복되지 않는다', () => {
  const node = createNode(
    'digital-logic-1',
    '디지털논리회로1'
  );

  const graph = createGraph([node]);
  const personal = createPersonalRoadmap();

  for (let i = 0; i < 3; i++) {
    applyPersonalNodeStates(graph, personal);
  }

  assert.equal(
    node.data('label'),
    '✓ 디지털논리회로1'
  );

  assert.equal(
    node.data('baseLabel'),
    '디지털논리회로1'
  );
});

test('새로운 수강 계획을 적용하면 이전 이수 상태를 제거한다', () => {
  const node = createNode(
    'computer-architecture',
    '컴퓨터구조'
  );

  const graph = createGraph([node]);

  applyPersonalNodeStates(
    graph,
    createPersonalRoadmap()
  );

  assert.ok(
    node.classes.has('personal-planned')
  );

  const updatedPlan = createEmptyPlan(
    curriculum.curriculumId
  );

  updatedPlan.completedCourses.push({
    courseId: 'computer-architecture',
    termId: '2027-1',
    earnedCredits: 3,
  });

  applyPersonalNodeStates(
    graph,
    buildPersonalRoadmap(
      updatedPlan,
      curriculum
    )
  );

  assert.ok(
    !node.classes.has('personal-planned')
  );

  assert.ok(
    node.classes.has('personal-completed')
  );

  assert.equal(
    node.data('label'),
    '✓ 컴퓨터구조'
  );
});

test('일반 로드맵으로 전환하면 개인 상태 표시를 제거한다', () => {
  const node = createNode(
    'digital-logic-1',
    '디지털논리회로1',
    ['course', 'is-related']
  );

  const graph = createGraph([node]);

  applyPersonalNodeStates(
    graph,
    createPersonalRoadmap()
  );

  applyPersonalNodeStates(graph, null);

  assert.deepEqual(
    [...node.classes],
    ['course', 'is-related']
  );

  assert.equal(
    node.data('label'),
    '디지털논리회로1'
  );
});

test('보기 방식에 따라 개인 로드맵 표시 여부를 결정한다', () => {
  const personal = createPersonalRoadmap();

  assert.equal(
    getActivePersonalRoadmap(personal, 'general'),
    null
  );

  assert.equal(
    getActivePersonalRoadmap(personal, 'personal'),
    personal
  );

  assert.equal(
    getActivePersonalRoadmap(null, 'personal'),
    null
  );
});

test('일반 로드맵에서는 기존 진로 트랙 필터만 적용한다', () => {
  const course = {
    id: 'digital-logic-1',
    tags: ['semiconductor-iot'],
  };

  assert.equal(
    matchesRoadmapFilters(course, {
      track: 'semiconductor-iot',
      statusFilter: 'planned',
    }),
    true
  );

  assert.equal(
    matchesRoadmapFilters(course, {
      track: 'bigdata-ai',
    }),
    false
  );
});

test('개인 로드맵에서 이수 상태별 과목을 필터링한다', () => {
  const personal = createPersonalRoadmap();

  const cases = [
    ['digital-logic-1', 'completed'],
    ['data-structure-design', 'in_progress'],
    ['computer-architecture', 'planned'],
    ['operating-systems', 'unregistered'],
  ];

  for (const [courseId, status] of cases) {
    const course = curriculum.courses.find(
      (item) => item.id === courseId
    );

    assert.equal(
      matchesRoadmapFilters(course, {
        personalRoadmap: personal,
        statusFilter: status,
      }),
      true
    );

    assert.equal(
      matchesRoadmapFilters(course, {
        personalRoadmap: personal,
        statusFilter: status === 'completed'
          ? 'planned'
          : 'completed',
      }),
      false
    );
  }
});

test('진로 트랙과 이수 상태 조건을 모두 만족해야 한다', () => {
  const personal = createPersonalRoadmap();

  const course = {
    id: 'digital-logic-1',
    tags: ['semiconductor-iot'],
  };

  assert.equal(
    matchesRoadmapFilters(course, {
      track: 'semiconductor-iot',
      statusFilter: 'completed',
      personalRoadmap: personal,
    }),
    true
  );

  assert.equal(
    matchesRoadmapFilters(course, {
      track: 'bigdata-ai',
      statusFilter: 'completed',
      personalRoadmap: personal,
    }),
    false
  );

  assert.equal(
    matchesRoadmapFilters(course, {
      track: 'semiconductor-iot',
      statusFilter: 'planned',
      personalRoadmap: personal,
    }),
    false
  );
});

test('전체 상태 필터에서는 모든 개인 이수 상태를 허용한다', () => {
  const personal = createPersonalRoadmap();

  const courses = curriculum.courses.filter(
    (course) => matchesRoadmapFilters(course, {
      track: 'all',
      statusFilter: 'all',
      personalRoadmap: personal,
    })
  );

  assert.equal(
    courses.length,
    curriculum.courses.length
  );
});

test('필터 결과의 과목 수는 개인 이수 상태 집계와 일치한다', () => {
  const personal = createPersonalRoadmap();

  for (const [status, count] of Object.entries(
    personal.counts
  )) {
    const filtered = curriculum.courses.filter(
      (course) => matchesRoadmapFilters(course, {
        statusFilter: status,
        personalRoadmap: personal,
      })
    );

    assert.equal(filtered.length, count);
  }
});

test('보기 방식을 변경해도 기존 개인 이수내역을 유지한다', () => {
  const personal = createPersonalRoadmap();

  const original = structuredClone(personal);

  const general = getActivePersonalRoadmap(
    personal,
    'general'
  );

  assert.equal(general, null);

  const restored = getActivePersonalRoadmap(
    personal,
    'personal'
  );

  assert.deepEqual(restored, original);
});

test('존재하지 않는 과목은 필터링 대상에서 제외한다', () => {
  assert.equal(
    matchesRoadmapFilters(undefined),
    false
  );
});
