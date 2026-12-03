// 전공 로드맵 화면: 교육과정을 불러와 Cytoscape 그래프로 그리고, 과목 선택·트랙 필터를 처리합니다.
import { buildCourseGraph, findFollowUps, findPrerequisites } from '/shared/curriculum/graph.js';
import { escapeHtml, formatOfferedTerms } from '/roadmap/html.js';
import { choosePopupPosition, isBetter } from '/roadmap/popup-position.js';
import { computePositions, countColumns, routeEdges } from '/roadmap/positions.js';
import { activeSection, COMPACT_QUERY, fitColumns, fitCompactColumns, isEdgeShown, isTouchMoved, nextCourseByKey, SECTION_PADDING } from '/roadmap/view-rules.js';
import {
  receivePersonalRoadmap,
} from './personal-channel.js';
import {
  applyPersonalNodeStates,
  getActivePersonalRoadmap,
  matchesRoadmapFilters,
  getPersonalCourseDetail,
} from './personal-view.js';

const CYTOSCAPE_URL = 'https://cdn.jsdelivr.net/npm/cytoscape@3.30.2/dist/cytoscape.esm.min.mjs';
const DEPARTMENT_ID = 'ce';

const CATEGORY_LABELS = {
  major_required: '전공필수',
  major_elective: '전공선택',
  general_required: '교양필수',
  general_elective: '교양선택',
  foundation_required: '기초필수',
  foundation_elective: '기초선택',
  free_elective: '자유선택',
  unknown: '확인 필요',
};

const TAG_LABELS = {
  'bigdata-ai': '빅데이터 및 인공지능',
  'semiconductor-iot': '반도체 및 IoT',
  'hw-sw-convergence': 'HW/SW 융복합',
};

const OFFERED_LABELS = { 1: '1학기', 2: '2학기', S: '여름학기', W: '겨울학기' };

const elements = {
  filter: document.getElementById('track-filter'),
  stage: document.getElementById('roadmap-stage'),
  legend: document.getElementById('roadmap-legend'),
  years: document.getElementById('roadmap-years'),
  scroller: document.getElementById('roadmap-scroller'),
  graph: document.getElementById('roadmap-graph'),
  status: document.getElementById('roadmap-status'),
  detail: document.getElementById('course-detail'),
  announce: document.getElementById('roadmap-announce'),
  personalNotice: document.getElementById('personal-roadmap-notice'),
  title: document.getElementById('roadmap-title'),
  mode: document.getElementById('roadmap-mode'),
  personalPanel: document.getElementById('personal-roadmap-panel'),
  statusFilter: document.getElementById('roadmap-status-filter'),
  statusReset: document.getElementById('roadmap-status-reset'),
  reviewWarning: document.getElementById('roadmap-review-warning'),
};

const state = {
  curriculum: null,
  courseById: new Map(),
  graph: null,
  cy: null,
  track: 'all',
  sectionLefts: [], // 학년 섹션을 왼쪽에 맞춰 보여 주는 스크롤 위치
  selectedId: null,
  focusId: null,
  personalRoadmap: null,
  viewMode: 'general',
  statusFilter: 'all',
};

function showStatus(message) {
  elements.status.hidden = false;
  elements.status.textContent = message;
}

