// 로드맵 화면의 보기 규칙 (화면과 분리된 순수 함수)

// 학년 섹션 크기: 확대·축소 없이(글자 크기 그대로) 화면 너비를 학년 섹션 수만큼 나눠 씁니다.
export const MIN_NODE_WIDTH = 150; // 이보다 좁아지면 줄이지 않고 가로 스크롤 (1024px 화면에서 학년 4개가 들어가는 크기)
export const MAX_NODE_WIDTH = 300; // 넓은 화면에서 과목 상자가 너무 길어지지 않게
export const MIN_COLUMN_GAP = 72; // 섹션 사이 빈칸 (화살표가 지나가는 세로 통로)
export const MAX_COLUMN_GAP = 160;
export const SECTION_PADDING = 16; // 학년 섹션 상자 안쪽 여백 (양옆)

// 휴대폰 화면: 학년 섹션 하나를 크게 보여 주고, 다음 섹션이 살짝 보이게 해 옆으로 더 있다는 것을 알립니다.
export const COMPACT_QUERY = '(max-width: 700px)'; // roadmap.css의 휴대폰 규칙과 같은 값
export const COMPACT_MIN_NODE_WIDTH = 180;
export const COMPACT_PEEK = 8 + SECTION_PADDING * 2; // 오른쪽에 살짝 보이는 다음 섹션 너비

export function fitCompactColumns(availableWidth, columnCount) {
  const count = Math.max(1, columnCount);
  const room = availableWidth - SECTION_PADDING * 2 - (MIN_COLUMN_GAP - SECTION_PADDING * 2) - COMPACT_PEEK;
  const nodeWidth = Math.min(MAX_NODE_WIDTH, Math.max(COMPACT_MIN_NODE_WIDTH, room));
  const columnWidth = nodeWidth + MIN_COLUMN_GAP;
  return { nodeWidth, columnWidth, width: columnWidth * (count - 1) + nodeWidth + SECTION_PADDING * 2 };
}

// 손가락이 이만큼(px) 넘게 움직이면 누르기가 아니라 스크롤로 봅니다.
export const TOUCH_MOVE_LIMIT = 10;

export function isTouchMoved(start, point) {
  return Math.hypot(point.x - start.x, point.y - start.y) > TOUCH_MOVE_LIMIT;
}

// 지금 보고 있는 학년 섹션 번호. lefts: 섹션마다 왼쪽에 맞춰 보여 주는 스크롤 위치
export function activeSection(lefts, scrollLeft, maxScroll) {
  if (lefts.length === 0) return -1;
  if (maxScroll > 0 && scrollLeft >= maxScroll - 1) return lefts.length - 1;
  return lefts.reduce((best, left, index) => (Math.abs(left - scrollLeft) < Math.abs(lefts[best] - scrollLeft) ? index : best), 0);
}

/**
 * availableWidth: 그래프를 그릴 수 있는 너비(px), columnCount: 학년 섹션 수
 * 반환: { nodeWidth, columnWidth, width }
 *   - columnWidth: 섹션 가운데 사이 거리 (= 과목 상자 너비 + 섹션 사이 빈칸)
 *   - width: 섹션 상자 바깥까지 포함한 전체 너비 (availableWidth보다 크면 가로 스크롤)
 */
export function fitColumns(availableWidth, columnCount) {
  const count = Math.max(1, columnCount);
  const room = availableWidth - SECTION_PADDING * 2;
  const nodeWidth = Math.min(MAX_NODE_WIDTH, Math.max(MIN_NODE_WIDTH, (room - MIN_COLUMN_GAP * (count - 1)) / count));
  const gap = count > 1 ? Math.min(MAX_COLUMN_GAP, Math.max(MIN_COLUMN_GAP, (room - nodeWidth * count) / (count - 1))) : MIN_COLUMN_GAP;
  const columnWidth = nodeWidth + gap;
  return { nodeWidth, columnWidth, width: nodeWidth * count + gap * (count - 1) + SECTION_PADDING * 2 };
}

// 화살표를 보일지: 필수 선수(빨간 선)는 항상, 권장 선행(점선)은 고른 과목의 경로에 있을 때만.
export function isEdgeShown(relation, onSelectedPath) {
  return relation === 'hard' || onSelectedPath === true;
}

// 키보드로 과목 옮겨 다니기: 지금 과목에서 방향키를 누르면 갈 과목을 고릅니다.
// - items: 고를 수 있는 과목 [{ id, x, y }] (그래프 좌표, x가 같으면 같은 학년 섹션)
// - ↑↓: 같은 섹션 안 위·아래 과목 / ←→: 옆 섹션에서 높이가 가장 가까운 과목 / Home·End: 처음·마지막 과목
// - 지금 과목이 없으면(처음 방향키를 누를 때) 첫 과목. 더 갈 곳이 없으면 그대로.
export function nextCourseByKey(items, currentId, key) {
  if (items.length === 0) return null;
  const ordered = [...items].sort((a, b) => a.x - b.x || a.y - b.y);
  if (key === 'Home') return ordered[0].id;
  if (key === 'End') return ordered[ordered.length - 1].id;
  const current = items.find((item) => item.id === currentId);
  if (!current) return ordered[0].id;

  const sameColumn = (item) => Math.abs(item.x - current.x) < 1;
  let found;
  if (key === 'ArrowDown') found = ordered.find((item) => sameColumn(item) && item.y > current.y);
  else if (key === 'ArrowUp') found = ordered.filter((item) => sameColumn(item) && item.y < current.y).at(-1);
  else if (key === 'ArrowRight' || key === 'ArrowLeft') {
    const step = key === 'ArrowRight' ? 1 : -1;
    const columnXs = [...new Set(ordered.map((item) => item.x))].filter((x) => (x - current.x) * step >= 1);
    if (columnXs.length > 0) {
      const columnX = step > 0 ? Math.min(...columnXs) : Math.max(...columnXs);
      found = ordered
        .filter((item) => Math.abs(item.x - columnX) < 1)
        .reduce((best, item) => (!best || Math.abs(item.y - current.y) < Math.abs(best.y - current.y) ? item : best), null);
    }
  }
  return (found ?? current).id;
}
