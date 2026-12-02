// 없는 주소로 들어왔을 때의 응답
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createApp } from '../server/app.js';

let server;
let baseUrl;

before(async () => {
  server = createApp().listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(() => new Promise((resolve) => server.close(resolve)));

test('없는 페이지는 한국어 안내 화면과 상태 코드 404를 돌려준다', async () => {
  for (const path of ['/no-such', '/roadmap/no/such']) {
    const response = await fetch(baseUrl + path, { headers: { Accept: 'text/html' } });
    assert.equal(response.status, 404);
    assert.match(response.headers.get('content-type'), /text\/html/);
    const html = await response.text();
    assert.match(html, /페이지를 찾을 수 없습니다/);
    assert.match(html, /href="\/"/);
  }
});

test('없는 API 주소와 POST 요청은 안내 화면을 쓰지 않고 404만 유지한다', async () => {
  for (const [path, method] of [['/api/no-such', 'GET'], ['/api', 'GET'], ['/no-such', 'POST']]) {
    const response = await fetch(baseUrl + path, { method });
    assert.equal(response.status, 404);
    assert.doesNotMatch(await response.text(), /페이지를 찾을 수 없습니다/);
  }
});

test('favicon.ico 요청은 favicon.svg로 보낸다', async () => {
  const response = await fetch(`${baseUrl}/favicon.ico`, { redirect: 'manual' });
  assert.equal(response.status, 301);
  assert.equal(response.headers.get('location'), '/favicon.svg');
});