// styles.css의 디자인 토큰 값을 읽어 그래프 색으로 씁니다. (색을 직접 쓰지 않기 위함)
function readTokens() {
  const style = getComputedStyle(document.documentElement);
  const token = (name) => style.getPropertyValue(name).replace(/\s+/g, ' ').trim(); // 여러 줄 값(글꼴)도 한 줄로
  return {
    bg: token('--color-bg'),
    surface: token('--color-surface'),
    ink: token('--color-ink'),
    muted: token('--color-ink-muted'),
    line: token('--color-line'),
    lineSoft: token('--color-line-soft'),
    accent: token('--color-accent'),
    accentSoft: token('--color-accent-soft'),
    accentInk: token('--color-accent-ink'),
    error: token('--color-error'),
    roadmapCompleted: token('--color-roadmap-completed'),
    roadmapInProgress: token('--color-roadmap-in-progress'),
    roadmapPlanned: token('--color-roadmap-planned'),
    font: token('--font-sans').replace(/['"]/g, ''), // Cytoscape는 따옴표 있는 글꼴 이름을 받지 않음
  };
}

// 동작 줄이기를 켠 사용자에게는 애니메이션 없이 바로 바뀌게 합니다.
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const compact = window.matchMedia(COMPACT_QUERY); // 휴대폰 화면
const HIGHLIGHT_MS = 320; // 과목을 눌렀을 때 강조가 자연스럽게 바뀌는 시간 (Cytoscape는 밀리초 단위)

function graphStyle(color) {
  const duration = reducedMotion.matches ? 0 : HIGHLIGHT_MS;
  const transition = (properties) => ({
    'transition-property': properties,
    'transition-duration': duration,
    'transition-timing-function': 'ease-in-out-sine',
  });

  return [
    {
      selector: 'node.course',
      style: {
        shape: 'round-rectangle',
        width: 'data(w)',
        height: 'data(h)',
        'background-color': color.surface,
        'border-width': 1,
        'border-color': color.line,
        label: 'data(label)',
        color: color.ink,
        'font-family': color.font,
        'font-size': 17,
        'text-valign': 'center',
        'text-halign': 'center',
        'text-wrap': 'wrap',
        'text-overflow-wrap': 'anywhere', // 띄어쓰기 없는 긴 과목명도 상자 안에서 줄바꿈
        'text-max-width': 'data(textWidth)',
        ...transition('opacity, background-color, border-color, border-width, color'),
      },
    },
    {
      selector: 'node.course[category = "major_required"]',
      style: { 'background-color': color.accentSoft, 'border-color': color.accent, 'border-width': 2, 'font-weight': 700 },
    },
    {
      // 학년 묶음 상자 (안의 과목에 맞춰 크기가 자동으로 정해짐)
      selector: 'node.year',
      style: {
        shape: 'round-rectangle',
        'background-color': color.bg,
        'border-width': 1,
        'border-color': color.lineSoft,
        padding: SECTION_PADDING,
        label: 'data(label)',
        color: color.accent,
        'font-family': color.font,
        'font-size': 22,
        'font-weight': 800,
        'text-valign': 'top',
        'text-halign': 'center',
        'text-margin-y': -10,
        events: 'no',
      },
    },
    {
      selector: 'node.term',
      style: {
        shape: 'rectangle',
        width: 'data(w)',
        height: 24,
        'background-opacity': 0,
        label: 'data(label)',
        color: color.muted,
        'font-family': color.font,
        'font-size': 16,
        'font-weight': 700,
        'text-valign': 'center',
        events: 'no',
      },
    },
    {
      // 학년 섹션 높이를 모두 같게 맞추려고 맨 아래 행에 두는 보이지 않는 점
      selector: 'node.spacer',
      style: { width: 'data(w)', height: 1, opacity: 0, events: 'no' },
    },
    {
      // 화살표는 가로·세로 직선으로만. 붙는 곳(포트)과 꺾이는 점은 positions.js의 routeEdges가 정합니다.
      selector: 'edge',
      style: {
        width: 1.5,
        'source-endpoint': 'data(sourceEndpoint)',
        'target-endpoint': 'data(targetEndpoint)',
        'target-arrow-shape': 'triangle',
        'arrow-scale': 0.9,
        'line-color': color.line,
        'target-arrow-color': color.line,
        ...transition('opacity, line-color, target-arrow-color, width'),
      },
    },
    { selector: 'edge.straight', style: { 'curve-style': 'straight' } },
    {
      selector: 'edge.bent',
      style: {
        'curve-style': 'segments',
        'edge-distances': 'node-position',
        'segment-weights': 'data(weights)',
        'segment-distances': 'data(distances)',
      },
    },
    {
      selector: 'edge[relation = "recommended"]',
      style: { 'line-style': 'dashed', 'line-color': color.muted, 'target-arrow-color': color.muted, opacity: 0.55 },
    },
    {
      selector: 'edge[relation = "hard"]',
      style: { width: 2.5, 'line-color': color.error, 'target-arrow-color': color.error },
    },
    { selector: '.is-faded', style: { opacity: 0.15 } },
    // 권장 선행 점선은 기본으로 숨기고, 과목을 고르면 그 과목 경로의 점선만 나타남 (view-rules.js의 isEdgeShown)
    { selector: 'edge.is-hidden', style: { opacity: 0, events: 'no' } },
    {
      selector: 'node.is-selected',
      style: { 'background-color': color.accent, 'border-color': color.accent, color: color.accentInk, 'border-width': 2 },
    },
    { selector: 'node.is-related', style: { 'border-color': color.accent, 'border-width': 3, opacity: 1 } },
    // 개인 로드맵의 이수 상태는 배경색과 기호로 구분합니다.
    {
      selector: 'node.course.personal-completed',
      style: {
        'background-color': color.roadmapCompleted,
        color: color.ink,
      },
    },
    {
      selector: 'node.course.personal-in-progress',
      style: {
        'background-color': color.roadmapInProgress,
        color: color.ink,
      },
    },
    {
      selector: 'node.course.personal-planned',
      style: {
        'background-color': color.roadmapPlanned,
        color: color.ink,
      },
    },
    {
      selector: 'node.course.personal-unregistered',
      style: {
        'background-color': color.surface,
        color: color.ink,
      },
    },

    // 상태 기호가 추가되므로 글자 크기를 조금 줄입니다.
    {
      selector: 'node.course.is-personal',
      style: {
        'font-size': 15,
      },
    },

    // 개인 로드맵에서는 과목 선택 시에도 이수 상태의 배경색을 유지합니다.
    {
      selector: 'node.course.is-personal.is-selected',
      style: {
        'border-color': color.accent,
        'border-width': 4,
        opacity: 1,
      },
    },
    // 키보드로 옮겨 다닐 때 지금 과목 표시 (상자 바깥 테두리)
    {
      selector: 'node.is-focused',
      style: { 'underlay-color': color.accent, 'underlay-opacity': 0.35, 'underlay-padding': 6, 'underlay-shape': 'round-rectangle' },
    },
    { selector: 'edge.is-path', style: { opacity: 1, width: 3, 'z-index': 10 } },
    {
      selector: 'edge.is-path[relation = "recommended"]',
      style: { 'line-color': color.accent, 'target-arrow-color': color.accent },
    },
  ];
}

// Cytoscape의 segments 선은 꺾이는 점을 "시작→끝 직선 위 비율(weight) + 직선에서 떨어진 거리(distance)"로 받습니다.
function toSegmentData(source, target, points) {
  const dx = target.x - source.x;
  const dy = target.y - source.y;
  const length = Math.hypot(dx, dy);
  const weights = [];
  const distances = [];
  for (const point of points) {
    const px = point.x - source.x;
    const py = point.y - source.y;
    weights.push((px * dx + py * dy) / (length * length));
    distances.push((py * dx - px * dy) / length);
  }
  return { weights, distances };
}

function buildElements(curriculum, positions) {
  const parentOf = (year) => (year === null ? 'year:none' : `year:${year}`);

  const nodes = positions.years.flatMap((year) => [
    { group: 'nodes', classes: 'year', data: { id: year.id, label: year.label }, selectable: false },
    {
      group: 'nodes',
      classes: 'spacer',
      data: { id: `${year.id}:spacer`, parent: year.id, w: positions.dims.nodeWidth },
      position: { x: year.x, y: positions.lastRowY + positions.dims.nodeHeight / 2 },
      selectable: false,
    },
  ]);

  for (const header of positions.headers) {
    nodes.push({
      group: 'nodes',
      classes: 'term',
      data: { id: header.id, label: header.label, parent: parentOf(header.year), w: positions.dims.nodeWidth },
      position: { x: header.x, y: header.y },
      selectable: false,
    });
  }

  for (const course of curriculum.courses) {
    const {
      x,
      y,
      year,
      wholeYear,
    } = positions.courses.get(course.id);

    const baseLabel = wholeYear
      ? `${course.name}\n(학기 미지정)`
      : course.name;

    nodes.push({
      group: 'nodes',
      classes: 'course',
      data: {
        id: course.id,
        label: baseLabel,
        baseLabel,
        category: course.category,
        parent: parentOf(year),
        w: positions.dims.nodeWidth,
        h: positions.dims.nodeHeight,
        textWidth: positions.dims.nodeWidth - 16,
      },
      position: { x, y },
    });
  }

  // 화살표 방향: 앞 과목 → 뒤 과목. 경로(붙는 곳·꺾이는 점)는 routeEdges가 한꺼번에 정해 서로 겹치지 않게 합니다.
  const edgeList = [];
  for (const [courseId, previousList] of state.graph.previous) {
    for (const { courseId: previousId, relation } of previousList) {
      edgeList.push({ id: `${relation}:${previousId}->${courseId}`, sourceId: previousId, targetId: courseId, relation });
    }
  }
  const routes = routeEdges(edgeList, positions);

  const edges = edgeList.map(({ id, sourceId, targetId, relation }) => {
    const { sourcePort, targetPort, points } = routes.get(id);
    const source = positions.courses.get(sourceId);
    const target = positions.courses.get(targetId);
    return {
      group: 'edges',
      // 처음부터 숨길 선은 숨긴 채로 추가 (보였다가 사라지는 전환이 생기지 않게)
      classes: `${points.length === 0 ? 'straight' : 'bent'}${isEdgeShown(relation, false) ? '' : ' is-hidden'}`,
      data: {
        id,
        source: sourceId,
        target: targetId,
        relation,
        sourceEndpoint: `${sourcePort.x}px ${sourcePort.y}px`,
        targetEndpoint: `${targetPort.x}px ${targetPort.y}px`,
        ...toSegmentData(source, target, points),
      },
    };
  });

  return [...nodes, ...edges];
}

function edgeId({ fromId, toId, relation }, direction) {
  return direction === 'prerequisites' ? `${relation}:${toId}->${fromId}` : `${relation}:${fromId}->${toId}`;
}

function activePersonalRoadmap() {
  return getActivePersonalRoadmap(
    state.personalRoadmap,
    state.viewMode
  );
}

function matchesFilters(course) {
  return matchesRoadmapFilters(course, {
    track: state.track,
    statusFilter: state.statusFilter,
    personalRoadmap: activePersonalRoadmap(),
  });
}

// 현재 로드맵 유형에 맞게 범례를 갱신합니다.
function renderRoadmapLegend() {
  const isPersonal = activePersonalRoadmap() !== null;

  elements.legend.classList.toggle(
    'is-personal',
    isPersonal
  );

  const personalItems = elements.legend.querySelectorAll(
    '[data-personal-legend]'
  );

  for (const item of personalItems) {
    item.hidden = !isPersonal;
  }
}

// 트랙 필터와 선택 과목에 맞춰 노드·화살표 강조를 다시 칠합니다.
function paint() {
  const { cy, selectedId } = state;
  renderRoadmapLegend();

  cy.batch(() => {
    cy.elements().removeClass('is-faded is-selected is-related is-path is-hidden');

    applyPersonalNodeStates(
      cy,
      activePersonalRoadmap()
    );

    if (!selectedId) {
      cy.nodes('.course').forEach((node) => {
        if (!matchesFilters(state.courseById.get(node.id()))) node.addClass('is-faded');
      });
      cy.edges().forEach((edge) => {
        if (!isEdgeShown(edge.data('relation'), false)) edge.addClass('is-hidden');
        else if (edge.source().hasClass('is-faded') || edge.target().hasClass('is-faded')) edge.addClass('is-faded');
      });
      return;
    }

    const prerequisites = findPrerequisites(state.graph, selectedId);
    const followUps = findFollowUps(state.graph, selectedId);
    const related = new Set([...prerequisites.courses, ...followUps.courses].map((item) => item.courseId));
    const pathEdges = new Set([
      ...prerequisites.edges.map((edge) => edgeId(edge, 'prerequisites')),
      ...followUps.edges.map((edge) => edgeId(edge, 'followUps')),
    ]);

    cy.nodes('.course').forEach((node) => {
      if (node.id() === selectedId) node.addClass('is-selected');
      else if (related.has(node.id())) node.addClass('is-related');
      else node.addClass('is-faded');
    });
    cy.edges().forEach((edge) => {
      const onPath = pathEdges.has(edge.id());
      if (!isEdgeShown(edge.data('relation'), onPath)) edge.addClass('is-hidden');
      else edge.addClass(onPath ? 'is-path' : 'is-faded');
    });
  });
}

function courseButton(courseId) {
  const course = state.courseById.get(courseId);
  return `<li><button type="button" class="course-detail__link" data-course-id="${escapeHtml(course.id)}">${escapeHtml(course.name)}</button></li>`;
}

function courseList(ids, emptyText) {
  if (ids.length === 0) return `<p class="course-detail__none">${emptyText}</p>`;
  return `<ul class="course-detail__list">${ids.map(courseButton).join('')}</ul>`;
}

// 개인 로드맵에서만 과목별 이수 정보를 표시합니다.
function renderPersonalCourseInfo(courseId) {
  const personal = getPersonalCourseDetail(
    activePersonalRoadmap(),
    courseId
  );

  if (!personal) {
    return '';
  }

  const termHtml = personal.termLabel
    ? `<p class="course-detail__personal-term">
        ${escapeHtml(personal.termLabel)}:
        ${escapeHtml(personal.termText)}
      </p>`
    : '';

  const noteHtml = personal.note
    ? `<p class="course-detail__personal-note">
        ${escapeHtml(personal.note)}
      </p>`
    : '';

  return `
    <section
      class="course-detail__personal"
      data-status="${escapeHtml(personal.status)}"
      aria-label="개인 이수 정보"
    >
      <h3 class="course-detail__personal-status">
        <span aria-hidden="true">
          ${escapeHtml(personal.symbol)}
        </span>
        ${escapeHtml(personal.statusLabel)}
      </h3>
      ${termHtml}
      ${noteHtml}
    </section>
  `;
}

function renderDetail() {
  const course = state.courseById.get(state.selectedId);
  if (!course) {
    closeDetail();
    return;
  }

  const prerequisites = findPrerequisites(state.graph, course.id);
  const followUps = findFollowUps(state.graph, course.id);
  const directNext = state.graph.next.get(course.id).map((item) => item.courseId);
  const isRequired = course.category === 'major_required';

  const hardHtml =
    course.hardPrerequisiteIds === null
      ? '<p class="course-detail__none course-detail__none--warn">공식 자료에서 아직 확인하지 못했습니다.</p>'
      : courseList(course.hardPrerequisiteIds, '없음');

  const unknownNote =
    prerequisites.unknownCourseIds.length > 0
      ? `<p class="course-detail__note">필수 선수가 확인되지 않은 과목이 있어(${prerequisites.unknownCourseIds
          .map((id) => escapeHtml(state.courseById.get(id).name))
          .join(', ')}) 실제로는 더 많을 수 있습니다.</p>`
      : '';

  const offered = escapeHtml(formatOfferedTerms(course.offeredTerms, OFFERED_LABELS));
  const tags = escapeHtml(course.tags.map((tag) => TAG_LABELS[tag] ?? tag).join(', ') || '없음');

  elements.detail.innerHTML = `
    <header class="course-detail__head">
      <span class="type ${isRequired ? 'type--required' : 'type--elective'}">${escapeHtml(CATEGORY_LABELS[course.category] ?? course.category)}</span>
      <h2>${escapeHtml(course.name)}</h2>
      <button type="button" class="button button--quiet course-detail__clear" data-action="clear">닫기</button>
    </header>
    <p class="course-detail__meta">
      ${activePersonalRoadmap() ? '교육과정 기준 ' : ''}${escapeHtml(course.credits)}학점 · 권장 학기 ${escapeHtml(course.recommendedTerm ?? '확인 필요')} · 개설 ${offered}
    </p>
    <p class="course-detail__tracks">진로 트랙 · ${tags}</p>
    ${renderPersonalCourseInfo(course.id)}
    <dl class="course-detail__relations">
      <dt>필수 선수</dt><dd>${hardHtml}</dd>
      <dt>권장 선행</dt><dd>${courseList(course.recommendedPreviousIds, '없음')}</dd>
      <dt>함께 듣기</dt><dd>${courseList(course.linkedCourseIds, '없음')}</dd>
      <dt>바로 다음</dt><dd>${courseList(directNext, '없음')}</dd>
    </dl>
    <p class="course-detail__summary">
      먼저 거쳐야 하는 과목 <strong>${prerequisites.courses.length}</strong>개 ·
      이어서 들을 수 있는 과목 <strong>${followUps.courses.length}</strong>개
    </p>
    ${unknownNote}`;

  openDetail();
}

// ---- 과목 정보 팝업 ----
// 열기: 자리를 정한 뒤 살짝 아래에서 떠오르며 나타남 / 다른 과목 선택: 새 자리로 부드럽게 이동 / 닫기: 흐려지며 사라짐
const POPUP_MS = 200; // roadmap.css의 --popup-duration과 같은 값
// 팝업 폭 후보 (px). 넓은 것부터 시도
const POPUP_WIDTHS = [340, 280, 240, 200];
const POPUP_MOVE_MS = 260; // roadmap.css의 팝업 left/top 이동 시간과 같은 값
let closeTimer;

function openDetail() {
  const { detail } = elements;
  clearTimeout(closeTimer);
  const wasOpen = !detail.hidden && detail.classList.contains('is-open');
  detail.hidden = false;
  elements.stage.classList.add('is-detail-open');

  if (wasOpen) {
    movePopup();
    return;
  }
  detail.classList.add('is-placing'); // 처음 열 때는 자리 이동 애니메이션 없이 바로 그 자리에
  placeDetail();
  void detail.offsetWidth; // 닫힌 모습을 먼저 그리게 해서 나타나는 애니메이션이 보이도록 함
  detail.classList.remove('is-placing');
  detail.classList.add('is-open');
}

// 열려 있는 팝업을 새 자리로 옮깁니다. 위로 옮겨 가면 페이지가 짧아질 수 있으므로 높이를 붙잡고, 이동이 끝난 뒤 놓아 줍니다.
// reveal: 고른 자리가 화면을 조금 벗어나면 페이지를 스크롤할지 (가로 스크롤 뒤처럼 사용자가 다른 곳을 보는 중이면 false)
function movePopup({ reveal = true } = {}) {
  if (elements.detail.hidden || !state.selectedId) return;
  holdPageHeight();
  placeDetail({ reveal });
  releasePageHeight(POPUP_MOVE_MS);
}

function closeDetail() {
  const { detail } = elements;
  if (detail.hidden) return;
  holdPageHeight(); // 팝업이 사라져 페이지가 짧아져도 화면이 갑자기 끌려 올라가지 않게
  detail.classList.remove('is-open');
  elements.stage.classList.remove('is-detail-open');
  clearTimeout(closeTimer);
  const hide = () => {
    if (!detail.classList.contains('is-open')) {
      detail.hidden = true;
      detail.innerHTML = '';
    }
  };
  // 동작 줄이기: 기다리지 않고 바로 숨김
  if (reducedMotion.matches) hide();
  else closeTimer = setTimeout(hide, POPUP_MS);
  releasePageHeight(reducedMotion.matches ? 0 : POPUP_MS + 20); // 사라진 뒤 필요한 만큼만 부드럽게 올라감
}

// 화면에 그려진 선택 과목·관련 과목·강조 화살표·범례를 "가리면 안 되는 상자"로 모읍니다. (로드맵 창 기준 좌표)
function protectedBoxes() {
  const { cy } = state;
  const { scroller, stage, legend } = elements;
  const offsetX = scroller.offsetLeft + scroller.clientLeft - scroller.scrollLeft;
  const offsetY = scroller.offsetTop + scroller.clientTop - scroller.scrollTop;
  const zoom = cy.zoom();
  const pan = cy.pan();
  const toStage = (point) => ({ x: point.x * zoom + pan.x + offsetX, y: point.y * zoom + pan.y + offsetY });
  const inflate = (box, size) => ({ x1: box.x1 - size, y1: box.y1 - size, x2: box.x2 + size, y2: box.y2 + size });

  const boxes = [];
  cy.nodes('.is-selected, .is-related').forEach((node) => {
    const box = node.renderedBoundingBox({ includeLabels: false });
    const rect = inflate({ x1: box.x1 + offsetX, y1: box.y1 + offsetY, x2: box.x2 + offsetX, y2: box.y2 + offsetY }, 8);
    // 화면이 낮아 어딘가는 가려야 할 때도 고른 과목만은 가리지 않도록 무게를 크게
    if (node.hasClass('is-selected')) rect.weight = 1000;
    boxes.push(rect);
  });
  cy.edges('.is-path').forEach((edge) => {
    const points = [edge.sourceEndpoint(), ...(edge.segmentPoints() ?? []), edge.targetEndpoint()].map(toStage);
    for (let i = 1; i < points.length; i += 1) {
      const [a, b] = [points[i - 1], points[i]];
      boxes.push(inflate({ x1: Math.min(a.x, b.x), y1: Math.min(a.y, b.y), x2: Math.max(a.x, b.x), y2: Math.max(a.y, b.y) }, 8));
    }
  });

  const stageBox = stage.getBoundingClientRect();
  const legendBox = legend.getBoundingClientRect();
  if (legendBox.width > 0 && getComputedStyle(legend).position === 'absolute') {
    boxes.push(inflate({ x1: legendBox.left - stageBox.left, y1: legendBox.top - stageBox.top, x2: legendBox.right - stageBox.left, y2: legendBox.bottom - stageBox.top }, 8));
  }
  return boxes;
}

// 팝업 위치: 강조된 경로(선택 과목·관련 과목·화살표)를 가리지 않는 자리 중 선택 과목에 가장 가까운 곳.
// 다른(흐리게 된) 과목은 가려도 됩니다. 로드맵 창 아래로 넘어가도 됩니다.
function placeDetail({ reveal = true } = {}) {
  const { detail, scroller } = elements;
  if (detail.hidden || !state.selectedId) return;

  const node = state.cy.getElementById(state.selectedId);
  if (compact.matches) {
    // 휴대폰: 화면 아래에 붙는 창이라 자리를 계산하지 않고, 고른 과목이 창에 가리지 않게만 스크롤합니다.
    Object.assign(detail.style, { width: '', left: '', top: '' });
    if (reveal) revealAboveSheet(node);
    return;
  }
  const center = node.renderedPosition();
  const anchor = {
    x: center.x + scroller.offsetLeft + scroller.clientLeft - scroller.scrollLeft,
    y: center.y + scroller.offsetTop + scroller.clientTop - scroller.scrollTop,
  };
  // 로드맵이 세로로 길어 페이지를 스크롤합니다. 팝업은 "고른 과목과 함께 한 화면에 들어오는 높이" 안에서 자리를 고르고,
  // 그중 강조된 선을 가리지 않는 곳 → 지금 화면에 다 보이는 곳 → 과목에 가까운 곳 순서로 고릅니다.
  const stageTop = elements.stage.getBoundingClientRect().top;
  const topbar = topbarHeight();
  const view = { top: topbar + 12 - stageTop, bottom: window.innerHeight - 12 - stageTop };
  const usable = view.bottom - view.top;
  const nodeBox = node.renderedBoundingBox({ includeLabels: false });
  const nodeTop = nodeBox.y1 + anchor.y - center.y;
  const nodeBottom = nodeBox.y2 + anchor.y - center.y;
  const area = { width: elements.stage.clientWidth, height: scroller.offsetTop + scroller.offsetHeight };
  const obstacles = protectedBoxes();

  // 넓은 팝업부터 시도하고, 선을 가리면 폭을 줄여 학년 섹션 한 칸 안에 들어가게 해 봅니다.
  let best = null;
  for (const width of POPUP_WIDTHS) {
    detail.style.width = `${Math.min(width, area.width - 24)}px`; // 아주 좁은 화면에서는 창 너비에 맞춤
    const height = detail.offsetHeight;
    let minTop = Math.max(scroller.offsetTop + 12, nodeBottom - usable);
    let maxTop = Math.min(area.height - height, nodeTop + usable - height);
    if (maxTop < minTop) {
      // 팝업이 화면보다 커서 함께 못 들어가면 지금 화면 안에서만
      minTop = Math.max(scroller.offsetTop + 12, view.top);
      maxTop = Math.max(minTop, view.bottom - height);
    }
    const position = choosePopupPosition({ area, popup: { width: detail.offsetWidth, height }, obstacles, anchor, minTop, maxTop, view });
    // 폭끼리도 같은 순서로 비교 (선 안 가림 → 화면에 다 보임). 둘 다 0이면 더 좁힐 필요 없음
    if (!best || isBetter({ ...position, distance: 0 }, { ...best, distance: 0 })) best = { ...position, width, height };
    if (position.overlap === 0 && position.offscreen === 0) break;
  }
  const { left, top, width, height } = best;
  detail.style.width = `${Math.min(width, area.width - 24)}px`;
  detail.style.left = `${left}px`;
  detail.style.top = `${top}px`;
  if (reveal) revealPopup(top, height, view);
}

// 휴대폰: 고른 과목이 학년 바로가기 아래 ~ 과목 정보 창 위에 보이도록 필요한 만큼만 스크롤합니다.
function revealAboveSheet(node) {
  const box = node.renderedBoundingBox({ includeLabels: false });
  const graphTop = elements.graph.getBoundingClientRect().top;
  const viewTop = topbarHeight() + elements.years.offsetHeight + 12;
  const viewBottom = window.innerHeight - elements.detail.offsetHeight - 12;
  const [top, bottom] = [graphTop + box.y1, graphTop + box.y2];
  let shift = 0;
  if (top < viewTop) shift = top - viewTop;
  else if (bottom > viewBottom) shift = Math.min(bottom - viewBottom, top - viewTop);
  if (shift !== 0) window.scrollBy({ top: shift, behavior: reducedMotion.matches ? 'auto' : 'smooth' });
}

function topbarHeight() {
  return parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--topbar-height')) || 0;
}

// 고른 자리가 화면 위·아래로 조금 벗어나면, 팝업이 다 보일 만큼만 페이지를 스크롤합니다. (고른 과목도 같이 보이는 범위에서 고름)
function revealPopup(top, height, view) {
  const shift = top < view.top ? top - view.top : Math.max(0, top + height - view.bottom);
  if (shift !== 0) window.scrollBy({ top: shift, behavior: reducedMotion.matches ? 'auto' : 'smooth' });
}

// reveal: 과목 정보 팝업에서 고른 과목이 보이는 영역 밖에 있으면 가로 스크롤을 옮겨 가운데에 보여 줍니다.
function select(courseId, { reveal = false } = {}) {
  state.selectedId = state.courseById.has(courseId)
    ? courseId
    : null;

  if (state.selectedId) {
    state.focusId = state.selectedId;
  } else if (
    state.focusId &&
    !matchesFilters(
      state.courseById.get(state.focusId)
    )
  ) {
    state.focusId = null;
  }

  paint();

  if (reveal && state.selectedId) {
    revealCourse(state.selectedId);
  }

  renderDetail();

  showFocus(
    document.activeElement === elements.scroller
  );

  announceFocus();
}

// ---- 키보드 이동 ----
function moveFocus(courseId) {
  if (!courseId) return;
  state.focusId = courseId;
  showFocus(true);
  revealCourse(courseId, { placePopup: false });
  announceFocus();
}

// 포커스 표시는 그래프에 키보드 포커스가 있을 때만 보입니다.
function showFocus(visible) {
  state.cy.nodes('.is-focused').removeClass('is-focused');
  if (visible && state.focusId) state.cy.getElementById(state.focusId).addClass('is-focused');
}

// 현재 선택한 과목과 개인 이수 정보를 스크린 리더에 전달합니다.
function announceFocus() {
  const course = state.courseById.get(state.focusId);

  if (!course) {
    elements.announce.textContent = '';
    return;
  }

  const [year, term] = String(
    course.recommendedTerm ?? ''
  ).split('-');

  const when = year
    ? `${year}학년${term ? ` ${term}학기` : ''}`
    : '학기 확인 필요';

  const category =
    CATEGORY_LABELS[course.category] ?? course.category;

  const personal = getPersonalCourseDetail(
    activePersonalRoadmap(),
    course.id
  );

  const parts = [
    course.name,
    `권장 학기 ${when}`,
    category,
  ];

  if (personal) {
    parts.push(personal.statusLabel);

    if (personal.termLabel) {
      parts.push(
        `${personal.termLabel} ${personal.termText}`
      );
    }
  }

  const action = state.selectedId === course.id
    ? '과목 정보 열림. Enter 키로 닫기'
    : 'Enter 키로 과목 정보 열기';

  elements.announce.textContent =
    `${parts.join(', ')}. ${action}`;
}

// 고른 과목이 화면 밖이면 보이게 옮깁니다. (가로: 그래프 스크롤, 세로: 페이지 스크롤)
// placePopup: 스크롤이 끝난 뒤 팝업 자리를 다시 고를지 (키보드로 포커스만 옮길 때는 false)
function revealCourse(courseId, { placePopup = true } = {}) {
  const { scroller } = elements;
  const box = state.cy.getElementById(courseId).renderedBoundingBox();
  const outside = box.x1 < scroller.scrollLeft || box.x2 > scroller.scrollLeft + scroller.clientWidth;
  if (outside) scrollGraphTo((box.x1 + box.x2) / 2 - scroller.clientWidth / 2);
  // 휴대폰에서 과목 정보 창이 열려 있으면, 창 뒤에 가리지 않는 자리까지 스크롤
  if (compact.matches && elements.detail.classList.contains('is-open')) {
    revealAboveSheet(state.cy.getElementById(courseId));
    return;
  }
  // 위아래로 화면 밖이면 페이지를 스크롤해 가운데로
  const top = scroller.getBoundingClientRect().top + box.y1;
  const bottom = scroller.getBoundingClientRect().top + box.y2;
  if (top < 0 || bottom > window.innerHeight) {
    window.scrollTo({
      top: window.scrollY + (top + bottom) / 2 - window.innerHeight / 2,
      behavior: reducedMotion.matches ? 'auto' : 'smooth',
    });
    if (placePopup && !reducedMotion.matches) afterPageScroll(movePopup);
  }
}

// 페이지 스크롤이 끝나면 한 번 실행 (scrollend를 지원하지 않는 브라우저는 시간으로 대신)
function afterPageScroll(callback) {
  let done = false;
  const run = () => {
    if (done) return;
    done = true;
    window.removeEventListener('scrollend', run);
    callback();
  };
  window.addEventListener('scrollend', run, { once: true });
  setTimeout(run, 800);
}

// 개인 이수 현황과 필터 상태를 갱신합니다.
function renderPersonalControls() {
  const personal = activePersonalRoadmap();
  const hasPersonal = state.personalRoadmap !== null;

  elements.mode.hidden = !hasPersonal;
  elements.personalPanel.hidden = !personal;

  elements.title.textContent = personal
    ? '내 전공 로드맵'
    : '전공 로드맵';

  for (const button of elements.mode.querySelectorAll(
    '[data-roadmap-mode]'
  )) {
    button.setAttribute(
      'aria-pressed',
      String(
        button.dataset.roadmapMode === state.viewMode
      )
    );
  }

  if (!hasPersonal) {
    return;
  }

  elements.personalNotice.hidden = !personal;

  if (!personal) {
    return;
  }

  elements.personalNotice.textContent =
    `${personal.admissionYear}학번 · ` +
    `${state.curriculum.catalogYear}학년도 기준 교육과정`;

  for (const button of elements.statusFilter.querySelectorAll(
    '[data-status-filter]'
  )) {
    const status = button.dataset.statusFilter;

    button.querySelector('[data-count]').textContent =
      String(personal.counts[status]);

    button.setAttribute(
      'aria-pressed',
      String(state.statusFilter === status)
    );
  }

  elements.statusReset.setAttribute(
    'aria-pressed',
    String(state.statusFilter === 'all')
  );

  elements.reviewWarning.hidden =
    personal.reviewPendingCount === 0;

  elements.reviewWarning.textContent =
    personal.reviewPendingCount > 0
      ? `확인이 필요한 이수내역이 ${personal.reviewPendingCount}개 있습니다.`
      : '';
}

// 필터 변경 후 선택 과목과 키보드 포커스를 갱신합니다.
function refreshFilteredRoadmap() {
  renderPersonalControls();

  if (
    state.selectedId &&
    !matchesFilters(
      state.courseById.get(state.selectedId)
    )
  ) {
    state.selectedId = null;
  }

  if (
    state.focusId &&
    !matchesFilters(
      state.courseById.get(state.focusId)
    )
  ) {
    state.focusId = null;
  }

  select(state.selectedId);
}

function renderFilter() {
  const options = [{ id: 'all', label: '전체' }, ...state.curriculum.tags.map((tag) => ({ id: tag, label: TAG_LABELS[tag] ?? tag }))];
  elements.filter.innerHTML = options
    .map(
      (option) =>
        `<button type="button" class="chip" data-track="${escapeHtml(option.id)}" aria-pressed="${option.id === state.track}">${escapeHtml(option.label)}</button>`,
    )
    .join('');
}

// Cytoscape는 끌기 기능을 꺼도 손가락 이동(touchmove)의 기본 동작을 막아 휴대폰에서 스크롤이 안 됩니다.
// Cytoscape(window에서 듣고 있음)까지 전달하지 않아 브라우저 스크롤을 살립니다.
// 대신 Cytoscape가 이동을 몰라 스크롤도 누르기(tap)로 볼 수 있으므로, 움직였는지 직접 기억합니다.
// 반환: 이번 터치가 스크롤이었는지 알려 주는 함수
function trackTouchMove() {
  const { graph } = elements;
  let start = null;
  let moved = false;
  const toPoint = (touch) => ({ x: touch.clientX, y: touch.clientY });
  const options = { capture: true, passive: true };

  graph.addEventListener('touchstart', (event) => {
    if (event.touches.length > 1) {
      moved = true; // 두 손가락 동작은 누르기가 아님
      return;
    }
    start = toPoint(event.touches[0]);
    moved = false;
  }, options);
  graph.addEventListener('touchmove', (event) => {
    event.stopPropagation();
    if (!start || isTouchMoved(start, toPoint(event.touches[0]))) moved = true;
  }, options);
  graph.addEventListener('mousedown', () => (moved = false), options); // 터치 뒤에 마우스를 쓰는 기기
  return () => moved;
}

function bindEvents() {
  const touchMoved = trackTouchMove();
  state.cy.on('tap', 'node.course', (event) => {
    if (touchMoved()) return;
    const id = event.target.id();
    select(state.selectedId === id ? null : id);
  });
  state.cy.on('tap', (event) => {
    if (event.target === state.cy && !touchMoved()) select(null);
  });
  state.cy.on('mouseover', 'node.course', () => elements.graph.classList.add('is-pointer'));
  state.cy.on('mouseout', 'node.course', () => elements.graph.classList.remove('is-pointer'));

  elements.filter.addEventListener('click', (event) => {
    const button = event.target.closest('[data-track]');

    if (!button) {
      return;
    }

    state.track = button.dataset.track;

    // 기존 버튼을 유지하면서 선택 상태만 갱신합니다.
    for (const item of elements.filter.querySelectorAll(
      '[data-track]'
    )) {
      item.setAttribute(
        'aria-pressed',
        String(item.dataset.track === state.track)
      );
    }

    refreshFilteredRoadmap();
  });

  // 전체 로드맵과 내 로드맵 전환
  elements.mode.addEventListener('click', (event) => {
    const button = event.target.closest(
      '[data-roadmap-mode]'
    );

    if (!button || !state.personalRoadmap) {
      return;
    }

    const mode = button.dataset.roadmapMode;

    if (
      !['general', 'personal'].includes(mode) ||
      mode === state.viewMode
    ) {
      return;
    }

    state.viewMode = mode;
    state.statusFilter = 'all';
    state.selectedId = null;
    state.focusId = null;

    refreshFilteredRoadmap();
  });

  // 이수 상태 카드 선택
  elements.statusFilter.addEventListener('click', (event) => {
    const button = event.target.closest(
      '[data-status-filter]'
    );

    const personal = activePersonalRoadmap();

    if (!button || !personal) {
      return;
    }

    const status = button.dataset.statusFilter;

    if (!Object.hasOwn(personal.counts, status)) {
      return;
    }

    state.statusFilter =
      state.statusFilter === status
        ? 'all'
        : status;

    refreshFilteredRoadmap();
  });

  // 이수 상태 필터 초기화
  elements.statusReset.addEventListener('click', () => {
    if (!activePersonalRoadmap()) {
      return;
    }

    state.statusFilter = 'all';

    refreshFilteredRoadmap();
  });

  elements.detail.addEventListener('click', (event) => {
    const link = event.target.closest('[data-course-id]');
    if (link) select(link.dataset.courseId, { reveal: true });
    if (event.target.closest('[data-action="clear"]')) select(null);
  });

  // 가로로 스크롤하면 강조된 경로의 화면 위치가 바뀌므로, 스크롤이 멈추면 팝업 자리를 다시 고릅니다.
  let scrollTimer;
  elements.scroller.addEventListener('scroll', () => {
    paintYears();
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => movePopup({ reveal: false }), 120);
  });

  elements.years.addEventListener('click', (event) => {
    const button = event.target.closest('[data-section]');
    if (button) scrollGraphTo(state.sectionLefts[Number(button.dataset.section)]);
  });

  // 키보드: 로드맵 그래프에 포커스가 있을 때 방향키로 과목을 옮겨 다니고 Enter·Space로 과목 정보를 엽니다.
  const { scroller } = elements;
  scroller.addEventListener('keydown', (event) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      const items = state.cy
        .nodes('.course')
        .filter((node) => matchesFilters(state.courseById.get(node.id())))
        .map((node) => ({ id: node.id(), ...node.position() }));
      moveFocus(nextCourseByKey(items, state.focusId, event.key));
    } else if (
      (event.key === 'Enter' || event.key === ' ') &&
      state.focusId &&
      (
        state.focusId === state.selectedId ||
        matchesFilters(
          state.courseById.get(state.focusId)
        )
      )
    ) {
      event.preventDefault();
      select(state.selectedId === state.focusId ? null : state.focusId);
      announceFocus();
    }
  });
  scroller.addEventListener('focus', () => {
    showFocus(true);
    announceFocus();
  });
  scroller.addEventListener('blur', () => showFocus(false));

  // 창 높이만 바뀌어도(너비가 같아 그래프는 그대로) 팝업이 화면 밖에 걸리지 않게 자리를 다시 고릅니다.
  let heightTimer;
  let lastHeight = window.innerHeight;
  window.addEventListener('resize', () => {
    if (window.innerHeight === lastHeight) return;
    lastHeight = window.innerHeight;
    clearTimeout(heightTimer);
    heightTimer = setTimeout(() => movePopup({ reveal: !compact.matches }), 150); // 휴대폰은 주소창이 접힐 때도 높이가 바뀌므로 스크롤하지 않음
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && state.selectedId) select(null);
  });

  // 로드맵 창 너비가 바뀌면 다시 그립니다. 창 크기를 바꿀 때뿐 아니라, 그래프가 길어져 페이지 세로 스크롤바가
  // 생기면서 너비가 줄어들 때도 해당됩니다. 끌어서 바꾸는 동안에는 기다렸다가, 멈추면 한 번만 다시 그립니다.
  let resizeTimer;
  new ResizeObserver(() => {
    if (elements.scroller.clientWidth === state.layoutWidth) return; // 높이만 바뀐 경우는 무시
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      layoutGraph();
      paint();
      showFocus(document.activeElement === elements.scroller); // 노드를 새로 만들었으니 포커스 표시를 다시
      movePopup();
    }, 150);
  }).observe(elements.scroller);
}

