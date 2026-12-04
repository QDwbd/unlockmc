import { DecryptQueue } from '@/utils/utils';

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('DecryptQueue', () => {
  let errorSpy: jest.SpyInstance;
  beforeEach(() => {
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    errorSpy.mockRestore();
  });

  it('runs tasks strictly one at a time, in queue order', async () => {
    const queue = new DecryptQueue();
    const order: string[] = [];
    const d1 = deferred();
    const d2 = deferred();
    const d3 = deferred();

    queue.queue(async () => {
      order.push('start-1');
      await d1.promise;
      order.push('end-1');
    });
    queue.queue(async () => {
      order.push('start-2');
      await d2.promise;
      order.push('end-2');
    });
    queue.queue(async () => {
      order.push('start-3');
      await d3.promise;
      order.push('end-3');
    });

    // 任务 1 已开始，任务 2/3 必须等着，不能同时跑。
    await flush();
    expect(order).toEqual(['start-1']);

    d1.resolve();
    await flush();
    await flush();
    expect(order).toEqual(['start-1', 'end-1', 'start-2']);

    d2.resolve();
    await flush();
    await flush();
    expect(order).toEqual(['start-1', 'end-1', 'start-2', 'end-2', 'start-3']);

    d3.resolve();
    await flush();
    await flush();
    expect(order).toEqual(['start-1', 'end-1', 'start-2', 'end-2', 'start-3', 'end-3']);
  });

  it('runs the second and later tasks after the first one finishes', async () => {
    const queue = new DecryptQueue();
    const ran: number[] = [];
    queue.queue(async () => {
      ran.push(1);
    });
    queue.queue(async () => {
      ran.push(2);
    });
    queue.queue(async () => {
      ran.push(3);
    });
    await flush();
    await flush();
    await flush();
    expect(ran).toEqual([1, 2, 3]);
  });

  it('does not stall the queue when a task rejects', async () => {
    const queue = new DecryptQueue();
    const ran: number[] = [];
    queue.queue(async () => {
      ran.push(1);
      throw new Error('boom');
    });
    queue.queue(async () => {
      ran.push(2);
    });
    queue.queue(async () => {
      ran.push(3);
    });
    await flush();
    await flush();
    await flush();
    await flush();
    expect(ran).toEqual([1, 2, 3]);
    expect(errorSpy).toHaveBeenCalled();
  });

  it('does not stall the queue when a task throws synchronously', async () => {
    const queue = new DecryptQueue();
    const ran: number[] = [];
    queue.queue(() => {
      ran.push(1);
      throw new Error('sync boom');
    });
    queue.queue(async () => {
      ran.push(2);
    });
    await flush();
    await flush();
    expect(ran).toEqual([1, 2]);
  });
});
