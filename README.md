# TubeLex — YouTube / B 站英语生词伴学浏览器插件

纯前端、零后端、无需 API Key 的 YouTube & 哔哩哔哩（B 站）英语生词伴学扩展。

> 打开任意带英文字幕的 YouTube 或 B 站视频：**看前分页预习与速刷** → **看时侧栏时间轴 + 播放器行内注释字幕 / 悬浮生词条多形态联动** → **生词本多视频语境沉淀 + SRS 间隔复习与学习概览**，全流程离线词典驱动、深浅色自适应。

[升级计划](docs/TubeLex-upgrade-plan.md) · [词库核验](docs/lexicon.md) · [验证报告](docs/verification.md)

## 核心特性

- **零配置离线词典与短语识别**：离线包内置 37,784 个精选/考纲词条、38,722 条词形还原映射及 500 条高频短语/动词短语（支持非连续短语高亮如 `turn it off`），四六级按 2016 大纲校准并支持「仅保留六级增量词」。
- **混合双模式筛词**：
  - **水平/词频模式**：按入门 / 高中 / 四级 / 六级 / 高阶 / 自定义词频滑块过滤熟词。
  - **考纲词书模式**：突出视频中命中的四级 / 六级 / 考研 / 雅思 / 托福 / GRE 词汇，并支持分级**排除基础词汇**（不排除 / 排中考 / 排中高考 / 排四级 / 排六级 / 自定义高频词）。
- **克制素色的视频侧边栏**：
  - 统一显示模式弹出菜单、**看前生词每页 5 词分页浏览**、随播时间轴自动跟随与速刷预习卡片；支持 YouTube 广告播放状态自动感知与正片字幕无感恢复。
- **播放器内多形态随播显示 + 外观工坊**：
  - **行内注释字幕模式**：在播放器底部直接以**词顶注音（Ruby）**或**行内括号夹注**嵌入极简中文释义，兼容常规 / 影院 / 全屏模式与控制栏自动避让，可无损隐藏原生字幕层。
  - **防闪屏悬浮生词条模式**：支持拖动定位、位置锁定、提示提前量（`leadMs`）、同词冷却间隔（`cooldownSec`）及悬停暂停延迟（`hoverPauseDelayMs`）。
  - **外观样式工坊**：在独立设置页提供 16:9 实时预览，自由定制行内注释字幕、行内悬停微词卡、悬浮生词条与例句生词高亮的大小、颜色、背景透明度与毛玻璃效果。
- **SRS 间隔复习与学习概览**：
  - 收藏生词本自动跨视频累加来源语境（支持按单词/短语、考纲标签、来源视频筛选与 Anki `.tsv` / CSV 防注入导出）。
  - 内置**学习概览**（7/30 天练习趋势、易忘词、视频贡献与内置词书覆盖率）与**每日复习**（英译中、中译英、原句/短语填空、听原声猜词四种模式 + 4 档间隔自评）。
- **安全备份与分级诊断日志**：
  - JSON 备份支持导出脱敏（自动排除 API Key）、导入前差异预览（合并/覆盖模式，兼容 v1/v2 格式）与本机自动恢复副本。
  - 基于 `loglevel` 的全链路分级日志与一键脱敏诊断报告导出。
- **可选 BYOK AI 语境消歧**：完全可选，配置 OpenAI 兼容接口后可按需批量或单条结合原句消歧，结果按视频与语境本地缓存。

## B 站使用说明

- 支持 B 站桌面版普通视频页（`www.bilibili.com/video/BV…` 和 `/video/av…`），多分 P 视频按当前分 P 提取字幕并保留分 P 跳转链接。
- 优先使用人工英文 CC 字幕，也支持自动英文字幕；如提示需要登录，在 B 站登录后点击「重新提取」即可。

## 快速体验（本地加载）

| 浏览器 | 本地加载目录 | 打包命令 |
|---|---|---|
| Chrome | `.output/chrome-mv3` | `pnpm build` |
| Edge | `.output/edge-mv3` | `pnpm build:edge` |
| Firefox | `.output/firefox-mv2` | `pnpm build:firefox` |

1. 在 Chrome / Edge 打开 `chrome://extensions/`（或 `edge://extensions/`），开启右上角 **开发者模式**；
2. 点击 **加载已解压的扩展程序**，选择 `.output/chrome-mv3`（或 `.output/edge-mv3`）目录；
3. Firefox 可在 `about:debugging#/runtime/this-firefox` 临时加载 `.output/firefox-mv2/manifest.json`；
4. 打开任意带英文字幕的 YouTube 或 B 站视频即可开始体验。

## 从源码构建与脚本

```bash
pnpm install --frozen-lockfile
pnpm compile          # TypeScript 类型检查
pnpm test             # 运行全部单元测试
pnpm build            # 构建 Chrome MV3 (.output/chrome-mv3)
pnpm build:edge       # 构建 Edge MV3 (.output/edge-mv3)
pnpm build:firefox    # 构建 Firefox MV2 (.output/firefox-mv2)
pnpm package:all      # 校验并生成三端 ZIP 压缩包
pnpm dev              # 启动热更新开发模式
pnpm build:dict       # 重新从 ECDICT 与考纲词表编译离线词典
```

## 致谢与开源协议

- 程序采用 [GNU GPL v3.0](./LICENSE) 开源。
- 离线词典与词表数据包保留 [ECDICT](src/public/data/LICENSE-ECDICT.txt)（MIT License）与 [english-vocabulary](src/public/data/LICENSE-english-vocabulary.txt) 的许可文本。