// ---- 로드맵 가로 이동: 목표 위치까지 짧게 미끄러지듯 ----
const smoothScroll = { target: null, current: 0, frame: 0 };
const SCROLL_EASE = 0.2; // 한 프레임에 남은 거리의 몇 %를 움직일지

// scrollGraphTo(기준 위치, 더할 거리) — 목표를 정하고 애니메이션을 시작합니다.
function scrollGraphTo(base, delta = 0) {
  const { scroller } = elements;
  const max = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
  const target = Math.min(max, Math.max(0, base + delta));

  // 동작 줄이기: 바로 이동
  if (reducedMotion.matches) {
    scroller.scrollLeft = target;
    return;
  }
  if (smoothScroll.target === null) smoothScroll.current = scroller.scrollLeft;
  smoothScroll.target = target;
  if (!smoothScroll.frame) smoothScroll.frame = requestAnimationFrame(stepSmoothScroll);
}

function stepSmoothScroll() {
  const { scroller } = elements;
  const distance = smoothScroll.target - smoothScroll.current;
  if (Math.abs(distance) < 0.5) {
    scroller.scrollLeft = smoothScroll.target;
    Object.assign(smoothScroll, { target: null, frame: 0 });
    return;
  }
  // 소수점 위치를 직접 기억해 둠 (scrollLeft는 정수로 반올림돼 아주 작은 이동이 멈출 수 있음)
  smoothScroll.current += distance * SCROLL_EASE;
  scroller.scrollLeft = smoothScroll.current;
  smoothScroll.frame = requestAnimationFrame(stepSmoothScroll);
}

