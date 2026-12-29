# BYOCursor · 自带光标

用自己的视觉模型看懂 Windows 窗口。当前为 **截图问答预览版**，不执行鼠标、键盘或文件操作。

## 快速体验

1. 打开「模型设置」，选择预设或填写自定义 OpenAI 兼容 Base URL（例如 `https://example.org/v1`），不要包含 `/chat/completions`。只支持远程 HTTPS 或本机回环 HTTP。
2. 输入模型 ID 或点「获取模型」。「测试连接」发一条固定短文本，可能计费；成功只说明文本可用。点击「保存设置」才会保存，保存本身不联网。没有 `/models` 的服务仍可手动配置。
3. 在记事本中输入虚构内容，例如 `会议时间：周四 16:00`。在 BYOCursor 里问「会议几点开始？」，点「选择窗口」，找到该记事本。
4. 点窗口标题取得一帧本地截图。可点图放大，检查隐私并编辑问题；如果画面为空或与预期不同，重新选择。没有配置模型时也可先预览。
5. 点「发送前确认」，核对地址和模型，在系统对话框选择「确认发送」后才上传。只显示纯文本回答，不执行模型输出。第二次提问仍需确认，不附带历史。

## 隐私与限制

- 只列窗口标题，不请求整屏或音频。选窗后短暂开启视频轨道，提取 JPEG（最长边 1440px），在取帧结束、异常或超时时停止。关闭问答会清空当前预览；应用不主动保存截图和回答到磁盘。
- 服务商和中转站可以看到发给它的内容。请不要截取密码、聊天隐私或真实客户资料。取消已发起的请求不能撤回已传输的数据。
- 仅保存一套配置。地址、模型名以明文保存在 Electron 用户数据目录的 `model.json` 中，密钥使用 `safeStorage` 加密。更换地址不复用原 Key。请勿把 Key 放入地址或模型名。
- Ctrl + Enter 保存会话草稿，关闭窗口后不保留。浏览器仅供预览，不读取窗口、不保存密钥。
- 预设涵盖百炼、智谱、OpenRouter 和本机 Ollama。未对所有服务做真机测试。图像模型须支持 Chat Completions 的 `image_url` 和 Base64 JPEG。

## Windows 开发

使用 Node.js 22.20+、pnpm 11.18。首次安装需要下载依赖及 Electron 运行时。

```powershell
pnpm install --frozen-lockfile
pnpm run setup
pnpm dev
```

```powershell
pnpm test     # 单元测试和回环 HTTP 测试，不需要真实 Key
pnpm build    # 类型检查与生产构建，输出到 out/，并非安装包
pnpm smoke    # 构建后启动一次隔离的桌面自检，不读取真实窗口、密钥或外部服务
pnpm start    # 运行已构建的桌面程序
```

桌面自检使用临时用户目录、本机模拟服务和测试密钥，检查 Vue 界面、IPC、系统加解密、模型列表与文本测试。它不替代真实窗口截图和真实模型验收。若 Electron 报 `install_dir_access.cc`，请在普通 Windows 终端重新执行 `pnpm smoke`，保留原始报错；不要关闭渲染进程沙箱。浏览器预览可运行 `pnpm exec vite preview --outDir out/renderer --host 127.0.0.1`。
