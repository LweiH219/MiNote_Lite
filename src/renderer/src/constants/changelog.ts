export interface ReleaseLogEntry {
  version: string
  date: string
  highlights: string[]
}

export const CHANGELOG_ENTRIES: ReleaseLogEntry[] = [
  {
    version: '1.6.1',
    date: '2026-11-29',
    highlights: [
      '修复 64 位待办 ID 与 eTag 精度截断导致增加子待办时同步离线的问题',
      '修复点击现有云笔记无法读取正文（误识别为新建笔记）的问题，并支持历史长列表按需加载全文'
    ]
  },
  {
    version: '1.6.0',
    date: '2026-11-29',
    highlights: [
      '新增 GitHub 在线版本更新检测与新版本红点提示，支持一键跳转下载',
      '完善「关于软件」面板：补充作者（桅航）、MIT 开源协议声明与开源仓库入口'
    ]
  },
  {
    version: '1.5.0',
    date: '2026-11-29',
    highlights: [
      '新增子待办清单功能：支持子项增删改、父子完成态联动及小米云双向同步',
      '新增待办提醒设置：支持快捷预设、自定义时间与重复周期，到点推送系统桌面通知'
    ]
  },
  {
    version: '1.4.0',
    date: '2026-11-29',
    highlights: [
      '大幅降低内存与 CPU 占用：隐藏桥接窗即用即毁、随手记窗口懒加载与闲置自动回收',
      '升级后台增量静默同步与异步落盘，云端无变动时零重绘开销',
      '新增设置页「关于软件」版本信息与更新日志面板'
    ]
  },
  {
    version: '1.3.0',
    date: '2026-11-28',
    highlights: [
      '支持 Windows 中文安装向导与绿色便携版打包，配备澎湃超椭圆高清图标',
      '完善开机自动启动与安装态配置衔接'
    ]
  },
  {
    version: '1.2.1',
    date: '2026-11-28',
    highlights: [
      '重构单窗口 60fps 外边缘滑入滑出与指针捕获拖拽，支持多屏异构缩放无闪烁贴边'
    ]
  },
  {
    version: '1.2.0',
    date: '2026-11-28',
    highlights: [
      '接入小米云官方待办与笔记双向同步协议及长效登录凭证持久化',
      '升级 Windows 11 原生 DWM 亚克力毛玻璃材质'
    ]
  }
]
