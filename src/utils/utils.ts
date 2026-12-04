import { DecryptResult } from '@/decrypt/entity';
import { FileSystemDirectoryHandle } from '@/shims-fs';

/** 下载文件名：保留原文件名，只换后缀（原 xxx.qmc 解出来就是 xxx.mp3 / xxx.flac）。 */
export function GetDownloadFilename(data: DecryptResult): string {
  const ext = (data.ext || 'mp3').replace(/^\.+/, '');
  const name = data.rawFilename || data.title || 'music';
  return `${name}.${ext}`;
}

export async function DirectlyWriteFile(data: DecryptResult, dir: FileSystemDirectoryHandle) {
  let filename = GetDownloadFilename(data);
  // prevent filename exist
  try {
    await dir.getFileHandle(filename);
    filename = `${new Date().getTime()} - ${filename}`;
  } catch (e) {}
  const file = await dir.getFileHandle(filename, { create: true });
  const w = await file.createWritable();
  await w.write(data.blob);
  await w.close();
}

export function DownloadBlobMusic(data: DecryptResult) {
  const a = document.createElement('a');
  a.href = data.file;
  a.download = GetDownloadFilename(data);
  document.body.append(a);
  a.click();
  a.remove();
}

export function RemoveBlobMusic(data: DecryptResult) {
  URL.revokeObjectURL(data.file);
  if (data.picture?.startsWith('blob:')) {
    URL.revokeObjectURL(data.picture);
  }
}

export class DecryptQueue {
  private readonly pending: (() => Promise<void>)[];
  private running = false;

  constructor() {
    this.pending = [];
  }

  queue(fn: () => Promise<void>) {
    this.pending.push(fn);
    this.consume();
  }

  private consume() {
    // 正在跑任务时直接返回，由任务结束后的 finishTask 接着消费队列；
    // 否则同步连续 queue() 会让多个任务同时跑起来，队列就失去串行意义。
    if (this.running) return;
    const fn = this.pending.shift();
    if (!fn) return;
    this.running = true;
    let task: Promise<void>;
    try {
      task = fn();
    } catch (err: unknown) {
      // 同步抛出的任务也不应卡住队列。
      console.error(err);
      this.finishTask();
      return;
    }
    task.then(
      () => this.finishTask(),
      (err: unknown) => {
        console.error(err);
        this.finishTask();
      },
    );
  }

  private finishTask() {
    this.running = false;
    this.consume();
  }
}
