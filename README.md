# BYOCursor · 自带光标

面向中文 Windows 用户的 BYOK 桌面助手。当前版本为 **工作台预览**，还不是自动化执行器。

## 已实现

- 用计算器、记事本、订单录入三个示例起草任务，按 Ctrl + Enter 临时保存。窗口关闭后草稿不保留。
- 可选自定义兼容地址、阿里云百炼、智谱、OpenRouter、Ollama 预设。仅保存一套配置；服务预设不代表模型已经通过兼容测试。
- 桌面端通过受限 IPC 保存配置到 Electron 用户数据目录 `model.json`。模型名与地址为明文，请勿将密钥写入地址或模型名。Key 交给 `safeStorage` 加密，地址变更时不沿用旧 Key。系统加密不能防御同一 Windows 账户下的恶意软件。
- 预览版不请求模型、不截图、不派发键鼠事件。浏览器预览禁用密钥输入和配置保存。

## Windows 开发

使用 Node.js 22.20+、pnpm 11.18。第一次安装需要下载 Electron 运行时。

```powershell
pnpm install --frozen-lockfile
pnpm run setup
pnpm dev
```

```powershell
pnpm test     # 配置验证与密钥隔离单元测试，不使用真实密钥
pnpm build    # 类型检查和生产构建，输出到 out/，不是安装包
pnpm start    # 启动已构建的桌面程序
```

如果运行环境阻止 Electron 沙箱启动，不要关闭沙箱。可在普通 Windows 用户终端重试，或在构建后执行 `pnpm exec vite preview --outDir out/renderer --host 127.0.0.1` 预览界面。

## 下一步

先在 Windows 真机验证配置加密读写，再接入显式触发的模型连通性检测。截图和自动操作将分别设计授权和急停机制。
