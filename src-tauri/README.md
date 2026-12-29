# Windows 开发与测试

在仓库根目录运行以下命令。编译出的程序可以直接从默认的 Cargo 输出目录启动，开发模式会从仓库根目录读取资源。不要单独移动 EXE。

```powershell
cargo build --release --locked --manifest-path src-tauri/Cargo.toml
$env:FOTORA_TEST_WORKER = (Resolve-Path src-tauri/target/release/fotora-native.exe).Path
cargo test --release --locked --manifest-path src-tauri/Cargo.toml -- --test-threads=1
& $env:FOTORA_TEST_WORKER --smoke-test --import-probe --experience-probe
& $env:FOTORA_TEST_WORKER --smoke-test --display-probe
```

检查输出中 `FOTORA_SMOKE` 的 `status` 是否为 `ok`。真实文件操作建议先用照片副本验证。

## 可选的旧版对照

日常构建和运行无需安装 Node.js 或 Electron。对照测试默认跳过，需要另行准备 [Fotora 旧版](https://github.com/Yangwij/Fotora) 及其 Node.js 依赖。将环境变量 `FOTORA_REFERENCE_ROOT` 设为包含旧版 `server/index.js` 的项目根目录后执行以下命令。

```powershell
cargo test --release --locked --manifest-path src-tauri/Cargo.toml tests::parity -- --ignored --exact --nocapture
```

其他面向旧版的 .cjs 调试脚本保留原来的相对路径，需要旧版项目结构，不能作为新版入口。

## DNG 工具

默认随附已编译的转换工具。如需单独重建，在仓库根目录执行以下命令，将生成的程序复制到打包输出的 vendor/dnglab 目录。

```powershell
cargo build --release --locked --manifest-path tools/dng-worker/Cargo.toml
Copy-Item tools/dng-worker/target/release/fotora-dng.exe dist/Fotora/vendor/dnglab/
```

## 空间照片

`src/backend/sharp_worker.py` 由 Rust 嵌入并在外部环境中执行。`files.tsv` 和 `original.tsv` 仅记录兼容环境的文件名、大小和 SHA-256，用于校验，不含模型文件。
