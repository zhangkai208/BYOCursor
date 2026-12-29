# BYOCursor · 自带光标

用自己的视觉模型看懂 Windows 窗口。当前为 **截图问答预览版**，不执行鼠标、键盘或文件操作。

## 快速体验

1. 打开「模型设置」，按接口文档手动选择 `Chat Completions` 或 `Messages`，填入 API Base URL 和 API Key（无需认证可留空）。检查下方预览的完整请求地址。
2. 输入模型 ID 或点「获取模型」。获取后点输入框右侧箭头可展开本次获取的全部模型，滚动选择，输入文字可筛选。也可用方向键和回车选择，Esc 收起。「测试连接」发一条固定短文本，可能计费；成功只说明文本可用。点击「保存设置」才会保存，保存本身不联网。没有 `/models` 的服务仍可手动配置。
3. 在记事本中输入虚构内容，例如 `会议时间：周四 16:00`。在 BYOCursor 里问「会议几点开始？」，点「选择窗口」，找到该记事本。
4. 点窗口标题取得一帧本地截图。可点图放大，检查隐私并编辑问题；如果画面为空或与预期不同，重新选择。没有配置模型时也可先预览。
5. 点「发送前确认」，核对地址和模型，在系统对话框选择「确认发送」后才上传。只显示纯文本回答，不执行模型输出。第二次提问仍需确认，不附带历史。

### 选窗后一直黑屏？

程序会在同一窗口内等待画面并尝试最多 10 次。检测到持续近黑画面时，不会进入发送页，也不会改截整个桌面。请先恢复目标窗口、确认内容可见，再点「刷新」重新选择。检测只识别近黑画面，极暗的正常窗口也可能被拦截，请始终检查预览。

如果仍然黑屏，可用 Win + Shift + S 手动框选所需内容，回到「选择一个窗口」按 Ctrl + V。只处理主动粘贴的 PNG 或 JPEG（最多 16 MB），不会后台读取剪贴板。粘贴后仍须预览、确认才会上传。

## 接口配置

不需要选择厂商，程序不会根据域名猜测协议，也不会在请求失败后自动切换。旧配置按 Chat Completions 和 Bearer 读取。

| 接口协议 | 示例 Base URL | 实际生成请求 | 默认认证 |
| --- | --- | --- | --- |
| Chat Completions | `https://example.org/v1` | `https://example.org/v1/chat/completions` | `Authorization: Bearer` |
| Messages | `https://example.org/api` | `https://example.org/api/v1/messages` | `x-api-key` |

- Chat Completions 在 Base URL 后追加 `/chat/completions`。Messages 默认追加 `/v1/messages`，已有 `/v1` 则只追加 `/messages`。也可填对应协议的完整请求地址，不会重复追加。获取模型时将生成路径末尾的 `/chat/completions` 或 `/messages` 换成 `/models`。
- 远程服务仅支持 HTTPS，本机回环地址可用 HTTP。地址不能包含账号、查询参数或片段。认证方式不同的接口可在「高级设置」手动切换，每次最多发送一种密钥头。
- 截图问答需要支持视觉输入的模型和接口。Chat Completions 使用 `image_url` 数据地址，Messages 使用 `image` 内容块，图片都是 Base64 编码的 JPEG。

## 隐私与限制

- 只列窗口标题，不请求整屏或音频。选窗后短暂开启视频轨道，提取 JPEG（最长边 1440px），在取帧结束、异常或超时时停止。关闭问答会清空当前预览；应用不主动保存截图和回答到磁盘。
- 服务商和中转站可以看到发给它的内容。请不要截取密码、聊天隐私或真实客户资料。取消已发起的请求不能撤回已传输的数据。
- 仅保存一套配置。地址、协议、认证方式和模型名以明文保存在 Electron 用户数据目录的 `model.json` 中，密钥使用 `safeStorage` 加密。更换地址、协议或认证方式时不复用已保存的 Key。请勿把 Key 放入地址或模型名。
- Ctrl + Enter 保存会话草稿，关闭窗口后不保留。浏览器仅供预览，不读取窗口、不保存密钥。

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

桌面自检使用临时用户目录、本机模拟服务和测试密钥，检查协议切换、请求地址预览、IPC、系统加解密和两种协议的模型列表与文本测试。另用合成视频和模拟粘贴事件验证黑屏拦截、延迟出画和预览，不读取真实剪贴板。它不替代真实窗口截图和真实模型验收。若 Electron 报 `install_dir_access.cc`，请在普通 Windows 终端重新执行 `pnpm smoke`，保留原始报错；不要关闭渲染进程沙箱。浏览器预览可运行 `pnpm exec vite preview --outDir out/renderer --host 127.0.0.1`。
