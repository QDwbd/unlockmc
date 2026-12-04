<template>
  <div>
    <file-selector @error="showFail" @success="showSuccess" />

    <div id="app-control">
      <el-row class="mb-3">
        <span>歌曲命名格式：</span>
        <el-radio v-for="k in FilenamePolicies" :key="k.key" v-model="filename_policy" :label="k.key">
          {{ k.text }}
        </el-radio>
      </el-row>
      <el-row>
        <edit-dialog
          :show="showEditDialog"
          :picture="editing_data.picture"
          :title="editing_data.title"
          :artist="editing_data.artist"
          :album="editing_data.album"
          :albumartist="editing_data.albumartist"
          :genre="editing_data.genre"
          @cancel="showEditDialog = false"
          @ok="handleEdit"
        ></edit-dialog>
        <config-dialog :show="showConfigDialog" @done="handleConfigDone"></config-dialog>
        <el-tooltip class="item" effect="dark" placement="top">
          <div slot="content">
            <span> 部分解密方案需要设定解密参数。 </span>
          </div>
          <el-button icon="el-icon-s-tools" plain @click="showConfigDialog = true">解密设定</el-button>
        </el-tooltip>
        <el-button icon="el-icon-download" plain @click="handleDownloadAll">下载全部</el-button>
        <el-button icon="el-icon-delete" plain type="danger" @click="handleDeleteAll">清除全部</el-button>
        <p class="privacy-tip">
          解密在本地进行；补全封面、歌名等元信息时会联网请求 um-api.ixarea.com，可在“解密设定”中关闭联网补全。
        </p>

        <el-tooltip class="item" effect="dark" placement="top-start">
          <div slot="content">
            <span v-if="instant_save">工作模式: {{ dir ? '写入本地文件系统' : '调用浏览器下载' }}</span>
            <span v-else>
              当您使用此工具进行大量文件解锁的时候，建议开启此选项。<br />
              开启后，解锁结果将不会存留于浏览器中，防止内存不足。
            </span>
          </div>
          <el-checkbox v-model="instant_save" type="success" border class="ml-2">立即保存</el-checkbox>
        </el-tooltip>
      </el-row>
    </div>

    <audio :autoplay="playing_auto" :src="playing_url" controls />

    <PreviewTable
      class="table-content"
      :policy="filename_policy"
      :table-data="tableData"
      @download="saveFile"
      @edit="editFile"
      @play="changePlaying"
    />
  </div>
</template>

<script>
import FileSelector from '@/component/FileSelector';
import PreviewTable from '@/component/PreviewTable';
import ConfigDialog from '@/component/ConfigDialog';
import EditDialog from '@/component/EditDialog';

import { DownloadBlobMusic, FilenamePolicy, FilenamePolicies, RemoveBlobMusic, DirectlyWriteFile } from '@/utils/utils';
import { GetImageFromURL, RewriteMetaToMp3, RewriteMetaToFlac, AudioMimeType, split_regex } from '@/decrypt/utils';
import { parseBlob as metaParseBlob } from 'music-metadata-browser';
import { storage } from '@/utils/storage';

