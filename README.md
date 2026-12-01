# Card Locker

SillyTavern PNG 角色卡密码学加密与酒馆内解锁工具。通过抽空明文设定并结合酒馆助手（JS-Slash-Runner / TavernHelper）角色局部脚本，阻断未授权的第三方平台搬运与无密码分发。

兼容原版 SillyTavern（网页端 / Termux，支持局域网非 HTTPS 环境）与 TauriTavern（桌面端 / 移动端），同时适配酒馆助手 v3 与 v4 脚本规范。

---

## 在线使用

直接打开静态托管页面，全程在浏览器本地内存完成加解密，角色卡与密码不会上传至任何服务器：

```text
https://liuguangyunxia.github.io/card-locker/
```

也可下载仓库中的 `card-locker.html` 单文件到本地离线使用。

---

## 加密机制

- **密码学算法**：使用 `PBKDF2-HMAC-SHA256`（16 字节随机盐、100,000 次迭代）派生 256 位密钥，配合 `ChaCha20-Poly1305`（RFC 8439）进行对称加密与完整性校验。未持有正确密码时无法通过认证标签校验。
- **零 WebCrypto 依赖**：纯 JavaScript 实现全部哈希、流密码与消息认证码运算，不调用 `window.crypto.subtle`，避免局域网 HTTP 地址（如 `http://192.168.x.x:8000`）或受限 WebView 容器因非安全上下文报错失效。
- **无损 PNG 读写**：直接解析并重组 PNG 数据块，保留原始 `IDAT` 图像数据不重编码，同步写入 `chara`（Spec V2）与 `ccv3`（Spec V3）元数据块。
- **数据与脚本分离**：提取角色卡中的 `description`、`personality`、`scenario`、`mes_example`、`system_prompt`、`post_history_instructions`、`depth_prompt`、全部开场白与 `character_book` 世界书，加密后存入 `data.extensions.encrypted_vault`，并将原生明文字段清空。
- **可选 200K 乱码反制**：支持在打包时开启未授权访问反制。开启后，在未安装酒馆助手、被搬运至第三方平台或未输入正确密码强行发送消息时，自动注入约 200,000 Token 高熵无意义文本并要求模型连续输出乱码直至达到最大输出上限；持有正确密码解锁后由运行时在内存中自动剥离，不影响正常对话消耗。

---

## 两种解锁版型

打包时可按发布需求选择以下任一模式（模式标识绑定入 `Poly1305` 附加认证数据，不可篡改）：

### 1. 防导出纯玩简介版（`.play-lock.png`）

- **内存瞬时注入**：玩家在酒馆内输入密码后，浏览器仅在 `localStorage` 缓存派生后的 32 字节密钥，不落盘任何明文。首条占位消息自动替换为真实开场白（含多开场白翻页）；每次发送消息前在内存中匹配世界书条目并注入当次请求上下文，生成结束后立即移除。
- **防二次导出**：解锁游玩期间，酒馆右侧角色面板与世界书列表始终为空，点击导出 PNG / JSON 得到的仍是加密空壳卡。
- **公开角色简介**：支持作者填写一段不加密的公开简介（背景介绍、食用说明或排雷事项），展示于未解锁提示、密码弹窗、管理面板及角色作者注释栏，不影响发给模型的上下文。

### 2. 验密完全还原版（`.restore-lock.png`）

- **导入前强加密**：在第三方闭源平台或无密码环境下依然是空壳卡。
- **验密转原生卡**：玩家在酒馆内首次输入正确密码后，脚本自动调用酒馆接口将完整角色设定、多开场白及独立世界书写回本地，同时移除密文仓与解锁脚本。刷新后与普通未加密角色卡完全一致，可直接在酒馆内查阅和修改世界书条目。

---

## 使用说明

### 作者加密发卡

1. 打开在线网页（或本地 `card-locker.html`），拖入制作完成的明文 `.png` 角色卡。
2. 选择解锁版型，填入发布密码（可选填写公开角色简介）。
3. 点击 **加密并下载 PNG**，将生成的 `.play-lock.png` 或 `.restore-lock.png` 发布即可。

### 玩家导入解锁

1. 确保酒馆已安装并启用 **酒馆助手 (JS-Slash-Runner)** 扩展。
2. 将加密后的 `.png` 角色卡导入酒馆并打开对话。
3. 直接在第 0 层聊天气泡内嵌的密码卡片（或自动弹出的解锁窗口、输入框顶部横幅）中输入密码即可一键解锁。即使酒馆因覆盖同名卡等原因未弹出「启用角色脚本」提示，第 0 层内嵌卡片也会自动为你挂载并开启对应脚本。

---

## 命令行用法

仓库提供 Node.js 命令行脚本 `card-locker-cli.js`，便于本地批量处理：

```bash
# 加密：防导出纯玩简介版（默认）
node card-locker-cli.js lock <原卡.png> <密码> --intro="角色背景与食用说明"

# 加密：验密完全还原版（附加 --poison 可同时开启 200K 乱码反制）
node card-locker-cli.js lock <原卡.png> <密码> --mode=full_restore --poison

# 校验已加密 PNG 卡的密码是否正确
node card-locker-cli.js verify <加密卡.png> <密码>

# 查看 PNG 角色卡当前的加密状态与元数据块信息
node card-locker-cli.js inspect <角色卡.png>
```

---

## 安全边界说明

本工具旨在阻止第三方套壳平台搬运、无密码白嫖分发以及普通用户一键二次导出明文卡。由于大模型对话最终需由前端组装明文 Prompt 发送至 API 接口，持有正确密码的用户若通过浏览器开发者工具抓包或自建本地反向代理拦截请求，仍可在请求体中看到当轮触发的提示词内容。

---

## 目录结构

```text
card-locker/
├── index.html                  # 在线静态页面入口（与 card-locker.html 同步）
├── card-locker.html            # 单文件离线加密/验密网页工具
├── vault-core.js               # 纯 JS 密码学实现与无损 PNG 角色卡读写核心
├── tavern-unlocker-runtime.js  # 酒馆助手角色脚本运行时源码（双模式）
├── tavern-unlocker-bundle.js   # 构建合并后的完整内嵌角色脚本
├── card-locker-cli.js          # Node.js 命令行加密与校验工具
├── build.js                    # 单文件 HTML 与内嵌脚本构建脚本
└── LICENSE                     # MIT License
```

---

## 许可协议

MIT License