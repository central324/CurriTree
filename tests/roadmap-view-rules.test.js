import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import {
  activeSection,
  COMPACT_MIN_NODE_WIDTH,
  COMPACT_QUERY,
  fitColumns,
  fitCompactColumns,
  isEdgeShown,
  isTouchMoved,
  MAX_COLUMN_GAP,
  MAX_NODE_WIDTH,
  MIN_COLUMN_GAP,
  MIN_NODE_WIDTH,
  TOUCH_MOVE_LIMIT,
} from '../public/roadmap/view-rules.js';

describe('학년 섹션 크기 (fitColumns)', () => {
  it('보통 화면(1024px)에서는 학년 4개가 가로 스크롤 없이 화면 너비에 맞는다', () => {
    const fit = fitColumns(1024 - 48 - 48, 4);
    assert.ok(fit.width <= 1024 - 48 - 48 + 0.001);
    assert.ok(fit.nodeWidth >= MIN_NODE_WIDTH);
  });

  it('창이 좁으면 과목 상자를 최소 너비 아래로 줄이지 않고 가로 스크롤로 넘긴다', () => {
    const fit = fitColumns(400, 4);
    assert.equal(fit.nodeWidth, MIN_NODE_WIDTH);
    assert.equal(fit.columnWidth, MIN_NODE_WIDTH + MIN_COLUMN_GAP);
    assert.ok(fit.width > 400);
  });

  it('넓은 화면에서도 과목 상자와 섹션 사이 빈칸은 최대값을 넘지 않는다', () => {
    const fit = fitColumns(5000, 4);
    assert.equal(fit.nodeWidth, MAX_NODE_WIDTH);
    assert.equal(fit.columnWidth, MAX_NODE_WIDTH + MAX_COLUMN_GAP);
  });

  it('섹션이 1개여도 0으로 나누지 않는다', () => {
    const fit = fitColumns(800, 1);
    assert.ok(Number.isFinite(fit.columnWidth));
    assert.equal(fitColumns(800, 0).nodeWidth, fit.nodeWidth);
  });
});

describe('휴대폰 로드맵', () => {
  it('360~430px에서 학년 섹션 하나가 다 보이고 다음 섹션도 일부 보인다', () => {
    for (const available of [312, 327, 382]) {
      const { nodeWidth, columnWidth } = fitCompactColumns(available, 5);
      assert.ok(nodeWidth + 32 <= available, `${available}: 섹션 하나가 다 보여야 함`);
      assert.ok(columnWidth < available, `${available}: 다음 섹션이 보여야 함`);
    }
  });

  it('과목 상자 너비는 최소·최대값을 지킨다', () => {
    assert.equal(fitCompactColumns(100, 5).nodeWidth, COMPACT_MIN_NODE_WIDTH);
    assert.equal(fitCompactColumns(2000, 5).nodeWidth, MAX_NODE_WIDTH);
    assert.ok(Number.isFinite(fitCompactColumns(300, 0).width));
  });

  it('화면 왼쪽에 가장 가까운 섹션을 고르고, 끝까지 밀면 마지막 섹션이다', () => {
    const lefts = [0, 300, 600, 900];
    assert.equal(activeSection(lefts, 0, 850), 0);
    assert.equal(activeSection(lefts, 170, 850), 1);
    assert.equal(activeSection(lefts, 600, 850), 2);
    assert.equal(activeSection(lefts, 850, 850), 3);
    assert.equal(activeSection(lefts, 0, 0), 0);
    assert.equal(activeSection([], 0, 0), -1);
  });

  it('조금 흔들린 누르기는 허용하고, 기준보다 많이 움직이면 스크롤로 본다', () => {
    const start = { x: 100, y: 100 };
    assert.equal(isTouchMoved(start, start), false);
    assert.equal(isTouchMoved(start, { x: 100, y: 100 + TOUCH_MOVE_LIMIT }), false);
    assert.equal(isTouchMoved(start, { x: 100, y: 100 - TOUCH_MOVE_LIMIT - 1 }), true);
    assert.equal(isTouchMoved(start, { x: 108, y: 108 }), true);
  });

  it('CSS의 휴대폰 너비와 JS의 너비가 같다', () => {
    const css = readFileSync(new URL('../public/roadmap/roadmap.css', import.meta.url), 'utf8');
    assert.ok(css.includes(`@media ${COMPACT_QUERY}`));
  });
});

describe('로드맵 화살표 표시 (isEdgeShown)', () => {
  it('필수 선수 선은 과목을 고르지 않아도 항상 보인다', () => {
    assert.equal(isEdgeShown('hard', false), true);
    assert.equal(isEdgeShown('hard', true), true);
  });

  it('권장 선행 선은 고른 과목의 경로에 있을 때만 보인다', () => {
    assert.equal(isEdgeShown('recommended', false), false);
    assert.equal(isEdgeShown('recommended', true), true);
  });
});
