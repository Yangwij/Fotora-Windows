# 第三方组件

各组件的版权和许可由其作者保留。以下列出主要项目和随附声明的位置。

| 组件 | 来源与随附材料 |
| --- | --- |
| Rust 桌面程序 | [Tauri](https://github.com/tauri-apps/tauri)、[rusqlite](https://github.com/rusqlite/rusqlite) 等依赖的具体版本见 [Cargo.lock](src-tauri/Cargo.lock) |
| DNG 转换 | [dnglab / rawler](https://github.com/dnglab/dnglab)、[随附许可](vendor/dnglab/LICENSE)、[辅助程序源码](tools/dng-worker) |
| 视频 | [FFmpeg 7.1](https://ffmpeg.org/releases/ffmpeg-7.1.tar.xz) · [Gyan Windows 构建](https://www.gyan.dev/ffmpeg/builds/) · [构建参数](vendor/engines/FFmpeg-notices.txt) · [GPLv3](https://www.gnu.org/licenses/gpl-3.0.html) |
| 图像解码 | [libvips](https://github.com/libvips/libvips)、[LibRaw](https://github.com/LibRaw/LibRaw)，声明位于 [vendor/engines](vendor/engines) |
| 元数据 | [ExifTool](https://exiftool.org/) · [随附许可](vendor/exiftool/exiftool_files/LICENSE) |
| 地图 | [MapLibre GL JS](https://github.com/maplibre/maplibre-gl-js) · [地图组件](web/map/vendor) |
| 字体 | Inter、Source Serif 4、Noto 等，见 [web/fonts](web/fonts) 下的字体许可文件 |
| 可选外部模型 | [Apple SHARP](https://github.com/apple-aiml-research/ml-sharp) · [模型许可](https://github.com/apple-aiml-research/ml-sharp/blob/main/LICENSE_MODEL)，本仓库未分发模型权重 |
