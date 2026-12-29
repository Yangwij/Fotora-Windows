<p align="center"><img src="web/icon.svg" width="88" alt="Fotora"></p>
<h1 align="center">Fotora</h1>
<p align="center"><strong>在 Windows 上整理、浏览和编辑本地照片与视频</strong></p>
<p align="center">
  <a href="https://github.com/Yangwij/Fotora-Windows/releases/latest/download/Fotora-Setup-x64.exe">下载安装版</a> ·
  <a href="https://github.com/Yangwij/Fotora-Windows/releases/latest/download/Fotora.Windows-x64.zip">下载便携版</a> ·
  <a href="#从源码构建">从源码构建</a>
</p>

将照片所在的文件夹添加到图库，就能按时间、设备或拍摄地点找回照片。图库索引和缩略图保存在本机，整理照片无需上传原片。

## 开始使用

适用于 Windows 10/11 x64，需要 Microsoft Edge WebView2 运行时。两种下载方式任选其一。

- **安装版**　运行 `Fotora-Setup-x64.exe`，按向导安装。
- **便携版**　完整解压 ZIP，打开 `Fotora.exe`。移动时请一起保留 `assets`、`vendor` 和 `web`。

两种方式默认都将图库数据和设置保存在 `%LOCALAPPDATA%\Fotora Base`。复制便携版文件夹不会带走图库记录。页面上方的 **Code → Download ZIP** 下载的是开发源码。

## 图库与相簿

把同一次旅行的照片和视频放进相簿，用收藏和星级标记候选照片。图库支持按日期、媒体类型、相机和文件格式筛选，也能浏览常见 RAW 照片。可用格式取决于相机型号及解码器支持情况。

[![图库中的缩略图、相簿侧栏和浏览工具](docs/images/screenshots/library.webp)](docs/images/screenshots/library.webp)

## 照片墙

将一组照片铺满窗口，切换网格、等高行、等宽列、胶片或拼图布局。横竖构图混合时，可以调整照片在墙上的裁剪范围，也可以播放幻灯片。

[![不同画幅的旅行照片在照片墙中排列](docs/images/screenshots/photo-wall.webp)](docs/images/screenshots/photo-wall.webp)

## 地点足迹

带有 GPS 信息的照片可以在地球视图中按地点浏览。放大地图、调整视角，再从底部胶片栏切换照片。在线地图图层需要联网。

| 从地球视图寻找拍摄区域 | 放大后查看附近的照片 |
| --- | --- |
| [![地球视图中的照片标记](docs/images/screenshots/locations-globe.webp)](docs/images/screenshots/locations-globe.webp) | [![倾斜地图与底部胶片栏](docs/images/screenshots/locations-detail.webp)](docs/images/screenshots/locations-detail.webp) |

## 信息与编辑

在信息卡中查看拍摄时间、相机、镜头和位置。可以校正拍摄时间与地点，裁剪、旋转和调整照片几何形状，再导出副本。批量重命名会改变磁盘上的文件名，操作前请检查目标名称。

[![照片信息卡与拍摄位置](docs/images/screenshots/photo-info.webp)](docs/images/screenshots/photo-info.webp)

## 外观与空间照片

- **外观**　支持跟随系统、浅色和深色模式。主题可选原色、暖纸、雾岚和杏陶，界面可切换中文和 English。
- **空间照片**　可选功能。需另备符合[模型许可](https://github.com/apple-aiml-research/ml-sharp/blob/main/LICENSE_MODEL)的完整 SHARP 环境、兼容的 NVIDIA 显卡和 CUDA 驱动。模型仅限许可规定的非商业科研用途。仓库和下载包均不含模型权重。已有兼容环境时，在设置中选择包含 `python.exe` 和 `sharp.pt` 的运行环境根目录，通过校验后在查看器中按 **V** 切换。普通图库功能无需配置此环境。

> 配图沿用 [Fotora 原项目](https://github.com/Yangwij/Fotora/tree/d8205f6/docs/images/screenshots) 的截图，展示沿用的功能。新版的按钮、文案和布局细节可能有所不同。

## 从源码构建

在 Windows x64 上准备 Rust 稳定版（MSVC 工具链）、Visual Studio C++ 桌面开发工具、Windows SDK 和 WebView2。首次构建需要下载 Cargo 依赖。在仓库根目录打开 PowerShell。

```powershell
.\tools\package.ps1
.\dist\Fotora\Fotora.exe
```

打包脚本将 Rust 主程序和运行资源放入 `dist/Fotora`。再次打包前请移走旧输出目录。制作安装程序还需安装支持该脚本的 Inno Setup 并配备简体中文语言文件，使用编译器打开 `tools/installer/Fotora.iss` 即可。测试及单独编译说明见 [开发文档](src-tauri/README.md)。

| 目录 | 内容 |
| --- | --- |
| `src-tauri/` | Rust、Tauri 窗口、本地服务、SQLite 图库、媒体处理与测试 |
| `web/` | 浏览器界面、照片墙、地图、编辑器和空间照片查看器 |
| `assets/` | 应用图标 |
| `vendor/` | 随程序分发的媒体工具和运行库 |
| `tools/dng-worker/` | Fotora 的 RAW 转 DNG 辅助程序源码 |
| `tools/installer/` | Windows 安装脚本 |

本仓库公开项目源码，未为 Fotora 主程序授予开源许可证。各第三方组件保留各自的许可，详见[第三方组件说明](THIRD_PARTY_NOTICES.md)。
