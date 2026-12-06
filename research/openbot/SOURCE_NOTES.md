# OpenBot Source Notes（源码与架构实测核验 · 注意商业许可限制）

- **主仓库 URL**：`https://github.com/nightly-labs/openbot`
- **检出 Commit Hash**：`95503a90ad6ff2053a12fbb9456c75ea94c21544`（核验日期：2026-11-22）
- **许可证**：`PolyForm Noncommercial License 1.0.0`（**严禁直接复制其受限源码进入商业项目；仅研究其公开架构、视觉交互原理与分层模式**）
- **已实际检出并阅读的文档与路径**：
  - `docs/ARCHITECTURE.md`
  - `docs/architecture/structure.md`
  - `docs/architecture/servers.md`
  - `apps/mobile/DESIGN.md`
  - `packages/brand/src/bloub-avatar.ts`
  - `packages/brand/src/bloub-avatar-motion.ts`
  - `apps/mobile/src/features/agents/model/plush/plush-felt.ts`
  - `apps/mobile/src/features/agents/model/plush/plush-draw.ts`
  - `apps/mobile/src/features/agents/model/plush/flat-draw.ts`
  - `apps/mobile/src/shared/lib/haptics.ts`

## 1. 关键模块与视觉/工程原理核验（Observed Facts）

1. **2D「扁平」与 3D「毛绒」双模式角色的底层实现真相（回答用户 2.1 & 2.2 核心疑问）**：
   - 通过核查 `plush-draw.ts`、`plush-felt.ts`、`flat-draw.ts` 与 `packages/ui/src/assets/plush/` 确认：OpenBot **并非在手机端实时运行重型 3D 毛发渲染器**，而是采用**「共享运动学状态机 + 双渲染后端（2D 矢量身体 vs 预渲染无眼毛绒基底图 + 独立实时动态眼睛层）」**：
     - **底层统一状态与视线插值（`plush-felt.ts`）**：定义 `AvatarMood`（`idle`, `working`, `waiting`, `failed`, `responded`, `connecting`, `asleep`）单向映射到 `PlushState` 与 `Look`（`yaw`, `pitch`, `mix`, `spin`, `wander`, `blink`），通过 `easeOutQuint` 在 `REST_LOOK`、`THINK_LOOK`、`ASLEEP_LOOK` 之间平滑插值。
     - **扁平模式（`flat-draw.ts`）**：绘制 2D 矢量轮廓路径 `sample.bodyPath`，再用仿射矩阵绘制/镂空动态双瞳 `sample.eyes`。
     - **毛绒模式（`plush-draw.ts`）**：身体层加载预渲染的高清无眼毛绒静帧 WebP（`PlushArt.body`），按所选色相着色；**眼睛层（`padX`, `padY`, `dot` 及闭眼弧线 `CLOSED_EYE_BEND`）作为独立图层实时合成在毛绒身体上方**。因此切换 16 种眼睛表情、自然眨眼与视线转动在「毛绒」与「扁平」两模式下完全一致且零 3D 性能负担。
2. **触感反馈（`apps/mobile/src/shared/lib/haptics.ts`）**：
   - 封装 `selection`、`impact("light" | "medium" | "heavy" | "soft" | "rigid")`、`longPress`、`notification("success" | "warning" | "error")`，并由全局偏好开关 `useHapticsPreference`（对应设置页「触感反馈」开关）统一控制。
3. **服务器与部署模式（`docs/architecture/servers.md` & 截图 5/6「服务器」「账单：无套餐」）**：
   - 移动端本身不跑重型 Coding Agent，而是通过左侧「服务器」抽屉连接**用户自托管的桌面端 Host（免费，本地运行 Codex App Server `stdio` JSONL / Claude Agent SDK + SQLite）**，或连接付费官方托管服务器（Hosted Servers：Starter / Standard / Pro 套餐）。

## 2. 对本项目（Zbot / Bot OS V1.0）的原创适配方案

- **绝不复制受限代码**，但在我们自有的 `outputs/Zone/bots.js` 与 Blender 5.1 Cycles 毛绒资产上建立**原创双模渲染架构**：
  1. **保留并升级现有 3 款 Blender 5.1 Cycles 真实三维毛绒角色**（`小绒灵`、`绒毛煤球`、`绒毛小云`），通过生成无眼纯净毛绒基底（`*-fur.webp`）+ **独立实时 SVG 灵动眼睛层**，让 3D 毛绒角色真正具备自然随机眨眼、眼珠注视跟随、8 种可选眼睛表情（含 Zbot 招牌光学车灯环）与 8 态任务状态联动！
  2. **恢复历史「二维汽车车灯风格机器人」作为「扁平 / 光学 2D」模式的核心标志形态**，在创建/编辑助手页提供 **`风格：毛绒 3D | 扁平 2D`** 切换、**`形状`**（支持随机摇一摇 `🔀`）、**`眼睛`**（8 款神态）、**`颜色`**（24 色 + 自定义 `自` 取色器）。