export default {
  name: 'Home',
  components: {
    FileSelector,
    PreviewTable,
    ConfigDialog,
    EditDialog,
  },
  data() {
    return {
      showConfigDialog: false,
      showEditDialog: false,
      editing_data: { picture: '', title: '', artist: '', album: '', albumartist: '', genre: '' },
      tableData: [],
      playing_url: '',
      playing_auto: false,
      filename_policy: FilenamePolicy.ArtistAndTitle,
      instant_save: false,
      onlineMetaEnabled: true,
      FilenamePolicies,
      dir: null,
    };
  },
  created() {
    this.refreshOnlineMetaEnabled();
  },
  watch: {
    instant_save(val) {
      if (val) this.showDirectlySave();
    },
  },
  methods: {
    async refreshOnlineMetaEnabled() {
      this.onlineMetaEnabled = await storage.loadOnlineMetaEnabled();
    },
    handleConfigDone() {
      this.showConfigDialog = false;
      this.refreshOnlineMetaEnabled();
    },
    // 上报统计：_paq 由部署环境注入，本仓库内无定义，不存在时不报错；
    // 仅在生产环境且用户未关闭联网补全时上报。
    trackEvent(category, action, name) {
      if (process.env.NODE_ENV !== 'production') return;
      if (!this.onlineMetaEnabled) return;
      if (typeof window === 'undefined' || !window._paq || typeof window._paq.push !== 'function') return;
      window._paq.push(['trackEvent', category, action, name]);
    },
    async showSuccess(data) {
      if (this.instant_save) {
        await this.saveFile(data);
        RemoveBlobMusic(data);
      } else {
        this.tableData.push(data);
        this.$notify.success({
          title: '解锁成功',
          message: '成功解锁 ' + data.title,
          duration: 3000,
        });
      }
      this.trackEvent('Unlock', data.rawExt + ',' + data.mime, JSON.stringify([data.title, data.artist, data.album]));
    },
    showFail(errInfo, filename) {
      console.error(errInfo, filename);
      // 纯文本通知：错误信息与文件名均不拼进 HTML，避免文件名/报错内容注入。
      // 跨 worker 序列化后 DecryptError 的自定义 toString 可能丢失，取 message 才能
      // 保证显示的是用户文案而不是 "Error: …"。
      const errMsg = errInfo instanceof Error ? errInfo.message : String(errInfo);
      const detail = [errMsg, filename ? String(filename) : ''].filter(Boolean).join('，');
      this.$notify.error({
        title: '出现问题',
        message: detail + '，参考使用提示：https://github.com/QDwbd/unlockmc/wiki/使用提示',
        duration: 6000,
      });
      this.trackEvent('Error', errMsg, filename);
    },
    changePlaying(url) {
      this.playing_url = url;
      this.playing_auto = true;
    },
    handleDeleteAll() {
      this.tableData.forEach((value) => {
        RemoveBlobMusic(value);
      });
      this.tableData = [];
    },
    handleDecryptionConfig() {
      this.showConfigDialog = true;
    },
    // 在同一次点击手势内顺序触发全部下载：旧的 setInterval(…, 300) 会脱离用户手势，
    // 多个下载易被浏览器拦截；顺序同步触发仍可能被拦截，事后以通知提醒用户放行。
    async handleDownloadAll() {
      if (!this.tableData.length) {
        this.$notify.info({
          title: '没有可下载的文件',
          message: '请先解锁歌曲，再使用下载全部。',
          duration: 3000,
        });
        return;
      }
      const total = this.tableData.length;
      let failed = 0;
      for (const item of this.tableData.slice()) {
        try {
          await this.saveFile(item);
        } catch (e) {
          failed++;
          console.warn('下载全部时触发失败', e);
        }
      }
      if (failed > 0) {
        this.$notify.warning({
          title: '部分下载未触发',
          message: `共 ${total} 个，${failed} 个触发失败；若浏览器拦截了多个文件下载，请允许本站的多个文件自动下载后重试。`,
          duration: 6000,
        });
      } else {
        this.$notify.info({
          title: '已触发全部下载',
          message: `共触发 ${total} 个下载；若个别文件没有出现，请检查浏览器是否拦截了多个文件自动下载。`,
          duration: 6000,
        });
      }
    },
    async handleEdit(data) {
      this.showEditDialog = false;
      URL.revokeObjectURL(this.editing_data.file);
      if (data.picture) {
        URL.revokeObjectURL(this.editing_data.picture);
        this.editing_data.picture = URL.createObjectURL(data.picture);
      }
      this.editing_data.title = data.title;
      this.editing_data.artist = data.artist;
      this.editing_data.album = data.album;
      let writeSuccess = true;
      let notifyMsg = '成功修改 ' + this.editing_data.title;
      try {
        // mime 必须在 metaParseBlob 之前声明：旧代码在 try 末尾才 const mime，
        // 此处先用会触发 TDZ ReferenceError，导致编辑永远失败。
        const mime = AudioMimeType[this.editing_data.ext] || AudioMimeType.mp3;
        const musicMeta = await metaParseBlob(new Blob([this.editing_data.blob], { type: mime }));
        let imageInfo = undefined;
        if (this.editing_data.picture !== '') {
          imageInfo = await GetImageFromURL(this.editing_data.picture);
          if (!imageInfo) {
            console.warn('获取图像失败', this.editing_data.picture);
          }
        }
        const newMeta = {
          picture: imageInfo?.buffer,
          title: data.title,
          artists: data.artist.split(split_regex),
          album: data.album,
          albumartist: data.albumartist,
          genre: data.genre.split(split_regex),
        };
        const buffer = Buffer.from(await this.editing_data.blob.arrayBuffer());
        if (this.editing_data.ext === 'mp3') {
          this.editing_data.blob = new Blob([RewriteMetaToMp3(buffer, newMeta, musicMeta)], { type: mime });
        } else if (this.editing_data.ext === 'flac') {
          this.editing_data.blob = new Blob([RewriteMetaToFlac(buffer, newMeta, musicMeta)], { type: mime });
        } else {
          writeSuccess = undefined;
          notifyMsg = this.editing_data.ext + '类型文件暂时不支持修改音乐标签';
        }
      } catch (e) {
        writeSuccess = false;
        notifyMsg = '修改' + this.editing_data.title + '未能完成。在写入新的元数据时发生错误：' + e;
      }
      this.editing_data.file = URL.createObjectURL(this.editing_data.blob);
      if (writeSuccess === true) {
        this.$notify.success({
          title: '修改成功',
          message: notifyMsg,
          duration: 3000,
        });
      } else if (writeSuccess === false) {
        this.$notify.error({
          title: '修改失败',
          message: notifyMsg,
          duration: 3000,
        });
      } else {
        this.$notify.warning({
          title: '修改取消',
          message: notifyMsg,
          duration: 3000,
        });
      }
    },

    async editFile(data) {
      this.editing_data = data;
      const musicMeta = await metaParseBlob(this.editing_data.blob);
      this.editing_data.albumartist = musicMeta.common.albumartist || '';
      this.editing_data.genre = musicMeta.common.genre?.toString() || '';
      this.showEditDialog = true;
    },
    async saveFile(data) {
      if (this.dir) {
        await DirectlyWriteFile(data, this.filename_policy, this.dir);
        this.$notify({
          title: '保存成功',
          message: data.title,
          position: 'top-left',
          type: 'success',
          duration: 3000,
        });
      } else {
        DownloadBlobMusic(data, this.filename_policy);
      }
    },
    async showDirectlySave() {
      if (!window.showDirectoryPicker) return;
      try {
        await this.$confirm('您的浏览器支持文件直接保存到磁盘，是否使用？', '新特性提示', {
          confirmButtonText: '使用',
          cancelButtonText: '不使用',
          type: 'warning',
          center: true,
        });
      } catch (e) {
        console.log(e);
        return;
      }
      try {
        this.dir = await window.showDirectoryPicker();
        const test_filename = '__unlock_music_write_test.txt';
        await this.dir.getFileHandle(test_filename, { create: true });
        await this.dir.removeEntry(test_filename);
      } catch (e) {
        console.error(e);
      }
    },
  },
};
</script>

<style scoped>
.privacy-tip {
  font-size: 12px;
  color: #909399;
  margin: 8px 0 0;
}
</style>
