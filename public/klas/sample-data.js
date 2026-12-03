export const SAMPLE_CURRENT_TERM = '2026-2';

const tableHeader = [
  '학정번호',
  '과목명',
  '개설학과',
  '이수구분',
  '학점',
  '성적',
  '인증구분',
  '재수강여부',
  '재수강이후',
].join('\t');

function createSampleRow(
  code,
  name,
  category,
  credits,
  grade,
  department = '컴퓨터정보공학부'
) {
  return [
    code,
    name,
    department,
    category,
    String(credits),
    grade,
    '',
    '',
    '',
  ].join('\t');
}

// 실제 학생 기록이 아닌 체험용 가상 이수내역입니다.
// 2023학번이 휴학 후 2학년 2학기를 다니는 상황을 가정했습니다.
// - 고급C프로그래밍: F 이후 현재 학기에 재수강
// - 기계학습개론: 교육과정에 없는 가상 과목명·학정번호 (AI 추천 체험용)
// - 공학설계입문: 미이수 (객체지향프로그래밍설계의 선수과목 안내 체험용)
export const SAMPLE_KLAS_TEXT = [
  '2023학년도 1학기',
  tableHeader,
  '삭제여부',
  createSampleRow(
    'I020-1-8101-01',
    '컴퓨터공학입문세미나',
    '전선',
    2,
    'A+'
  ),
  createSampleRow(
    '0000-1-9001-01',
    '가상교양과목1',
    '교필',
    3,
    'A0',
    '전체공통'
  ),

  '2023학년도 2학기',
  tableHeader,
  '삭제여부',
  createSampleRow(
    'I020-1-2339-01',
    '고급C프로그래밍',
    '전선',
    3,
    'F'
  ),
  createSampleRow(
    '0000-1-9002-01',
    '가상교양과목2',
    '교선',
    3,
    'B+',
    '전체공통'
  ),

  '2026학년도 1학기',
  tableHeader,
  '삭제여부',
  createSampleRow(
    'I020-2-0453-01',
    '디지털논리회로1',
    '전필',
    3,
    'A0'
  ),
  createSampleRow(
    'I020-2-1994-01',
    '회로이론',
    '전선',
    3,
    'B+'
  ),
  createSampleRow(
    'I020-2-8086-01',
    '컴퓨터공학기초실험1',
    '전선',
    2,
    'A0'
  ),
  createSampleRow(
    'I020-4-9999-01',
    '기계학습개론',
    '전선',
    3,
    'A0'
  ),
  createSampleRow(
    '0000-1-9003-01',
    '가상교양과목3',
    '교선',
    3,
    'B0',
    '전체공통'
  ),

  '2026학년도 2학기',
  tableHeader,
  '삭제여부',
  createSampleRow(
    'I020-2-0454-01',
    '디지털논리회로2',
    '전필',
    3,
    ''
  ),
  createSampleRow(
    'I020-2-3712-01',
    '데이터구조실습',
    '전선',
    1,
    ''
  ),
  createSampleRow(
    'I020-1-2339-01',
    '고급C프로그래밍',
    '전선',
    3,
    ''
  ),
  createSampleRow(
    'I020-2-3703-01',
    '데이터구조설계',
    '전필',
    3,
    ''
  ),
].join('\n');