// ---- 페이지 높이 붙잡기 ----
// 팝업은 로드맵 아래로 펼쳐져 페이지를 길게 만듭니다. 닫거나 위로 옮길 때 페이지가 갑자기 짧아지면
// 브라우저가 스크롤 위치를 억지로 끌어올려 화면이 "툭" 움직입니다.
// 그래서 바뀌기 전 높이를 붙잡아 두고, 화면을 억지로 옮기지 않습니다.
// 남은 빈 공간은 사용자가 직접 위로 스크롤하는 만큼만 줄여 나갑니다. (강제 이동 0)
let releaseTimer;

function holdPageHeight() {
  clearTimeout(releaseTimer);
  window.removeEventListener('scroll', shrinkHeldHeight);
  const height = document.documentElement.scrollHeight;
  const held = parseFloat(document.body.style.minHeight) || 0;
  document.body.style.minHeight = `${Math.max(height, held)}px`;
}

// 팝업까지 포함한 "원래 필요한" 페이지 높이 (문서 좌표)
function naturalPageHeight() {
  const { detail } = elements;
  const pageBottom = document.querySelector('.major-map').getBoundingClientRect().bottom + window.scrollY;
  if (detail.hidden || compact.matches) return pageBottom; // 휴대폰의 과목 정보 창은 화면에 고정됨
  const stageTop = elements.stage.getBoundingClientRect().top + window.scrollY;
  return Math.max(pageBottom, stageTop + parseFloat(detail.style.top) + detail.offsetHeight + 24);
}

