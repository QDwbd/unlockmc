<style scoped>
label {
  cursor: pointer;
  line-height: 1.2;
  display: block;
}

form >>> input {
  font-family: 'Courier New', Courier, monospace;
}

* >>> .um-config-dialog {
  max-width: 90%;
  width: 40em;
}
</style>

<template>
  <el-dialog @close="cancel()" title="解密设定" :visible="show" custom-class="um-config-dialog" center>
    <el-form ref="form" :rules="rules" status-icon :model="form" label-width="0">
      <section>
        <label>
          <span>
            JOOX Music ·
            <Ruby caption="Unique Device Identifier">设备唯一识别码</Ruby>
          </span>
          <el-form-item prop="jooxUUID">
            <el-input type="text" v-model="form.jooxUUID" clearable maxlength="32" show-word-limit> </el-input>
          </el-form-item>
        </label>

        <p class="tip">
          下载该加密文件的 JOOX 应用所记录的设备唯一识别码。
          <br />
          参见：
          <a href="https://github.com/QDwbd/unlockmc/wiki"> 获取设备 UUID · 帮助 Wiki</a>。
        </p>
        <p class="tip">UUID 以明文保存在本机浏览器的本地存储中，换设备需重填，请勿公开或分享给他人。</p>
      </section>
      <section>
        <label>
          <span>联网补全元信息</span>
          <el-form-item prop="onlineMetaEnabled">
            <el-switch v-model="form.onlineMetaEnabled"></el-switch>
          </el-form-item>
        </label>
        <p class="tip">
          开启时，补全封面、歌名等元信息会联网请求 um-api.ixarea.com；关闭后只用文件本地的元信息，
          不再联网查询封面与曲目信息。解密本身始终在本地进行。
        </p>
      </section>
    </el-form>
    <span slot="footer" class="dialog-footer">
      <el-button type="primary" :loading="saving" @click="emitConfirm()">确 定</el-button>
    </span>
  </el-dialog>
</template>

<script>
import { storage } from '@/utils/storage';
import Ruby from './Ruby';

// 为空表示未配置 JOOX（不使用 JOOX 解密时可留空）；非空时必须是 32 位十六进制。
function validateJooxUUID(rule, value, callback) {
  if (!value) {
    callback();
  } else if (!/^[\da-fA-F]{32}$/.test(value)) {
    callback(new Error('无效的 Joox UUID，请参考 Wiki 获取。'));
  } else {
    callback();
  }
}

const rules = {
  jooxUUID: { validator: validateJooxUUID, trigger: 'change' },
};

export default {
  components: {
    Ruby,
  },
  props: {
    show: { type: Boolean, required: true },
  },
  data() {
    return {
      rules,
      saving: false,
      form: {
        jooxUUID: '',
        onlineMetaEnabled: true,
      },
      centerDialogVisible: false,
    };
  },
  async mounted() {
    await this.resetForm();
  },
  methods: {
    async resetForm() {
      this.form.jooxUUID = await storage.loadJooxUUID();
      this.form.onlineMetaEnabled = await storage.loadOnlineMetaEnabled();
    },

    async cancel() {
      await this.resetForm();
      this.$emit('done');
    },

    async emitConfirm() {
      // 保存前执行表单校验；不通过不保存、不关闭对话框。
      const valid = await new Promise((resolve) => {
        this.$refs.form.validate((ok) => resolve(ok));
      });
      if (!valid) return;
      this.saving = true;
      try {
        await storage.saveJooxUUID(this.form.jooxUUID);
        await storage.saveOnlineMetaEnabled(this.form.onlineMetaEnabled);
      } finally {
        this.saving = false;
      }
      this.$emit('done');
    },
  },
};
</script>
