// 홈·공통 레이아웃 애니메이션 규칙 (PR #9 리뷰 후속)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { SIDEBAR_SLIDE_MS, sidebarCloseDelay } from '../public/layout.js';

const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
const homeHtml = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');

test('동작 줄이기 설정이면 사이드바를 기다리지 않고 바로 숨긴다', () => {
  assert.equal(sidebarCloseDelay(true), 0);
  assert.equal(sidebarCloseDelay(false), SIDEBAR_SLIDE_MS);
});

test('사이드바 대기 시간은 CSS의 --sidebar-duration과 같다', () => {
  const match = css.match(/--sidebar-duration:\s*([\d.]+)s/);
  assert.ok(match, '--sidebar-duration을 찾지 못함');
  assert.equal(Math.round(Number(match[1]) * 1000), SIDEBAR_SLIDE_MS);
});

// 홈 배경 이수표: HTML에 쓰인 data-step·data-order 값마다 CSS 지연 규칙이 있어야 순서대로 그려진다.
for (const [attribute, variable, defaultValue] of [
  ['data-step', '--step-index', '1'],
  ['data-order', '--order-index', '0'],
]) {
  test(`홈 이수표의 모든 ${attribute} 값에 CSS 지연 규칙이 있다`, () => {
    const values = new Set([...homeHtml.matchAll(new RegExp(`${attribute}="(\\d+)"`, 'g'))].map((m) => m[1]));
    assert.ok(values.size > 0);
    for (const value of values) {
      if (value === defaultValue) continue; // 기본값은 규칙 없이 0번째 지연
      const rule = new RegExp(`\\.roadmap \\[${attribute}='${value}'\\]\\s*\\{\\s*${variable}:`);
      assert.match(css, rule, `${attribute}="${value}" 규칙 없음`);
    }
  });
}

// 홈 배경 이수표는 실제 교육과정과 같아야 한다 (과목명·전공필수·선수 관계)
test('홈 이수표의 과목과 선은 실제 교육과정 데이터와 같다', () => {
  const { courses } = JSON.parse(readFileSync(new URL('../data/curricula/ce-2023.json', import.meta.url), 'utf8'));
  const byId = new Map(courses.map((course) => [course.id, course]));
  const shown = [...homeHtml.matchAll(/<g class="roadmap__course( roadmap__course--core)?" data-id="([^"]+)"[\s\S]*?<text[^>]*>([^<]+)</g)];
  assert.ok(shown.length > 0);
  for (const [, core, id, name] of shown) {
    assert.equal(byId.get(id)?.name, name);
    assert.equal(Boolean(core), byId.get(id).category === 'major_required', `${name} 전공필수 표시`);
  }

  const ids = new Set(shown.map((match) => match[2]));
  const expected = [...ids].flatMap((id) => {
    const course = byId.get(id);
    return [...(course.hardPrerequisiteIds ?? []), ...(course.recommendedPreviousIds ?? [])]
      .filter((previous) => ids.has(previous))
      .map((previous) => `${previous}>${id}`);
  });
  const drawn = [...homeHtml.matchAll(/data-from="([^"]+)" data-to="([^"]+)"/g)].map((match) => `${match[1]}>${match[2]}`);
  assert.deepEqual(drawn.sort(), expected.sort());
});