// 지금 보이는 화면 아래 끝까지는 남겨 두고, 그보다 아래 빈 공간만 줄입니다.
function shrinkHeldHeight() {
  const natural = naturalPageHeight();
  const visibleBottom = window.scrollY + window.innerHeight;
  if (visibleBottom <= natural + 1) {
    document.body.style.minHeight = '';
    window.removeEventListener('scroll', shrinkHeldHeight);
    return;
  }
  document.body.style.minHeight = `${Math.ceil(visibleBottom)}px`;
}

function releasePageHeight(delay) {
  clearTimeout(releaseTimer);
  releaseTimer = setTimeout(() => {
    shrinkHeldHeight();
    if (document.body.style.minHeight) window.addEventListener('scroll', shrinkHeldHeight, { passive: true });
  }, delay);
}

// 로드맵 크기 맞추기: 화면 전체 너비를 학년 섹션 수(보통 4)로 나눠 씁니다.
// - 확대·축소 없이 글자 크기 그대로 (확대 비율 1)
// - 높이는 과목 수만큼 늘어나고 페이지를 위아래로 스크롤해서 봄
// - 창이 너무 좁으면 섹션을 줄이지 않고 가로 스크롤
// 사용자가 확대·축소하거나 끌어서 옮기는 기능은 끕니다.
const GRAPH_PADDING = 24;
const COMPACT_GRAPH_PADDING = 8;
const GRAPH_PADDING_TOP = 24; // 학년 제목은 섹션 상자 위에 붙으므로 boundingBox에 이미 포함됨

