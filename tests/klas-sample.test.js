import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  SAMPLE_CURRENT_TERM,
  SAMPLE_KLAS_TEXT,
} from '../public/klas/sample-data.js';

import { parseKlasText } from '../public/klas/parser.js';
import { matchParsedCourses } from '../public/klas/matcher.js';
import { buildMakerPlan } from '../public/klas/plan.js';
import { loadRealCurriculum } from './helpers/curriculum.js';

test('예시 KLAS 데이터가 정상적으로 파싱된다', () => {
  const result = parseKlasText(SAMPLE_KLAS_TEXT, {
    currentTermId: SAMPLE_CURRENT_TERM,
  });

  assert.equal(result.courses.length, 12);
  assert.deepEqual(result.warnings, []);

  assert.equal(
    result.courses.filter(
      (course) => course.completionStatus === 'completed'
    ).length,
    7
  );

  assert.equal(
    result.courses.filter(
      (course) => course.completionStatus === 'in_progress'
    ).length,
    4
  );

  assert.deepEqual(
    result.courses.slice(-4).map((course) => course.termId),
    ['2026-2', '2026-2', '2026-2', '2026-2']
  );
});

function matchSampleMajors() {
  const parsed = parseKlasText(SAMPLE_KLAS_TEXT, {
    currentTermId: SAMPLE_CURRENT_TERM,
  });

  const majorCourses = parsed.courses.filter(
    (course) =>
      course.category === 'major_required' ||
      course.category === 'major_elective'
  );

  return matchParsedCourses(majorCourses, loadRealCurriculum()).courses;
}

test('AI 추천을 체험할 미매칭 전공 과목이 하나 있다', () => {
  const majors = matchSampleMajors();

  assert.equal(majors.length, 9);
  assert.deepEqual(
    majors
      .filter((course) => course.match.status !== 'exact')
      .map((course) => [course.name, course.match.status]),
    [['자료구조및설계', 'unmatched']]
  );
});

test('자동 매칭된 과목의 학점·이수구분이 교육과정과 같다', () => {
  const courseMap = new Map(
    loadRealCurriculum().courses.map((course) => [course.id, course])
  );

  for (const row of matchSampleMajors()) {
    if (row.match.status !== 'exact') {
      continue;
    }

    const course = courseMap.get(row.match.courseId);

    assert.equal(row.credits, course.credits, row.name);
    assert.equal(row.category, course.category, row.name);
  }
});

test('예시 과목의 이수 학기가 교육과정의 권장 학기와 같다', () => {
  const courseMap = new Map(
    loadRealCurriculum().courses.map((course) => [course.id, course])
  );

  for (const row of matchSampleMajors()) {
    const course = courseMap.get(row.match.courseId);

    if (course) {
      assert.equal(
        row.termId.split('-')[1],
        course.recommendedTerm.split('-')[1],
        row.name
      );
    }
  }
});

test('F를 받은 고급C프로그래밍은 재수강 기록만 남는다', () => {
  const rows = matchSampleMajors();
  const { plan } = buildMakerPlan(rows, loadRealCurriculum());

  assert.deepEqual(
    rows
      .filter((row) => row.name === '고급C프로그래밍')
      .map((row) => row.completionStatus),
    ['failed', 'in_progress']
  );
  assert.ok(
    plan.completedCourses.every(
      (course) => course.courseId !== 'adv-c-programming'
    )
  );
  assert.equal(
    plan.inProgressCourses.filter(
      (course) => course.courseId === 'adv-c-programming'
    ).length,
    1
  );
});

test('예시 입력 버튼과 클릭 이벤트가 연결되어 있다', () => {
  const html = readFileSync(
    new URL('../public/klas/index.html', import.meta.url),
    'utf8'
  );

  const script = readFileSync(
    new URL('../public/klas/klas.js', import.meta.url),
    'utf8'
  );

  assert.match(html, /id="sample-button"/);

  assert.match(
    script,
    /sampleButton\.addEventListener\('click', fillSampleInput\)/
  );

  assert.match(
    script,
    /currentTermInput\.value = SAMPLE_CURRENT_TERM/
  );
});
