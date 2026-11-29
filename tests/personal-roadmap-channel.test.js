import test from 'node:test';
import assert from 'node:assert/strict';

import {
  openPersonalRoadmap,
  receivePersonalRoadmap,
} from '../public/roadmap/personal-channel.js';

import {
  ROADMAP_MESSAGE,
  createRoadmapMessage,
  createRoadmapSnapshot,
} from '../public/roadmap/personal-transfer.js';

import {
  createEmptyPlan,
} from '../shared/maker/plan.js';

import {
  loadRealCurriculum,
} from './helpers/curriculum.js';

const curriculum = loadRealCurriculum();

const ORIGIN = 'http://localhost:3000';

const REQUEST_ID =
  '123e4567-e89b-42d3-a456-426614174000';

function createSnapshot() {
  const plan = createEmptyPlan(curriculum.curriculumId);

  plan.completedCourses.push({
    courseId: 'digital-logic-1',
    termId: '2026-1',
    earnedCredits: 3,
  });

  return createRoadmapSnapshot({
    plan,
    curriculum,
    admissionYear: 2023,
  });
}

function createEndpoint() {
  const messages = [];

  return {
    messages,

    postMessage(data, origin) {
      messages.push({ data, origin });
    },
  };
}

// 테스트에서 사용하는 가상 브라우저 객체
function createBrowser({
  child = createEndpoint(),
  opener = null,
} = {}) {
  const listeners = new Map();
  const timers = new Map();

  let nextTimerId = 0;

  return {
    location: { origin: ORIGIN },

    crypto: {
      randomUUID: () => REQUEST_ID,
    },

    opener,
    child,
    openedUrl: null,
    openedTarget: null,

    open(url, target) {
      this.openedUrl = url;
      this.openedTarget = target;
      return child;
    },

    addEventListener(type, handler) {
      if (!listeners.has(type)) {
        listeners.set(type, new Set());
      }

      listeners.get(type).add(handler);
    },

    removeEventListener(type, handler) {
      listeners.get(type)?.delete(handler);
    },

    setTimeout(handler) {
      const id = ++nextTimerId;
      timers.set(id, handler);
      return id;
    },

    clearTimeout(id) {
      timers.delete(id);
    },

    emit(type, event) {
      for (const handler of [
        ...(listeners.get(type) ?? []),
      ]) {
        handler(event);
      }
    },

    expire() {
      for (const handler of [...timers.values()]) {
        handler();
      }
    },

    listenerCount(type) {
      return listeners.get(type)?.size ?? 0;
    },

    timerCount() {
      return timers.size;
    },
  };
}

function messageEvent(type, source, snapshot) {
  return {
    origin: ORIGIN,
    source,
    data: createRoadmapMessage(
      type,
      REQUEST_ID,
      snapshot
    ),
  };
}

function assertCleanup(browser) {
  assert.equal(browser.listenerCount('message'), 0);
  assert.equal(browser.listenerCount('pagehide'), 0);
  assert.equal(browser.timerCount(), 0);
}

test('새 탭의 준비 완료 메시지 이후 수강 계획을 한 번만 전달한다', async () => {
  const browser = createBrowser();
  const snapshot = createSnapshot();

  const pending = openPersonalRoadmap(
    browser,
    snapshot
  );

  const url = new URL(browser.openedUrl);

  assert.equal(url.origin, ORIGIN);
  assert.equal(url.pathname, '/roadmap/');
  assert.equal(url.hash, `#personal=${REQUEST_ID}`);
  assert.equal(browser.openedTarget, '_blank');

  assert.equal(browser.child.messages.length, 0);

  // 데이터를 보내기 전에 들어온 ACK는 무시합니다.
  browser.emit('message', messageEvent(
    ROADMAP_MESSAGE.ACK,
    browser.child
  ));

  assert.equal(browser.listenerCount('message'), 1);

  const ready = messageEvent(
    ROADMAP_MESSAGE.READY,
    browser.child
  );

  browser.emit('message', {
    ...ready,
    origin: 'https://other.example',
  });

  assert.equal(browser.child.messages.length, 0);

  browser.emit('message', ready);
  browser.emit('message', ready);

  assert.deepEqual(browser.child.messages, [
    {
      data: createRoadmapMessage(
        ROADMAP_MESSAGE.SNAPSHOT,
        REQUEST_ID,
        snapshot
      ),
      origin: ORIGIN,
    },
  ]);

  browser.emit('message', messageEvent(
    ROADMAP_MESSAGE.ACK,
    browser.child
  ));

  await pending;

  assertCleanup(browser);
});

test('팝업이 차단되면 전달에 실패하고 이벤트를 남기지 않는다', async () => {
  const browser = createBrowser({ child: null });

  await assert.rejects(
    openPersonalRoadmap(browser, createSnapshot()),
    /팝업이 차단되었습니다/
  );

  assertCleanup(browser);
});

test('로드맵 응답이 없으면 시간 초과로 처리한다', async () => {
  const browser = createBrowser();

  const pending = openPersonalRoadmap(
    browser,
    createSnapshot()
  );

  browser.expire();

  await assert.rejects(
    pending,
    /연결 시간이 초과/
  );

  assertCleanup(browser);
});

test('로드맵이 데이터 적용을 거부하면 전달 실패로 처리한다', async () => {
  const browser = createBrowser();

  const pending = openPersonalRoadmap(
    browser,
    createSnapshot()
  );

  browser.emit('message', messageEvent(
    ROADMAP_MESSAGE.READY,
    browser.child
  ));

  browser.emit('message', messageEvent(
    ROADMAP_MESSAGE.REJECT,
    browser.child
  ));

  await assert.rejects(
    pending,
    /데이터를 적용하지 못했습니다/
  );

  assertCleanup(browser);
});

