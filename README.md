<p align="center"><img src="web/icon.svg" width="88" alt="Fotora"></p>
<h1 align="center">Fotora</h1>
<p align="center"><strong>适用于 Windows 的本地照片与视频管理软件</strong></p>
<p align="center">
  <a href="https://github.com/Yangwij/Fotora-Windows/releases/latest/download/Fotora-Setup-x64.exe">下载安装版</a> ·
  <a href="https://github.com/Yangwij/Fotora-Windows/releases/latest/download/Fotora.Windows-x64.zip">下载便携版</a> ·
  <a href="#从源码构建">从源码构建</a>
</p>

Fotora 将多个本地文件夹中的照片和视频汇集到同一图库，支持时间线浏览、相簿管理和照片编辑。地图视图按拍摄地点展示带有位置信息的照片。图库索引和缩略图保存在本机，无需上传原片。

## 系统要求与安装

Fotora 支持 64 位 Windows 10 和 Windows 11，依赖 Microsoft Edge WebView2 运行时。

- **安装版**　运行 `Fotora-Setup-x64.exe`，按安装向导完成安装。
- **便携版**　完整解压 `Fotora.Windows-x64.zip` 后运行 `Fotora.exe`。程序依赖同目录下的 `assets`、`vendor` 和 `web` 文件夹。

安装版和便携版默认将图库数据和设置保存在 `%LOCALAPPDATA%\Fotora Base`。仅复制便携版程序目录不会迁移图库数据和设置。

## 图库与相簿

图库支持按日期、媒体类型、拍摄设备和文件格式筛选照片与视频。相簿用于分组管理，收藏和星级评分用于标记照片。可预览的 RAW 格式取决于相机型号和解码器。

[![图库中的缩略图、相簿侧栏和浏览工具](docs/images/screenshots/library.webp)](docs/images/screenshots/library.webp)

## 照片墙

照片墙提供错落磁贴、嵌合拼图、纵向画廊和横向胶卷四种布局，支持调整照片的显示范围和播放幻灯片。

[![不同画幅的旅行照片在照片墙中排列](docs/images/screenshots/photo-wall.webp)](docs/images/screenshots/photo-wall.webp)

## 地点足迹

地图根据照片中的 GPS 坐标标注拍摄地点。地球视图展示照片的地理分布，底部胶片栏用于浏览所选区域的照片。在线地图图层需要网络连接。

| 地球视图 | 局部地图与照片胶片栏 |
| --- | --- |
| [![地球视图中的照片标记](docs/images/screenshots/locations-globe.webp)](docs/images/screenshots/locations-globe.webp) | [![倾斜地图与底部胶片栏](docs/images/screenshots/locations-detail.webp)](docs/images/screenshots/locations-detail.webp) |

## 拍摄信息与照片编辑

照片信息卡显示拍摄时间、相机型号、镜头和拍摄地点。Fotora 支持校正拍摄时间和位置，也支持对照片进行裁剪、旋转和几何调整，并将编辑结果导出为副本。

批量重命名会直接修改磁盘上的文件名。

[![照片信息卡与拍摄位置](docs/images/screenshots/photo-info.webp)](docs/images/screenshots/photo-info.webp)

## 外观与语言

界面支持中文和英文，提供原色、暖纸、雾岚和杏陶四种主题。浅色与深色模式可手动切换，也可跟随系统设置。

## 空间照片

空间照片视图用于研究单张照片的三维重建与视差效果。移动鼠标可改变观察视角。常规图库功能无需配置 SHARP。

**模型仅限非商业科学研究和学术开发。** [Apple 模型许可](https://github.com/apple-aiml-research/ml-sharp/blob/main/LICENSE_MODEL)明确排除产品开发、商业利用及在商业产品或服务中的使用。

[夸克网盘下载](https://pan.quark.cn/s/f2a754303c7f) · [GitHub 分卷下载](https://github.com/Yangwij/Fotora-SHARP/releases/latest) · [环境说明与许可](https://github.com/Yangwij/Fotora-SHARP#readme)

空间照片需要兼容的 NVIDIA 显卡及支持 CUDA 的驱动。Fotora 安装版和便携版均不包含 SHARP 运行环境，以下两种下载方式任选其一。

- **夸克网盘**　下载完整压缩包，解压到本地固定位置。解压后的运行环境需保留在该位置。
- **GitHub**　下载全部七个压缩文件，放在同一目录。使用 7-Zip 将五个独立的 `.7z` 文件和模型分卷 `.7z.001` 解压到同一个空目录。`.7z.002` 会自动读取。

### 配置与查看

1. 打开 Fotora 的「设置」，开启「空间照片」。若未自动弹出文件夹选择窗口，点击「SHARP 运行环境」旁的「选择文件夹」。
2. 选择解压后直接包含 `python.exe`、`sharp.pt` 和 `worker.py` 的文件夹。若外层目录中还有一层 `SHARP`，需进入内层目录。等待状态显示「已就绪」。
3. 在图库中打开一张静态照片，按 **V** 键生成空间照片。生成完成后，移动鼠标即可改变观察视角。再次按 **V** 键返回普通照片视图。

## 从源码构建

构建环境为 Windows x64，依赖 Rust 稳定版（MSVC 工具链）、Visual Studio 的“使用 C++ 的桌面开发”工作负载、Windows SDK 和 WebView2 运行时。

以下命令在仓库根目录的 PowerShell 中执行。首次构建时，Cargo 会下载缺少的依赖。

```powershell
.\tools\package.ps1
.\dist\Fotora\Fotora.exe
```

`tools/package.ps1` 编译 Rust 主程序并将运行文件复制到 `dist/Fotora`。如果该目录已存在，脚本会停止打包。重新打包前需将原目录移至其他位置。

制作安装包还需安装 Inno Setup 和简体中文语言文件 `ChineseSimplified.isl`，然后用 Inno Setup 编译 `tools/installer/Fotora.iss`。单独编译和测试的步骤见[开发文档](src-tauri/README.md)。

### 源码目录

| 目录 | 内容 |
| --- | --- |
| `src-tauri/` | Rust、Tauri 窗口、本地服务、SQLite 图库、媒体处理与测试 |
| `web/` | 应用界面、照片墙、地图、编辑器和空间照片查看器 |
| `assets/` | 应用图标 |
| `vendor/` | 随程序分发的媒体工具和运行库 |
| `tools/dng-worker/` | Fotora 的 RAW 转 DNG 辅助程序源码 |
| `tools/installer/` | Windows 安装脚本 |

## 许可说明

Fotora 主程序的源代码已公开，项目未授予开源许可。第三方组件适用各自的许可条款，详见[第三方组件说明](THIRD_PARTY_NOTICES.md)。