function layoutGraph() {
  const { cy } = state;
  const { scroller, graph } = elements;
  const courses = state.curriculum.courses;

  const padding = compact.matches ? COMPACT_GRAPH_PADDING : GRAPH_PADDING;
  const render = (available) => {
    const fit = (compact.matches ? fitCompactColumns : fitColumns)(available, countColumns(courses));
    const layout = computePositions(courses, { nodeWidth: fit.nodeWidth, columnWidth: fit.columnWidth });
    cy.batch(() => {
      cy.elements().remove();
      cy.add(buildElements(state.curriculum, layout));
    });
    return layout;
  };

  // 바깥 섹션 옆 통로로 지나가는 화살표만큼 넘치면, 그만큼 줄여 한 번 더 맞춤 (가로 스크롤이 생기지 않게)
  const available = scroller.clientWidth - padding * 2;
  let layout = render(available);
  let box = cy.elements().boundingBox();
  if (!compact.matches && box.w > available + 0.5) {
    layout = render(available - (box.w - available));
    box = cy.elements().boundingBox();
  }
  const width = Math.max(scroller.clientWidth, Math.ceil(box.w + padding * 2 - 1)); // 소수점 올림 때문에 1px 가로 스크롤이 생기지 않게
  graph.style.width = `${width}px`;
  graph.style.height = `${Math.ceil(box.h + GRAPH_PADDING_TOP + GRAPH_PADDING)}px`;

  cy.resize();
  cy.zoom(1);
  cy.pan({ x: (width - box.w) / 2 - box.x1, y: GRAPH_PADDING_TOP - box.y1 });
  state.layout = layout;
  state.layoutWidth = scroller.clientWidth;
  renderYears(padding);
}

