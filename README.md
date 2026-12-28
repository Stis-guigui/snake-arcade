# SNAKE//EXE · 霓虹贪吃蛇

一台跑在浏览器里的复古未来风贪吃蛇街机：深墨绿底色 + 霓虹绿蛇身 + 琥珀色光点，CRT 扫描线、背脊光管、WebAudio 合成音效，打开即玩。

纯静态、零依赖、零构建 —— `index.html` 双击就能玩，也可以直接托管到 GitHub Pages 或任何静态空间。

**在线试玩**：<https://stis-guigui.github.io/snake-arcade/>

<p align="center">
  <img src="docs/preview-desktop.jpg" alt="桌面端待机画面：左侧记分牌，右侧 CRT 屏幕" width="49%">
  <img src="docs/preview-gameplay.jpg" alt="对局中：蛇身、普通光点与限时奖励光点" width="49%">
</p>
<p align="center">
  <img src="docs/preview-mobile.jpg" alt="移动端画面：单列布局与触屏方向键" width="30%">
</p>

## 特性

- **顺滑移动**：逻辑按格推进，渲染在格子间做线性插值，蛇身像管道一样连续滑行而不是一格格跳
- **街机节奏**：每吃 4 个光点升 1 关并提速（155ms → 68ms 每步）；每吃 4 个光点还会刷新一颗限时 6.5 秒的菱形奖励光点（+50 分）
- **完整状态**：待机 / 进行 / 暂停 / 结算四态浮层，撞墙或自撞有震屏、红闪、粒子与音效反馈
- **本地最高分**：`localStorage` 记录历史最佳，破纪录时结算面板会出现 NEW BEST 徽章
- **多端可玩**：方向键 / WASD、空格暂停、Enter 重开、M 静音；触屏支持滑动与屏幕方向键
- **零外部请求**：字体（Orbitron、IBM Plex Mono）随仓库分发，音效由 WebAudio 实时合成，断网也能玩
- **可访问性**：键盘全可达、清晰焦点环、`aria-live` 播报游戏状态、支持 `prefers-reduced-motion` 降级
- **响应式**：桌面为「左侧记分牌 + 右侧 CRT 屏幕」非对称布局，≤860px 自动堆叠为单列

## 操作

| 操作 | 键盘 | 触屏 |
| --- | --- | --- |
| 移动 | `↑` `↓` `←` `→` 或 `W` `A` `S` `D` | 在屏幕上滑动，或点屏幕下方方向键 |
| 开始 / 暂停 / 继续 | `Space` | 机台按钮 / 浮层按钮 |
| 重新开始 | `Enter` | 「重开」按钮 |
| 静音开关 | `M` | 「音效」按钮 |

计分：普通光点 +10，菱形奖励光点 +50；每吃 4 个普通光点升 1 关。

## 本地运行

方式一：直接双击 `index.html`。

方式二：克隆仓库后起一个静态服务器（推荐，行为与线上一致）：

```bash
git clone https://github.com/Stis-guigui/snake-arcade.git
cd snake-arcade

# 任选其一
python -m http.server 8080
npx serve .
```

然后访问 <http://localhost:8080>。

## 部署

纯静态站点，把整个目录发布即可：

- **GitHub Pages**：仓库 `Settings → Pages`，Source 选 `Deploy from a branch`，分支选 `main`、目录选 `/ (root)`，保存后访问 `https://<用户名>.github.io/<仓库名>/`
- **任意静态托管**：Vercel、Netlify、Cloudflare Pages、对象存储等直接把本目录作为根目录上传

## 目录结构

```
snake-arcade/
├── index.html            # 结构：招牌、记分牌、CRT 屏幕、状态浮层、机台按钮
├── styles/
│   ├── fonts.css         # @font-face：本地字体
│   ├── tokens.css        # 设计令牌：颜色 / 字阶 / 间距 / 圆角 / 阴影 / 动效
│   ├── base.css          # 重置、氛围层（光晕 / 扫描线 / 颗粒）、焦点与降级规则
│   └── components.css    # 机台布局、记分牌、CRT 屏幕、按钮、方向键、响应式
├── scripts/
│   └── game.js           # 全部游戏逻辑：规则、渲染、音效、输入、主循环
├── assets/
│   └── fonts/            # Orbitron、IBM Plex Mono（woff2，OFL 许可）
├── docs/                 # 预览截图（由无头 Edge 实测对局截取）
├── LICENSE               # MIT
└── README.md
```

## 设计定调

- **目的**：给任何想在浏览器里摸鱼三分钟的人，一台打开即玩、手感顺滑的贪吃蛇街机
- **方向**：复古未来（Retro-futuristic）—— CRT 扫描线、霓虹、等宽字体、星点网格
- **字体**：展示字 Orbitron（标题、记分牌、结算数字） + 正文字 IBM Plex Mono（标签、按钮、提示）
- **配色**：深墨绿 `#050c09` 主导，霓虹绿 `#3dff9e` 为视觉主角，琥珀 `#ffb020` 是唯一强调色（光点、得分刻线、奖励光点、焦点环）
- **记忆点**：一条透出光管的「分段蛇身」和整台会呼吸的 CRT 屏幕；撞击瞬间的震屏 + 红闪 + 滑音

## 技术要点

- **渲染**：Canvas 2D，逻辑坐标固定 672×672（21×21 格 × 32px），按 `devicePixelRatio`（上限 2）放大位图保证高分屏清晰
- **静态底图预渲染**：棋盘底色与星点网格只绘制一次到离屏画布，主循环每帧只做一次 `drawImage`
- **插值移动**：每步记录 `prevSnake`，渲染时按 `acc / interval` 在旧位置与新位置间插值；暂停与结算时定格在当前进度
- **转向缓冲**：最多缓存 2 个待转方向，快速连按不丢方向，同时过滤反向与重复输入
- **音效**：WebAudio 振荡器 + 指数包络实时合成，首次交互时解锁 AudioContext，静音状态持久化
- **失焦保护**：标签页隐藏或窗口失焦时自动暂停
- **动效降级**：`prefers-reduced-motion: reduce` 下停用全部动画与过渡

## 许可

代码以 [MIT](LICENSE) 许可发布。随附字体遵循 SIL Open Font License 1.1：Orbitron（Matt McInerney）、IBM Plex Mono（IBM）。
