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

const OTHER_REQUEST_ID =
  '123e4567-e89b-42d3-a456-426614174001';

const START_TIME = 1796000000000;
const EXPIRES_AT = START_TIME + 30000;

function createSnapshot() {
  const plan = createEmptyPlan(
    curriculum.curriculumId
  );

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

// 여러 탭의 채널 통신을 재현합니다.
function createEnvironment() {
  const channels = [];
  const messages = [];

  const clock = {
    now: START_TIME,
  };

  class FakeChannel extends EventTarget {
    constructor(name) {
      super();

      this.name = name;
      this.closed = false;

      channels.push(this);
    }

    postMessage(data) {
      if (this.closed) {
        throw new Error('Channel is closed');
      }

      messages.push({
        name: this.name,
        data: structuredClone(data),
      });

      for (const peer of channels) {
        if (
          peer === this ||
          peer.closed ||
          peer.name !== this.name
        ) {
          continue;
        }

        queueMicrotask(() => {
          if (!peer.closed) {
            peer.dispatchEvent(
              new MessageEvent('message', {
                origin: ORIGIN,
                data: structuredClone(data),
              })
            );
          }
        });
      }
    }

    close() {
      this.closed = true;
    }
  }

  function createBrowser() {
    const listeners = new Map();
    const timers = new Map();

    let nextTimerId = 0;

    return {
      location: { origin: ORIGIN },

      Date: {
        now: () => clock.now,
      },

      crypto: {
        randomUUID: () => REQUEST_ID,
      },

      BroadcastChannel: FakeChannel,

      opener: null,

      openedUrl: null,
      openedTarget: null,
      openedFeatures: null,

      open(url, target, features) {
        this.openedUrl = url;
        this.openedTarget = target;
        this.openedFeatures = features;

        // noopener의 정상 반환값을 재현합니다.
        return null;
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

      setTimeout(handler, delay = 0) {
        const id = ++nextTimerId;

        timers.set(id, {
          handler,
          dueAt: clock.now + delay,
        });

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

      advanceTo(time) {
        clock.now = Math.max(clock.now, time);

        for (const [id, timer] of [...timers.entries()]) {
          if (timer.dueAt <= clock.now && timers.has(id)) {
            timers.delete(id);
            timer.handler();
          }
        }
      },

      expire() {
        this.advanceTo(EXPIRES_AT);
      },

      timerCount() {
        return timers.size;
      },

      listenerCount(type) {
        return listeners.get(type)?.size ?? 0;
      },
    };
  }

  return {
    channels,
    messages,
    clock,
    createBrowser,
  };
}

function assertCleanup(browser) {
  assert.equal(browser.timerCount(), 0);
  assert.equal(
    browser.listenerCount('pagehide'),
    0
  );
}

function emitMessage(
  channel,
  type,
  snapshot,
  {
    origin = ORIGIN,
    requestId = REQUEST_ID,
    expiresAt = EXPIRES_AT,
  } = {}
) {
  channel.dispatchEvent(
    new MessageEvent('message', {
      origin,
      data: createRoadmapMessage(
        type,
        requestId,
        expiresAt,
        snapshot
      ),
    })
  );
}

test('부모 창 연결 없이 개인 로드맵 전체 전달을 수행한다', async () => {
  const env = createEnvironment();

  const maker = env.createBrowser();
  const roadmap = env.createBrowser();

  const sending = openPersonalRoadmap(
    maker,
    createSnapshot()
  );

  const url = new URL(maker.openedUrl);

  const params = new URLSearchParams(
    url.hash.slice(1)
  );

  assert.equal(url.pathname, '/roadmap/');
  assert.equal(maker.openedTarget, '_blank');
  assert.equal(
    maker.openedFeatures,
    'noopener,noreferrer'
  );

  assert.equal(
    params.get('personal'),
    REQUEST_ID
  );

  assert.equal(
    Number(params.get('expires')),
    EXPIRES_AT
  );

  const receiving = receivePersonalRoadmap(
    roadmap,
    REQUEST_ID,
    curriculum,
    EXPIRES_AT
  );

  const [, result] = await Promise.all([
    sending,
    receiving,
  ]);

  assert.deepEqual(
    env.messages.map((item) => item.data.type),
    [
      ROADMAP_MESSAGE.READY,
      ROADMAP_MESSAGE.SNAPSHOT,
      ROADMAP_MESSAGE.ACK,
    ]
  );

  assert.equal(result.admissionYear, 2023);
  assert.equal(result.curriculumId, 'ce-2023');

  assert.deepEqual(
    result.courseStates.get('digital-logic-1'),
    {
      status: 'completed',
      termId: '2026-1',
    }
  );

  assert.equal(result.counts.completed, 1);
  assert.equal(roadmap.opener, null);

  assert.ok(
    env.channels.every((channel) => channel.closed)
  );

  assertCleanup(maker);
  assertCleanup(roadmap);
});

test('준비 완료 메시지 이후 스냅샷을 한 번만 전달한다', async () => {
  const env = createEnvironment();
  const maker = env.createBrowser();

  const pending = openPersonalRoadmap(
    maker,
    createSnapshot()
  );

  const channel = env.channels[0];

  emitMessage(channel, ROADMAP_MESSAGE.ACK);

  assert.equal(env.messages.length, 0);

  emitMessage(channel, ROADMAP_MESSAGE.READY);
  emitMessage(channel, ROADMAP_MESSAGE.READY);

  assert.equal(env.messages.length, 1);

  assert.equal(
    env.messages[0].data.type,
    ROADMAP_MESSAGE.SNAPSHOT
  );

  emitMessage(channel, ROADMAP_MESSAGE.ACK);

  await pending;

  assert.equal(channel.closed, true);
  assertCleanup(maker);
});

test('다른 요청의 채널은 서로 분리된다', async () => {
  const env = createEnvironment();

  const maker = env.createBrowser();
  const roadmap = env.createBrowser();

  const sending = openPersonalRoadmap(
    maker,
    createSnapshot()
  );

  const receiving = receivePersonalRoadmap(
    roadmap,
    OTHER_REQUEST_ID,
    curriculum,
    EXPIRES_AT
  );

  assert.notEqual(
    env.channels[0].name,
    env.channels[1].name
  );

  await Promise.resolve();

  assert.deepEqual(
    env.messages.map((item) => item.data.type),
    [ROADMAP_MESSAGE.READY]
  );

  const rejected = Promise.all([
    assert.rejects(sending, /연결 시간이 초과/),
    assert.rejects(receiving, /만료/),
  ]);

  maker.expire();
  roadmap.expire();

  await rejected;

  assertCleanup(maker);
  assertCleanup(roadmap);
});

test('다른 출처와 다른 요청의 메시지는 무시한다', async () => {
  const env = createEnvironment();
  const maker = env.createBrowser();

  const pending = openPersonalRoadmap(
    maker,
    createSnapshot()
  );

  const channel = env.channels[0];

  emitMessage(
    channel,
    ROADMAP_MESSAGE.READY,
    undefined,
    { origin: 'https://other.example' }
  );

  emitMessage(
    channel,
    ROADMAP_MESSAGE.READY,
    undefined,
    { requestId: OTHER_REQUEST_ID }
  );

  emitMessage(
    channel,
    ROADMAP_MESSAGE.READY,
    undefined,
    { expiresAt: EXPIRES_AT + 1000 }
  );

  assert.equal(env.messages.length, 0);

  emitMessage(channel, ROADMAP_MESSAGE.READY);
  emitMessage(channel, ROADMAP_MESSAGE.ACK);

  await pending;
  assertCleanup(maker);
});

test('새 탭의 응답이 없으면 시간 초과로 처리한다', async () => {
  const env = createEnvironment();
  const maker = env.createBrowser();

  const pending = openPersonalRoadmap(
    maker,
    createSnapshot()
  );

  const rejected = assert.rejects(
    pending,
    /연결 시간이 초과/
  );

  maker.expire();

  await rejected;

  assert.equal(env.channels[0].closed, true);
  assertCleanup(maker);
});

test('스냅샷 전달 후 ACK가 없으면 전달 미확인으로 안내한다', async () => {
  const env = createEnvironment();
  const maker = env.createBrowser();

  const pending = openPersonalRoadmap(
    maker,
    createSnapshot()
  );

  emitMessage(
    env.channels[0],
    ROADMAP_MESSAGE.READY
  );

  const rejected = assert.rejects(
    pending,
    /전달 완료 여부를 확인하지 못했습니다/
  );

  maker.expire();

  await rejected;

  assertCleanup(maker);
});

test('스냅샷의 검증에 실패하면 REJECT 메시지를 전달한다', async () => {
  const env = createEnvironment();

  const maker = env.createBrowser();
  const roadmap = env.createBrowser();

  const snapshot = createSnapshot();
  snapshot.admissionYear = 2024;

  const sending = openPersonalRoadmap(
    maker,
    snapshot
  );

  const receiving = receivePersonalRoadmap(
    roadmap,
    REQUEST_ID,
    curriculum,
    EXPIRES_AT
  );

  await Promise.all([
    assert.rejects(
      sending,
      /데이터를 적용하지 못했습니다/
    ),
    assert.rejects(
      receiving,
      /지원되지 않는 입학년도/
    ),
  ]);

  assert.equal(
    env.messages.at(-1).data.type,
    ROADMAP_MESSAGE.REJECT
  );

  assert.ok(
    env.channels.every((channel) => channel.closed)
  );

  assertCleanup(maker);
  assertCleanup(roadmap);
});

test('만료 시각 이후 로드맵 수신을 시작할 수 없다', async () => {
  const env = createEnvironment();
  const roadmap = env.createBrowser();

  env.clock.now = EXPIRES_AT;

  await assert.rejects(
    receivePersonalRoadmap(
      roadmap,
      REQUEST_ID,
      curriculum,
      EXPIRES_AT
    ),
    /만료/
  );

  assert.equal(env.channels.length, 0);
  assertCleanup(roadmap);
});

test('타이머 실행 전이라도 만료된 스냅샷은 적용하지 않는다', async () => {
  const env = createEnvironment();
  const roadmap = env.createBrowser();

  const pending = receivePersonalRoadmap(
    roadmap,
    REQUEST_ID,
    curriculum,
    EXPIRES_AT
  );

  const rejected = assert.rejects(
    pending,
    /만료/
  );

  // 타이머 콜백을 실행하지 않고 현재 시각만 변경합니다.
  env.clock.now = EXPIRES_AT + 1;

  emitMessage(
    env.channels[0],
    ROADMAP_MESSAGE.SNAPSHOT,
    createSnapshot()
  );

  await rejected;

  assert.deepEqual(
    env.messages.map((item) => item.data.type),
    [ROADMAP_MESSAGE.READY]
  );

  assert.equal(env.channels[0].closed, true);
  assertCleanup(roadmap);
});

test('잘못된 요청 ID와 만료 정보를 거부한다', async () => {
  const env = createEnvironment();
  const roadmap = env.createBrowser();

  await assert.rejects(
    receivePersonalRoadmap(
      roadmap,
      'invalid',
      curriculum,
      EXPIRES_AT
    ),
    /연결 정보/
  );

  for (const expiresAt of [
    null,
    NaN,
    'invalid',
    EXPIRES_AT + 60000,
  ]) {
    await assert.rejects(
      receivePersonalRoadmap(
        roadmap,
        REQUEST_ID,
        curriculum,
        expiresAt
      ),
      /연결 정보/
    );
  }

  assert.equal(env.channels.length, 0);
  assertCleanup(roadmap);
});

test('페이지를 벗어나면 진행 중인 통신을 정리한다', async () => {
  const env = createEnvironment();
  const maker = env.createBrowser();

  const pending = openPersonalRoadmap(
    maker,
    createSnapshot()
  );

  const rejected = assert.rejects(
    pending,
    /연결이 취소되었습니다/
  );

  maker.emit('pagehide', {});

  await rejected;

  assert.equal(env.channels[0].closed, true);
  assertCleanup(maker);
});

test('채널을 지원하지 않는 브라우저에서는 새 탭을 열지 않는다', async () => {
  const env = createEnvironment();
  const maker = env.createBrowser();

  maker.BroadcastChannel = undefined;

  await assert.rejects(
    openPersonalRoadmap(
      maker,
      createSnapshot()
    ),
    /지원하지 않습니다/
  );

  assert.equal(maker.openedUrl, null);
  assertCleanup(maker);
});

test('새 탭 열기에 실패하면 생성한 채널을 정리한다', async () => {
  const env = createEnvironment();
  const maker = env.createBrowser();

  maker.open = () => {
    throw new Error('테스트용 탭 열기 오류');
  };

  await assert.rejects(
    openPersonalRoadmap(
      maker,
      createSnapshot()
    ),
    /탭 열기 오류/
  );

  assert.equal(env.channels[0].closed, true);
  assertCleanup(maker);
});

test('연결을 취소한 뒤 새로운 요청으로 다시 시도할 수 있다', async () => {
  const env = createEnvironment();
  const maker = env.createBrowser();
  const controller = new AbortController();

  const pending = openPersonalRoadmap(
    maker,
    createSnapshot(),
    undefined,
    controller.signal
  );

  const rejected = assert.rejects(
    pending,
    /연결을 취소했습니다/
  );

  controller.abort();

  await rejected;

  assert.equal(env.channels[0].closed, true);
  assertCleanup(maker);

  maker.crypto.randomUUID = () => OTHER_REQUEST_ID;

  const retry = openPersonalRoadmap(
    maker,
    createSnapshot()
  );

  assert.notEqual(
    env.channels[0].name,
    env.channels[1].name
  );

  emitMessage(
    env.channels[1],
    ROADMAP_MESSAGE.READY,
    undefined,
    { requestId: OTHER_REQUEST_ID }
  );

  emitMessage(
    env.channels[1],
    ROADMAP_MESSAGE.ACK,
    undefined,
    { requestId: OTHER_REQUEST_ID }
  );

  await retry;

  assert.equal(env.channels[1].closed, true);
  assertCleanup(maker);
});

test('만료 시각 직전까지 연결을 유지하고 만료 시 종료한다', async () => {
  const env = createEnvironment();
  const maker = env.createBrowser();

  const pending = openPersonalRoadmap(
    maker,
    createSnapshot()
  );

  const rejected = assert.rejects(
    pending,
    /연결 시간이 초과/
  );

  maker.advanceTo(EXPIRES_AT - 1);

  assert.equal(maker.timerCount(), 1);
  assert.equal(env.channels[0].closed, false);

  maker.advanceTo(EXPIRES_AT);

  await rejected;

  assert.equal(env.channels[0].closed, true);
  assertCleanup(maker);
});
