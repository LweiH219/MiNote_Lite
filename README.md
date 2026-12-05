<div align="center">
  <img src="build/icon.png" width="88" height="88" alt="MiNote Lite Icon" />
  <h1>MiNote Lite · 小米云便签桌面端</h1>
  <p>基于小米澎湃 HyperOS 视觉语言的 Windows 11 原生亚克力桌面效率挂件，支持小米云待办与笔记双向同步</p>

  <p>
    <a href="https://github.com/LweiH219/MiNote_Lite/releases/latest">
      <img src="https://img.shields.io/github/v/release/LweiH219/MiNote_Lite?style=flat-square&color=FF6900&label=%E6%9C%80%E6%96%B0%E7%89%88%E6%9C%AC" alt="GitHub Release" />
    </a>
    <a href="https://github.com/LweiH219/MiNote_Lite/releases">
      <img src="https://img.shields.io/github/downloads/LweiH219/MiNote_Lite/total?style=flat-square&color=0EA5E9&label=%E7%B4%AF%E8%AE%A1%E4%B8%8B%E8%BD%BD" alt="Downloads" />
    </a>
    <img src="https://img.shields.io/badge/Platform-Windows%2011%20(x64)-0078D4?style=flat-square" alt="Windows 11" />
    <a href="./LICENSE">
      <img src="https://img.shields.io/github/license/LweiH219/MiNote_Lite?style=flat-square&color=10B981" alt="MIT License" />
    </a>
    <a href="https://github.com/LweiH219">
      <img src="https://img.shields.io/badge/%E4%BD%9C%E8%80%85-%E6%A1%85%E8%88%AA-FF6900?style=flat-square" alt="Author" />
    </a>
  </p>

  <p>
    <a href="https://github.com/LweiH219/MiNote_Lite/releases/latest"><strong>立即下载安装包</strong></a> ·
    <a href="#功能亮点">功能亮点</a> ·
    <a href="#交互与快捷键">交互与快捷键</a> ·
    <a href="#本地开发与构建">本地开发与构建</a> ·
    <a href="https://github.com/LweiH219/MiNote_Lite/issues">问题反馈</a>
  </p>
</div>

---

## 下载与安装

