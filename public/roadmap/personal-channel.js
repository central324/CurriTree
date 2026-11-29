import {
  ROADMAP_MESSAGE,
  isValidRoadmapRequestId,
  createRoadmapMessage,
  isRoadmapMessage,
  readRoadmapSnapshot,
} from './personal-transfer.js';

const TRANSFER_TIMEOUT = 30000;
const CHANNEL_PREFIX = 'curritree:personal-roadmap:v2:';

function getChannelName(requestId) {
  return `${CHANNEL_PREFIX}${requestId}`;
}

// 송신과 수신에 공통으로 사용하는 일회성 통신 처리
function runChannel(
  browser,
  {
    requestId,
    expiresAt,
    onStart,
    onMessage,
    timeoutError,
    signal,
    abortError,
  }
) {
  return new Promise((resolve, reject) => {
    const origin = browser.location.origin;

    let channel;
    let timer;
    let finished = false;

    function finish(error, result) {
      if (finished) return;
      finished = true;

      signal?.removeEventListener('abort', onAbort);

      if (timer !== undefined) {
        browser.clearTimeout(timer);
      }

      browser.removeEventListener(
        'pagehide',
        onPageHide
      );

      if (channel) {
        channel.removeEventListener(
          'message',
          handleMessage
        );

        channel.close();
      }

      if (error) {
        reject(error);
      } else {
        resolve(result);
      }
    }

    function send(type, snapshot) {
      if (browser.Date.now() >= expiresAt) {
        throw timeoutError();
      }

      channel.postMessage(
        createRoadmapMessage(
          type,
          requestId,
          expiresAt,
          snapshot
        )
      );
    }

    function matches(event, type) {
      return isRoadmapMessage(event, {
        origin,
        requestId,
        expiresAt,
        type,
      });
    }

    function handleMessage(event) {
      if (finished) return;

      // 타이머 실행이 지연되어도 만료된 메시지는 처리하지 않습니다.
      if (browser.Date.now() >= expiresAt) {
        finish(timeoutError());
        return;
      }

      try {
        onMessage(event, {
          send,
          matches,
          finish,
        });
      } catch (error) {
        finish(error);
      }
    }

    function onAbort() {
      finish(abortError());
    }

    function onPageHide() {
      finish(new Error(
        '개인 로드맵 연결이 취소되었습니다.'
      ));
    }

    try {
      if (signal?.aborted) {
        throw abortError();
      }
      if (browser.Date.now() >= expiresAt) {
        throw timeoutError();
      }

      if (
        typeof browser.BroadcastChannel !== 'function'
      ) {
        throw new Error(
          '현재 브라우저는 개인 로드맵 연결을 지원하지 않습니다.'
        );
      }

      channel = new browser.BroadcastChannel(
        getChannelName(requestId)
      );

      channel.addEventListener(
        'message',
        handleMessage
      );

      browser.addEventListener(
        'pagehide',
        onPageHide
      );

      timer = browser.setTimeout(() => {
        finish(timeoutError());
      }, Math.max(
        0,
        expiresAt - browser.Date.now()
      ));

      signal?.addEventListener('abort', onAbort, {
        once: true,
      });

      onStart({ send });
    } catch (error) {
      finish(error);
    }
  });
}

// 커리메이커에서 개인 로드맵 탭을 엽니다.
export async function openPersonalRoadmap(
  browser,
  snapshot,
  timeoutMs = TRANSFER_TIMEOUT,
  signal
) {
  if (
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs <= 0 ||
    timeoutMs > TRANSFER_TIMEOUT
  ) {
    throw new TypeError(
      '로드맵 연결 제한 시간이 올바르지 않습니다.'
    );
  }

  const origin = browser.location.origin;
  const requestId = browser.crypto.randomUUID();
  const expiresAt = browser.Date.now() + timeoutMs;

  const url = new URL('/roadmap/', origin);

  url.hash = new URLSearchParams({
    personal: requestId,
    expires: String(expiresAt),
  }).toString();

  let sent = false;

  return runChannel(browser, {
    requestId,
    expiresAt,
    signal,

    abortError() {
      return new Error(
        sent
          ? '연결 대기를 취소했습니다. 이미 열린 로드맵을 확인해주세요.'
          : '로드맵 연결을 취소했습니다. 다시 시도할 수 있습니다.'
      );
    },

    timeoutError() {
      return new Error(
        sent
          ? '전달 완료 여부를 확인하지 못했습니다. 열린 로드맵을 확인해주세요.'
          : '로드맵 연결 시간이 초과되었습니다. 팝업 허용 여부를 확인하고 다시 시도해주세요.'
      );
    },

    onStart() {
      // noopener 사용 시 정상적으로 열려도 null을 반환할 수 있습니다.
      browser.open(
        url.href,
        '_blank',
        'noopener,noreferrer'
      );
    },

    onMessage(event, { send, matches, finish }) {
      if (
        !sent &&
        matches(event, ROADMAP_MESSAGE.READY)
      ) {
        send(ROADMAP_MESSAGE.SNAPSHOT, snapshot);
        sent = true;
        return;
      }

      if (
        sent &&
        matches(event, ROADMAP_MESSAGE.ACK)
      ) {
        finish();
        return;
      }

      if (
        sent &&
        matches(event, ROADMAP_MESSAGE.REJECT)
      ) {
        finish(new Error(
          '개인 로드맵에서 데이터를 적용하지 못했습니다.'
        ));
      }
    },
  });
}

// 개인 로드맵에서 커리메이커의 스냅샷을 수신합니다.
export async function receivePersonalRoadmap(
  browser,
  requestId,
  curriculum,
  expiresAt
) {
  const now = browser.Date.now();

  if (
    !isValidRoadmapRequestId(requestId) ||
    !Number.isSafeInteger(expiresAt) ||
    expiresAt <= now ||
    expiresAt > now + TRANSFER_TIMEOUT
  ) {
    throw new Error(
      '개인 로드맵 연결 정보가 잘못되었거나 만료되었습니다.'
    );
  }

  return runChannel(browser, {
    requestId,
    expiresAt,

    timeoutError() {
      return new Error(
        '개인 로드맵 연결이 만료되었습니다.'
      );
    },

    onStart({ send }) {
      send(ROADMAP_MESSAGE.READY);
    },

    onMessage(event, { send, matches, finish }) {
      if (
        !matches(
          event,
          ROADMAP_MESSAGE.SNAPSHOT
        )
      ) {
        return;
      }

      try {
        const result = readRoadmapSnapshot(
          event.data.snapshot,
          curriculum
        );

        // 검증이 끝난 시점에도 연결이 유효해야 합니다.
        send(ROADMAP_MESSAGE.ACK);

        finish(null, result);
      } catch (error) {
        try {
          if (browser.Date.now() < expiresAt) {
            send(ROADMAP_MESSAGE.REJECT);
          }
        } catch {
          // 오류 응답을 보내지 못해도 수신을 종료합니다.
        }

        finish(error);
      }
    },
  });
}
