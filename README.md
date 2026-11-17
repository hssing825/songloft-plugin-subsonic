# Songloft Subsonic 插件

本插件为 Songloft 提供了 Subsonic 协议的支持，允许将支持 Subsonic API 的外部音乐服务器（如 Navidrome、Airsonic 等）无缝接入到 Songloft 播放器中。

## ✨ 核心特性

- **多节点管理**：支持同时配置和管理多个 Subsonic 服务器源。
- **全站搜索集成**：完全集成了 Songloft 的全局搜索功能，搜索关键词会自动在所有的 Subsonic 节点中并发查找（依赖于 Subsonic 的 `search3` 接口）。
- **音频流解析**：实现直连解析配置，音乐点播直接缓冲流媒体，不占用过多服务器资源。
- **动态歌词获取**：支持抓取 Subsonic 的原生歌词数据（支持本地导入与网络模式）。
- **服务端模式**：通过 Subsonic / OpenSubsonic API 向其他客户端提供 Songloft 曲库，支持 Music Assistant 的扩展发现、分页同步、专辑关联与按歌曲 ID 获取歌词。

## Music Assistant 接入

在插件页面开启服务端模式并设置用户名、密码，然后在 Music Assistant 中添加 **Open Subsonic** 音乐源。

- **Base URL**：填写 Songloft 的协议和主机名，例如 `http://192.168.1.100`。
- **Port**：填写 Songloft 实际监听的端口。
- **Server Path**：填写 `/api/v1/jsplugin/subsonic`，反向代理有路径前缀时也需包含该前缀。客户端会自动追加 `/rest`。
- **Username / Password**：填写插件服务端模式中设置的凭据。支持默认的 token/salt 认证，也支持 Legacy Auth；API Token 留空。
- 插件不提供播客。在 Music Assistant 中关闭播客及播客库同步选项。

Music Assistant 需要能访问 Songloft 的服务地址。协议回归覆盖连接发现、曲库分页、搜索、专辑关联、歌词与播放请求；实际播放器的音频传输仍需在部署环境中验证。

## 📦 开发与构建

基于 `songloft-plugin-sdk` 和 TypeScript 构建，运行在 QuickJS 沙盒中。

```bash
# 安装依赖
npm ci

# 本地调试与开发
npm run dev

# 构建生产环境插件包 (产物位于 dist/subsonic.jsplugin.zip)
npm run build
```

## 📄 License

[Apache-2.0](LICENSE)