前往 [**GitHub Releases**](https://github.com/LweiH219/MiNote_Lite/releases/latest) 页面下载适合你的安装包（Windows 10 / 11 64 位，推荐 Windows 11 以获得最佳原生 DWM 亚克力毛玻璃效果）：

| 安装包类型 | 文件名格式 | 适用场景 |
| :--- | :--- | :--- |
| **中文安装向导版（推荐）** | `MiNote-Lite-Setup-x.x.x.exe` | 支持自定义安装目录、创建桌面与开始菜单快捷方式、开机自动启动及标准卸载 |
| **单文件绿色便携版** | `MiNote-Lite-Portable-x.x.x.exe` | 免安装双击即用，适合拷贝随身携带或轻量试用 |

> 软件内置 **Blockmap 差分块增量更新**，后续发布新版时可在 **「设置 → 关于软件」** 中直接在线增量下载并静默重启完成升级，无需手动打开网页下载安装包。

---

## 功能亮点

### 1. 澎湃美感与原生桌面融合
- **Windows 11 原生 DWM 亚克力材质**：调用系统级硬件高斯模糊与微噪点磨砂，支持 `25% ~ 100%` 透光度无级调节、鼠标移出加强通透感，以及浅色 / 深色 / 跟随系统三种外观模式。
- **三种桌面形态无缝切换**：
  - **标准桌面挂件**：常驻桌面角落或置顶悬浮（`Always on Top`），待办与笔记一屏掌控。
  - **迷你悬浮胶囊**：双击标题栏或点击折叠按钮即可收起为 `304×56` 紧凑胶囊，实时展示下一条待办并支持一键完成。
  - **屏幕外边缘平滑吸附**：自动识别多显示器异构缩放（Mixed-DPI）外边界，支持 60fps 悬停滑出与 `PointerCapture` 按住胶囊上下滑动或向外拉出解绑。

### 2. 小米云官方协议双向同步
- **扫码免密安全登录**：通过独立隔离 Chromium 会话分区（`persist:micloud`）加载小米云官方登录页，手机扫码即连，长效持久化信任凭证。
- **待办与笔记实时互通**：对接小米云待办（`/todo/v1/user/records`）与云笔记（`/note/...`）接口，支持文件夹筛选、置顶与全文检索。
- **离线优先与富媒体防丢保护**：本地离线可随时新建编辑，联网后自动双向合并同步；对包含图片、录音等复杂富媒体的云笔记提供只读保护与一键打开原版网页视图，防止意外覆盖丢失。

### 3. 子待办清单与桌面提醒通知
- **多级子待办联动**：支持行内连续回车新增子待办、独立打勾、双击修改与进度统计（如 `1/3`），主待办与子待办完成状态双向智能联动并同步至手机「小米待办」。
- **提醒设置与重复周期**：支持快捷预设（`1小时后`、`今晚 20:00`、`明天 09:00`、`下周一 09:00`）与自定义日期时间，内置 `每天` / `工作日` / `每周` / `每月` / `每年` 重复规则；完成重复待办后自动顺延生成下一期，到点推送 Windows 原生系统通知。

### 4. 低资源占用的轻量架构
- **按需唤醒与闲置回收**：后台通信桥接窗即用即毁，「极速随手记」窗口懒加载并在闲置 3 分钟后自动回收渲染进程，日常静置内存与 CPU 占用极低。
- **增量静默同步与异步落盘**：后台定时同步无数据变更时零 UI 重绘开销，磁盘写入采用防抖异步原子落盘。

---

## 交互与快捷键

| 操作 / 快捷键 | 功能说明 |
| :--- | :--- |
| `Alt + M`（可自定义） | 全局一键显示 / 隐藏主桌面挂件 |
| `Alt + S`（可自定义） | 全局呼出「极速随手记」悬浮输入框，回车即存 |
| **双击顶部标题栏** | 在「标准挂件」与「迷你悬浮胶囊」之间快速切换 |
| **拖拽窗口靠近屏幕外边缘** | 自动吸附隐藏为侧边细胶囊，鼠标悬停平滑滑出，向外拖拽解绑 |
| **按住待办拖拽手柄上下拖动** | 实时调整未完成待办排列顺序，松手自动同步至小米云（手机端同步生效） |
| **双击待办 / 子待办文本** | 直接进入行内快速修改模式，`Enter` 保存、`Esc` 取消 |
| **单击系统托盘图标** | 切换主挂件显示状态，右键托盘可快速切换置顶、同步与开机自启 |

---

## 项目结构

```text
MiNote_Lite/
├── .github/workflows/       # GitHub Actions 自动构建与 Release 发布流水线
├── build/                   # 应用高清图标资源 (icon.ico / icon.png)
├── electron/
│   ├── main/                # Electron 主进程：窗口管理、贴边动画、托盘、更新检测
│   │   └── micloud/         # 小米云隔离鉴权、官方协议客户端与离线同步引擎
│   └── preload/             # ContextBridge 安全隔离预加载桥接层
├── src/
│   ├── shared/              # 主进程与渲染进程共享类型定义与元数据常量
│   └── renderer/            # React + Tailwind CSS 渲染层界面与 Zustand 状态管理
├── electron.vite.config.ts  # electron-vite 构建配置
└── package.json             # 项目信息与 electron-builder 打包配置
```

---

## 本地开发与构建

### 环境要求
- **操作系统**：Windows 10 / 11 (x64)
- **运行环境**：Node.js `>= 20`、npm `>= 10`

### 常用命令

```bash
# 1. 克隆仓库并安装依赖
git clone https://github.com/LweiH219/MiNote_Lite.git
cd MiNote_Lite
npm install

# 2. 启动开发热重载模式
npm run dev

# 3. 运行全量 TypeScript 类型检查
npm run typecheck

# 4. 打包 Windows 安装程序与绿色便携版 (输出至 release/ 目录)
npm run dist:win
```

### 版本发布流程（GitHub Release 自动同步）
仓库已配置 GitHub Actions 自动化发布工作流（[`.github/workflows/release.yml`](./.github/workflows/release.yml)）。更新 `package.json` 版本号与 `src/renderer/src/constants/changelog.ts` 后，推送 `v*` 版本标签即可自动在云端编译并发布附带安装包与更新说明的 GitHub Release：

```bash
git tag -a v1.6.0 -m "Release v1.6.0"
git push origin main --follow-tags
```

---

## 隐私安全与免责声明

1. **数据隐私**：本软件无任何第三方中转服务器或数据埋点统计。您的登录 Cookie、待办与笔记缓存仅保存在您本地电脑的 `%APPDATA%\minote-lite` 目录中，网络请求仅直连小米云服务官方域名（`i.mi.com` / `account.xiaomi.com`）及用于检查软件更新的 GitHub 官方接口。
2. **非官方声明**：本项目为个人独立开发的第三方开源桌面工具，与小米科技有限责任公司（Xiaomi Inc.）无任何隶属、合作或官方背书关系。「小米」「HyperOS」等相关商标归其各自权利人所有。

---

## 开源协议与作者

- **开源协议**：本项目基于 [MIT License](./LICENSE) 开源，欢迎自由使用、Fork 与提交 Issue / PR。
- **作者**：**桅航**（[@LweiH219](https://github.com/LweiH219)）
