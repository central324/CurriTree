import {
  ROADMAP_MESSAGE,
  isValidRoadmapRequestId,
  createRoadmapMessage,
  isRoadmapMessage,
  readRoadmapSnapshot,
} from './personal-transfer.js';

const TRANSFER_TIMEOUT = 30000;

// 커리메이커에서 새 로드맵 탭을 열고 수강 계획을 전달합니다.
export function openPersonalRoadmap(
  browser,
  snapshot,
  timeoutMs = TRANSFER_TIMEOUT
) {
  return new Promise((resolve, reject) => {
    const origin = browser.location.origin;
    const requestId = browser.crypto.randomUUID();

    const url = new URL('/roadmap/', origin);
    url.hash = `personal=${requestId}`;

    const child = browser.open(url.href, '_blank');

    if (!child) {
      reject(new Error(
        '팝업이 차단되었습니다. 팝업 허용 후 다시 시도해주세요.'
      ));
      return;
    }

    let sent = false;
    let finished = false;
    let timer;

    function finish(error) {
      if (finished) return;
      finished = true;

      browser.clearTimeout(timer);
      browser.removeEventListener('message', onMessage);
      browser.removeEventListener('pagehide', onPageHide);

      if (error) {
        reject(error);
      } else {
        resolve();
      }
    }

    function matches(event, type) {
      return isRoadmapMessage(event, {
        origin,
        source: child,
        requestId,
        type,
      });
    }

    function onMessage(event) {
      if (finished) return;

      // 수신 준비가 완료된 뒤 한 번만 데이터를 전달합니다.
      if (!sent && matches(event, ROADMAP_MESSAGE.READY)) {
        sent = true;

        try {
          child.postMessage(
            createRoadmapMessage(
              ROADMAP_MESSAGE.SNAPSHOT,
              requestId,
              snapshot
            ),
            origin
          );
        } catch {
          finish(new Error(
            '개인 로드맵 데이터를 전달하지 못했습니다.'
          ));
        }

        return;
      }

      if (sent && matches(event, ROADMAP_MESSAGE.ACK)) {
        finish();
        return;
      }

      if (matches(event, ROADMAP_MESSAGE.REJECT)) {
        finish(new Error(
          '개인 로드맵에서 데이터를 적용하지 못했습니다.'
        ));
      }
    }

    function onPageHide() {
      finish(new Error('개인 로드맵 전달이 취소되었습니다.'));
    }

    browser.addEventListener('message', onMessage);
    browser.addEventListener('pagehide', onPageHide);

    timer = browser.setTimeout(() => {
      finish(new Error(
        '로드맵 연결 시간이 초과되었습니다. 다시 시도해주세요.'
      ));
    }, timeoutMs);
  });
}

// 개인 로드맵에서 커리메이커의 수강 계획을 수신합니다.
export function receivePersonalRoadmap(
  browser,
  requestId,
  curriculum,
  timeoutMs = TRANSFER_TIMEOUT
) {
  return new Promise((resolve, reject) => {
    const origin = browser.location.origin;
    const opener = browser.opener;

    if (!opener || !isValidRoadmapRequestId(requestId)) {
      reject(new Error(
        '개인 로드맵 연결 정보를 확인할 수 없습니다.'
      ));
      return;
    }

    let finished = false;
    let timer;

    function finish(error, result) {
      if (finished) return;
      finished = true;

      browser.clearTimeout(timer);
      browser.removeEventListener('message', onMessage);
      browser.removeEventListener('pagehide', onPageHide);

      // 일회성 전달이 끝나면 부모 창과의 연결을 해제합니다.
      try {
        browser.opener = null;
      } catch {
        // 연결 해제에 실패해도 전달 결과는 유지합니다.
      }

      if (error) {
        reject(error);
      } else {
        resolve(result);
      }
    }

    function send(type) {
      opener.postMessage(
        createRoadmapMessage(type, requestId),
        origin
      );
    }

    function onMessage(event) {
      if (finished) return;

      if (!isRoadmapMessage(event, {
        origin,
        source: opener,
        requestId,
        type: ROADMAP_MESSAGE.SNAPSHOT,
      })) {
        return;
      }

      try {
        const result = readRoadmapSnapshot(
          event.data.snapshot,
          curriculum
        );

        send(ROADMAP_MESSAGE.ACK);
        finish(null, result);
      } catch (error) {
        try {
          send(ROADMAP_MESSAGE.REJECT);
        } catch {
          // 부모 창이 닫혔더라도 일반 로드맵으로 전환합니다.
        }

        finish(error);
      }
    }

    function onPageHide() {
      finish(new Error('개인 로드맵 수신이 취소되었습니다.'));
    }

    // 준비 완료 메시지를 보내기 전에 수신 이벤트를 등록합니다.
    browser.addEventListener('message', onMessage);
    browser.addEventListener('pagehide', onPageHide);

    timer = browser.setTimeout(() => {
      finish(new Error(
        '수강 계획을 전달받지 못했습니다.'
      ));
    }, timeoutMs);

    try {
      send(ROADMAP_MESSAGE.READY);
    } catch (error) {
      finish(error);
    }
  });
}