// ---- 휴대폰: 학년 바로가기 ----
function renderYears(padding) {
  const { cy, layout } = state;
  state.sectionLefts = layout.years.map((year) => Math.max(0, cy.getElementById(year.id).renderedBoundingBox({ includeLabels: false }).x1 - padding));
  elements.years.innerHTML = layout.years
    .map((year, index) => `<button type="button" class="chip" data-section="${index}" aria-pressed="false">${escapeHtml(year.label)}</button>`)
    .join('');
  paintYears();
}

function paintYears() {
  const { scroller, years } = elements;
  const active = activeSection(state.sectionLefts, scroller.scrollLeft, scroller.scrollWidth - scroller.clientWidth);
  [...years.children].forEach((button, index) => button.setAttribute('aria-pressed', String(index === active)));
}

async function loadCurriculum() {
  const response = await fetch(`/api/curriculum/${DEPARTMENT_ID}`);
  const body = await response.json();
  if (!response.ok) throw new Error(body?.error?.message ?? '교육과정을 불러오지 못했습니다.');
  return body;
}

async function loadPersonalRoadmap(requestId, expiresAt) {
  const notice = elements.personalNotice;

  try {
    const personal = await receivePersonalRoadmap(
      window,
      requestId,
      state.curriculum,
      expiresAt
    );

    state.personalRoadmap = personal;
    state.viewMode = 'personal';
    state.statusFilter = 'all';

    refreshFilteredRoadmap();
  } catch {
    state.personalRoadmap = null;
    state.viewMode = 'general';
    state.statusFilter = 'all';

    refreshFilteredRoadmap();

    notice.hidden = false;

    notice.textContent =
      '개인 수강 계획을 불러오지 못했습니다. ' +
      '일반 로드맵을 표시합니다. ' +
      '커리메이커에서 다시 열어주세요.';
  }
}

