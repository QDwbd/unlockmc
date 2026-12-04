# Unlock Music（音乐解锁）

Unlock Music 的 fork：在浏览器里解锁各音乐平台下载的加密音频文件，还原为可播放的 MP3 / FLAC 等格式。解密全程在本地浏览器中完成，文件不会上传到任何服务器。

> 本仓库是 [Unlock Music](https://github.com/unlock-music/um-web) 上游项目的 fork，由 QDwbd 维护：<https://github.com/QDwbd/unlockmc>

## 支持格式

| 来源 | 加密格式 | 解密后格式 |
| --- | --- | --- |
| 网易云音乐 | `.ncm`、`.uc`（缓存） | MP3 / FLAC |
| QQ 音乐（Android） | `.qmc0`、`.qmc3`、`.qmc2`、`.qmc4`、`.qmc6`、`.qmc8`、`.qmcflac`、`.qmcogg`、`.tkm`、`.bkcmp3`、`.bkcm4a`、`.bkcflac`、`.bkcwav`、`.bkcape`、`.bkcogg`、`.bkcwma`、`.cache`（缓存） | MP3 / Ogg / FLAC / M4a |
| QQ 音乐（iOS） | `.tm0`、`.tm3`、`.tm2`、`.tm6` | MP3 / M4a |
| QQ 音乐（新版 / Mac / 微云） | `.mflac`、`.mflac0`、`.mflach`、`.mgg`、`.mgg1`、`.mgg0`、`.mmp4`、`.mggl`、`666c6163`、`6d7033`、`6f6767`、`6d3461`、`776176` | FLAC / Ogg / MP4 / MP3 / M4a / Wav |
| 酷狗音乐 | `.kgm`、`.kgma`、`.vpr` | MP3 / FLAC |
| 酷我音乐 | `.kwm` | MP3 / FLAC |
| 虾米音乐 | `.xm`，以及 `.wav`、`.mp3`、`.flac`、`.m4a`、`.ogg` | Wav / MP3 / FLAC / M4a / Ogg |
| 咪咕音乐 | `.mg3d` | Wav |
| JOOX | `.ofl_en` | 需在“解密设定”中填入设备 UUID，见 [获取 JOOX 设备 UUID](docs/joox-uuid.md) |
| 喜马拉雅 | `.x2m`、`.x3m` | MP3 |

## 隐私声明

- **解密在本地完成**：音频文件只在你的浏览器内读取和解密，不会上传到服务器。
- **联网补全元信息/封面**：QQ 音乐文件在解密后会尝试联网补全曲目信息与封面，请求发往 `um-api.ixarea.com`（发送歌名、歌手、专辑名或曲目 ID），用于查询元数据与专辑封面；网易云音乐文件会下载内嵌元数据里的专辑封面（网易 CDN）。失败时自动回退到文件本地的元信息。**“解密设定”里有关闭联网补全的开关**，关闭后只用本地元信息，不再发起上述请求（版本检查仍会请求同一域名查询新版本）。
- **版本检查**：启动时可能会向同一域名查询新版本信息。

## 自行构建

环境要求：

- Node.js 20（见 [.nvmrc](.nvmrc)，推荐用 nvm：`nvm use`）
- npm 10

```sh
git clone https://github.com/QDwbd/unlockmc.git
cd unlockmc
npm ci
npm run build
```

- 构建产物在 `dist/` 目录。
- 开发模式：`npm run serve`
- 构建浏览器扩展：构建成功后执行 `npm run make-extension`
- 构建全部变体并打包：`npm run build:all`
- 部署到 GitHub Pages：`npm run deploy`
- 运行测试：`npm test`

也可以用 Docker 构建并运行（多阶段构建，Node 20 构建 + nginx 提供静态文件）：

```sh
docker build -t unlockmc .
docker run --rm -p 8080:80 unlockmc
```

## 许可证

MIT License，见 [LICENSE](LICENSE)。
