import { Worker } from 'node:worker_threads';
import { BusinessException } from '../../../common/exception/BusinessException';
import { ErrorCode } from '../../../common/exception/ErrorCode';
import type { SimulationInput, SimulationResult } from './simulate';

interface Lane {
  worker?: Worker;
  pending: number;
  tail: Promise<void>;
}

// 긴 복귀 재생이 인증 및 다른 계정의 HTTP 이벤트 루프를 점유하지 않게 한다.
const lanes: Lane[] = Array.from({ length: 2 }, () => ({ pending: 0, tail: Promise.resolve() }));

function createWorker(lane: Lane) {
  const worker = new Worker(new URL('./gameWorker.mjs', import.meta.url), {
    resourceLimits: { maxOldGenerationSizeMb: 160 },
  });
  const discard = () => {
    if (lane.worker === worker) lane.worker = undefined;
  };
  worker.on('error', discard);
  worker.once('exit', discard);
  return worker;
}

function runInWorker(lane: Lane, input: SimulationInput): Promise<SimulationResult> {
  return new Promise((resolve, reject) => {
    const worker = (lane.worker ??= createWorker(lane));
    worker.ref();
    function cleanup() {
      clearTimeout(timeout);
      worker.off('error', failed);
      worker.off('exit', failed);
      worker.off('message', finished);
      worker.unref();
    }
    function failed() {
      cleanup();
      lane.worker = undefined;
      void worker.terminate();
      reject(new BusinessException(ErrorCode.UNAVAILABLE, { retryAfter: 2 }));
    }
    function finished(result: SimulationResult) {
      cleanup();
      resolve(result);
    }
    const timeout = setTimeout(failed, 25_000);
    worker.once('error', failed);
    worker.once('exit', failed);
    worker.once('message', finished);
    worker.postMessage(input);
  });
}

export function runSimulation(input: SimulationInput): Promise<SimulationResult> {
  const lane = lanes.reduce((a, b) => (a.pending <= b.pending ? a : b));
  if (lane.pending >= 4) throw new BusinessException(ErrorCode.UNAVAILABLE, { retryAfter: 1 });
  lane.pending++;
  const task = lane.tail.then(() => runInWorker(lane, input));
  lane.tail = task
    .then(
      () => {},
      () => {},
    )
    .finally(() => {
      lane.pending--;
    });
  return task;
}