async function start() {
  const params = new URLSearchParams(
    window.location.hash.slice(1)
  );

  const requestId = params.get('personal');
  const expiresAt = Number(params.get('expires'));

  // 전달 요청 ID는 새로고침 시 재사용하지 않습니다.
  if (requestId !== null) {
    window.history.replaceState(
      window.history.state,
      '',
      window.location.pathname + window.location.search
    );

    elements.personalNotice.hidden = false;
    elements.personalNotice.textContent =
      '개인 수강 계획을 불러오는 중입니다.';
  }

  let cytoscape;
  let curriculum;

  try {
    [{ default: cytoscape }, curriculum] = await Promise.all([
      import(CYTOSCAPE_URL),
      loadCurriculum(),
    ]);
  } catch (error) {
    showStatus(
      `로드맵을 불러오지 못했습니다. 인터넷 연결을 확인하고 새로고침해 주세요. (${error.message})`
    );

    if (requestId !== null) {
      elements.personalNotice.textContent =
        '개인 로드맵을 불러오지 못했습니다.';
    }

    return;
  }

  state.curriculum = curriculum;
  state.courseById = new Map(
    curriculum.courses.map(
      (course) => [course.id, course]
    )
  );

  state.graph = buildCourseGraph(curriculum.courses);

  elements.status.hidden = true;

  state.cy = cytoscape({
    container: elements.graph,
    style: graphStyle(readTokens()),
    layout: { name: 'preset' },
    userZoomingEnabled: false,
    userPanningEnabled: false,
    autoungrabify: true,
    boxSelectionEnabled: false,
  });

  renderFilter();
  bindEvents();
  layoutGraph();
  paint();

  // 개인 로드맵 요청인 경우에만 수강 계획을 수신합니다.
  if (requestId !== null) {
    await loadPersonalRoadmap(requestId, expiresAt);
  }
}

start();