test('개인 로드맵은 검증된 스냅샷을 한 번만 수신한다', async () => {
  const opener = createEndpoint();
  const browser = createBrowser({ opener });

  const pending = receivePersonalRoadmap(
    browser,
    REQUEST_ID,
    curriculum
  );

  assert.deepEqual(opener.messages, [
    {
      data: createRoadmapMessage(
        ROADMAP_MESSAGE.READY,
        REQUEST_ID
      ),
      origin: ORIGIN,
    },
  ]);

  const event = messageEvent(
    ROADMAP_MESSAGE.SNAPSHOT,
    opener,
    createSnapshot()
  );

  // 다른 창에서 들어온 메시지는 무시합니다.
  browser.emit('message', {
    ...event,
    source: createEndpoint(),
  });

  assert.equal(opener.messages.length, 1);

  browser.emit('message', event);
  browser.emit('message', event);

  const result = await pending;

  assert.equal(result.admissionYear, 2023);
  assert.equal(result.counts.completed, 1);

  assert.deepEqual(
    result.courseStates.get('digital-logic-1'),
    {
      status: 'completed',
      termId: '2026-1',
    }
  );

  assert.equal(opener.messages.length, 2);
  assert.equal(
    opener.messages[1].data.type,
    ROADMAP_MESSAGE.ACK
  );

  assert.equal(browser.opener, null);
  assertCleanup(browser);
});

test('잘못된 스냅샷을 수신하면 REJECT 메시지를 전달한다', async () => {
  const opener = createEndpoint();
  const browser = createBrowser({ opener });

  const pending = receivePersonalRoadmap(
    browser,
    REQUEST_ID,
    curriculum
  );

  const snapshot = createSnapshot();
  snapshot.admissionYear = 2024;

  browser.emit('message', messageEvent(
    ROADMAP_MESSAGE.SNAPSHOT,
    opener,
    snapshot
  ));

  await assert.rejects(
    pending,
    /지원되지 않는 입학년도/
  );

  assert.equal(
    opener.messages[1].data.type,
    ROADMAP_MESSAGE.REJECT
  );

  assertCleanup(browser);
});

test('부모 창 또는 요청 ID가 없으면 개인 로드맵 수신을 거부한다', async () => {
  const browser = createBrowser();

  await assert.rejects(
    receivePersonalRoadmap(
      browser,
      REQUEST_ID,
      curriculum
    ),
    /연결 정보를 확인할 수 없습니다/
  );

  const other = createBrowser({
    opener: createEndpoint(),
  });

  await assert.rejects(
    receivePersonalRoadmap(
      other,
      'invalid',
      curriculum
    ),
    /연결 정보를 확인할 수 없습니다/
  );

  assertCleanup(browser);
  assertCleanup(other);
});

test('개인 로드맵 수신 시간이 초과되면 연결을 정리한다', async () => {
  const browser = createBrowser({
    opener: createEndpoint(),
  });

  const pending = receivePersonalRoadmap(
    browser,
    REQUEST_ID,
    curriculum
  );

  browser.expire();

  await assert.rejects(
    pending,
    /수강 계획을 전달받지 못했습니다/
  );

  assertCleanup(browser);
});

test('페이지를 벗어나면 진행 중인 전달을 취소한다', async () => {
  const browser = createBrowser();

  const pending = openPersonalRoadmap(
    browser,
    createSnapshot()
  );

  browser.emit('pagehide', {});

  await assert.rejects(
    pending,
    /전달이 취소되었습니다/
  );

  assertCleanup(browser);
});

test('커리메이커와 개인 로드맵 사이의 전체 메시지 전달 흐름을 검증한다', async () => {
  const child = createEndpoint();
  const opener = createEndpoint();

  const maker = createBrowser({ child });
  const roadmap = createBrowser({ opener });

  const messageTypes = [];

  // 커리메이커에서 로드맵으로 메시지를 전달합니다.
  child.postMessage = (data, origin) => {
    assert.equal(origin, ORIGIN);
    messageTypes.push(data.type);

    queueMicrotask(() => {
      roadmap.emit('message', {
        origin: ORIGIN,
        source: opener,
        data: structuredClone(data),
      });
    });
  };

  // 로드맵에서 커리메이커로 메시지를 전달합니다.
  opener.postMessage = (data, origin) => {
    assert.equal(origin, ORIGIN);
    messageTypes.push(data.type);

    queueMicrotask(() => {
      maker.emit('message', {
        origin: ORIGIN,
        source: child,
        data: structuredClone(data),
      });
    });
  };

  const snapshot = createSnapshot();

  const sending = openPersonalRoadmap(
    maker,
    snapshot
  );

  const receiving = receivePersonalRoadmap(
    roadmap,
    REQUEST_ID,
    curriculum
  );

  const [, personal] = await Promise.all([
    sending,
    receiving,
  ]);

  assert.deepEqual(messageTypes, [
    ROADMAP_MESSAGE.READY,
    ROADMAP_MESSAGE.SNAPSHOT,
    ROADMAP_MESSAGE.ACK,
  ]);

  assert.equal(personal.admissionYear, 2023);
  assert.equal(personal.curriculumId, 'ce-2023');

  assert.deepEqual(
    personal.courseStates.get('digital-logic-1'),
    {
      status: 'completed',
      termId: '2026-1',
    }
  );

  assert.deepEqual(personal.counts, {
    completed: 1,
    in_progress: 0,
    planned: 0,
    unregistered: curriculum.courses.length - 1,
  });

  assert.equal(roadmap.opener, null);

  assertCleanup(maker);
  assertCleanup(roadmap);
});
