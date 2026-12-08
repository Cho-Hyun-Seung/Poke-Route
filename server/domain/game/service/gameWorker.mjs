import { parentPort } from 'node:worker_threads';
import { tsImport } from 'tsx/esm/api';

const { simulate } = await tsImport('./simulate.ts', import.meta.url);
parentPort.on('message', (input) => {
  // 작업별 실패는 부모가 처리하고 워커를 교체한다.
  parentPort.postMessage(simulate(input));
});
