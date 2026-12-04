<template>
  <el-upload :auto-upload="false" :on-change="addFile" :show-file-list="false" action="" drag multiple>
    <i class="el-icon-upload" />
    <div class="el-upload__text">将文件拖到此处，或 <em>点击选择</em></div>
    <div slot="tip" class="el-upload__tip">
      <div>
        解密在浏览器本地进行；补全封面、歌名等元信息时会联网请求 um-api.ixarea.com（可在“解密设定”中关闭）
        <el-tooltip effect="dark" placement="top-start">
          <div slot="content">算法在源代码中已经提供，解密运算都发生在本地</div>
          <i class="el-icon-info" style="font-size: 12px" />
        </el-tooltip>
      </div>
      <div>单个文件上限 500 MB，超出将拒绝处理</div>
      <div>
        工作模式: {{ parallel ? '多线程 Worker' : '单线程 Queue' }}
        <el-tooltip effect="dark" placement="top-start">
          <div slot="content">
            将此工具部署在HTTPS环境下，可以启用Web Worker特性，<br />
            从而更快的利用并行处理完成解锁
          </div>
          <i class="el-icon-info" style="font-size: 12px" />
        </el-tooltip>
      </div>
    </div>
    <transition name="el-fade-in">
      <el-progress
        v-show="progress_show"
        :format="progress_string"
        :percentage="progress_value"
        :stroke-width="16"
        :text-inside="true"
        style="margin: 16px 6px 0 6px"
      ></el-progress>
    </transition>
  </el-upload>
</template>

<script>
import { spawn, Worker, Pool } from 'threads';
import { Decrypt } from '@/decrypt';
import { DecryptQueue } from '@/utils/utils';
import { storage } from '@/utils/storage';

// 单文件大小上限：超大文件会占满浏览器内存导致页面崩溃，超限直接拒绝并明确提示。
const MAX_FILE_SIZE = 500 * 1024 * 1024;

export default {
  name: 'FileSelector',
  data() {
    return {
      task_all: 0,
      task_finished: 0,
      queue: new DecryptQueue(), // for http or file protocol
      parallel: false,
    };
  },
  computed: {
    progress_value() {
      return this.task_all ? (this.task_finished / this.task_all) * 100 : 0;
    },
    progress_show() {
      return this.task_all !== this.task_finished;
    },
  },
  mounted() {
    if (window.Worker && window.location.protocol !== 'file:' && process.env.NODE_ENV === 'production') {
      console.log('Using Worker Pool');
      this.queue = Pool(() => spawn(new Worker('@/utils/worker.ts')), navigator.hardwareConcurrency || 1);
      this.parallel = true;
    } else {
      console.log('Using Queue in Main Thread');
    }
  },
  methods: {
    progress_string() {
      return `${this.task_finished} / ${this.task_all}`;
    },
    async addFile(file) {
      const size = file.size ?? file.raw?.size;
      if (typeof size === 'number' && size > MAX_FILE_SIZE) {
        this.$emit(
          'error',
          `文件超过 500 MB 上限（当前约 ${(size / 1024 / 1024).toFixed(1)} MB），已拒绝处理`,
          file.name,
        );
        return;
      }
      this.task_all++;
      this.queue.queue(async (dec = Decrypt) => {
        console.log('start handling', file.name);
        try {
          this.$emit('success', await dec(file, await storage.getAll()));
        } catch (e) {
          console.error(e);
          this.$emit('error', e, file.name);
        } finally {
          this.task_finished++;
        }
      });
    },
  },
};
</script>
