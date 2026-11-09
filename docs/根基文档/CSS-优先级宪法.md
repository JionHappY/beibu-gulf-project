# CSS 优先级宪法

> 版本：v1.0（2026-11-09 立）
> 定位：本项目 CSS 冲突解决的**唯一裁决规则**。任何"样式压不住"的场景，按本文决策树处理，不得临场发挥。
> 与审查体系关系：审查执行侧见 `docs/根基文档/审查体系专项/专项7-设计Token与样式一致性审查.md`（本文补其未覆盖的层叠/特异性维度）；门禁登记见 `docs/根基文档/审查体系专项/约定.md` 与 `.stylelintrc.json`。

---

## 0. 一句话

**优先级只能往两个方向升：覆盖变量 → 加一层父作用域。到顶了就回去改源头，不往 `!important` 走。**

---

## 1. 为什么要有这份文件（本项目实证）

2026-11-09 全仓清理前，`frontend/src` 共 **13 处 `!important`**。逐条解剖后，13 处的成因只有两类，且**一类都不属于"CSS 写坏了"**：

| 类别                      | 数量 | 位置                                                                                                                          | 真实成因                                                                                                                                                |
| ------------------------- | ---- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A · 完全多余              | 8    | `AppLayout.vue`（`profile-content`/`profile-login`/`profile-logged-in`）、`FloodAnalysisPage.vue`（4 处）、`BottomNavBar.vue` | 选择器特异度本来就是 `0,3,0`，已经压得住目标的 `0,2,0`。`!important` 是重构前的遗留                                                                     |
| B · 被内联 style 逼出来的 | 5    | `AppLayout.vue:442-448`（`report-content` 的 position/width/height/top/left）                                                 | 尺寸来自 `FloodAnalysisReportPanel.vue` 的 `contentStyle` computed，写成内联 `width/height/top/left`。内联权重等同 1000，**除了 `!important` 无路可走** |

类别 A 说明：`!important` 一旦写上去，就没有人再回来验证它是否还需要——因为它"看起来在工作"。
类别 B 说明：唯一真正需要 `!important` 的场景，**根因都不在 CSS，而在"JS 把值写进了 `style` 属性"**。

清理后 **全仓 `!important` 声明数为 0**，且类别 B 的 5 处也消失了——做法是把 `contentStyle` 从"输出内联属性"改成"输出内联 CSS 变量"（见 `FloodAnalysisReportPanel.vue` 的 `contentStyle` 与 `.report-content`，范式与 `GCSPanel.panelStyle` 同源）。变量不占权重，外层普通选择器直接覆盖即可。

**结论：`!important` 不是 CSS 技巧，是设计缺陷的症状。症状可以被清除，缺陷必须被规则挡住。**

---

## 2. 四条原则

### 原则 1 · 冲突只许在"变量"层解决

组件对外暴露视觉参数的唯一合法方式是 **CSS 变量**，不是类名。

- 正例：`GCSPanel.vue:115-133` 把定位输出为 `--GCS-panel-left/top/width/height`，`:175-183` 在 CSS 里消费。外部要改位置，覆盖变量即可，零权重。
- 正例：`FloodAnalysisReportPanel.vue` 的 `--GCS-report-content-*`。
- 反例：组件把尺寸写成 `:style="{ width: x + 'px' }"`。这堵墙只有 `!important` 能翻。

**判据**：若一个组件的尺寸/位置/配色需要被外部调整，它必须给出变量名；没给就是缺陷，补变量，不要在外面加 `!important`。

### 原则 2 · 单层特异性：所有选择器压到 `0,1,0` + `[data-v]`

目标态是每个组件的类选择器都只有一层：`.report-content[data-v-xxx]`（= `0,2,0`）。需要覆盖时，加**一层**祖先作用域即到 `0,3,0`，够用且可预测。

禁止：

- 叠加类名提权：`.panel.is-active.is-open.is-loading`
- `:not()` 堆砌提权：`:not(.a):not(.b)`
- 用标签+类混写提权：`div.panel > span.text`

这些手段**不可回收**：选择器写下去，后续任何人要覆盖都得再加一层，直到必须 `!important`。这是熵增，不是技术。

### 原则 3 · 顺序不是优先级手段

`<style scoped>` 的注入顺序取决于**模块加载顺序**，在路由懒加载下即 chunk 请求顺序——不是源码书写顺序，也不是路由表顺序。开发态与生产态可能不同。

因此：**"把规则写到更靠后的文件里"不构成任何保证**。这是本项目类别 A 的 8 处 `!important` 的心理来源——写的人曾以为后写的会赢，发现不稳定后加了 `!important`。

正确做法见原则 4。

### 原则 4 · 升级只走五级阶梯，到顶就回源头

见 §3 决策树。

---

## 3. 决策树：样式压不住时怎么办

按顺序走，**命中即停**，不许跳级：

```
① 目标是 CSS 变量能控制的值？
   （尺寸 / 位置 / 配色 / 圆角 / 阴影 / z-index / 动效时长）
   ├─ 是 → 覆盖变量：--GCS-xxx: value;
   │        权重 0（变量不参与级联竞争），成本最低，影响面最小
   └─ 否 ↓
② 目标是另一个组件的根元素或内部类？
   ├─ 该组件有 :deep 暴露的变量 → 回到 ①
   └─ 没有 ↓
③ 用父作用域 + :deep 提一层
   .page :deep(.target) { ... }
   特异度 0,3,0，已高于任何组件自身的 0,2,0
   └─ 生效 → 结束 ↓
④ 仍不生效 → 说明源头把值写进了内联 style
   回去改源组件：:style 输出 CSS 变量，CSS 里消费
   （范式：GCSPanel.panelStyle / FloodAnalysisReportPanel.contentStyle）
   └─ 改完回到 ③ 即可生效 ↓
⑤ 源头是第三方库 / 无法改的代码
   → 这是 !important 的唯一合法入口，走 §4 白名单登记
```

**不允许的分支**：任何情况下"再加一个类名试试"、"复制一份规则到后面的文件"、"先加 `!important` 回头再说"。

---

## 4. `!important` 的唯一合法场景与白名单

### 4.1 合法场景（只有一条）

覆盖**第三方库或无法修改的代码**产生的内联 `style` 属性。

除此之外全部禁止，包括：

- 压不动自己的组件（→ 走决策树 ④）
- 覆盖 Element Plus 的类（→ EP 有自己的 CSS 变量层，见 `assets/element-plus-overrides.css`，那里是 `--el-*` 映射，不需要 `!important`）
- 临时验证（→ 不要在提交里留，验证完删掉）

### 4.2 白名单登记表

**当前为空。** 新增必须在同一次提交里追加一行，且必须能被删掉修复后复现红（否则就是重复踩类别 B）。

| #   | file:line | 压的是什么 | 为什么必须 | 登记日期 | 撤销条件 |
| --- | --------- | ---------- | ---------- | -------- | -------- |
| —   | —         | —          | —          | —        | —        |

### 4.3 豁免的写法（行级，带理由）

```css
/* stylelint-disable-next-line declaration-no-important -- 覆盖 xxx 库内联 style，无变量出口；见 CSS-优先级宪法 §4.2 #1 */
min-width: 0 !important;
```

规则：

- 必须用 `stylelint-disable-next-line`，**不许**整块 `stylelint-disable`，**不许**改 `.stylelintrc.json` 关规则。
- 理由必须写在 `--` 之后，且指明白名单序号。
- 白名单表与代码注释**同一次提交**更新（对应 AGENTS.md 铁律 3「同族收全」）。

---

## 5. 门禁

`.stylelintrc.json`：

```json
"declaration-no-important": true
```

- 覆盖范围：`frontend/src/**/*.{css,vue}`（`npm run stylelint`）。
- 已进 `ci:local` 与 pre-commit（`package.json` 的 lint-staged 段）。
- **红样（2026-11-09 实测）**：在 `GCSPanel.vue` 临时把一条 `min-width` 加 `!important`，`npx stylelint` 输出：

  ```
  frontend/src/core/layout/components/GCSPanel.vue
    182:47  ×  Unexpected !important  declaration-no-important
  × 1 problem (1 error, 0 warnings)
  ```

  证明门禁能红（AGENTS.md §5.4「从未红过的门禁 = 不存在」）。

---

## 6. 反模式速查（本项目真实出现过）

| 反模式                                  | 为什么错                             | 正解                                                          |
| --------------------------------------- | ------------------------------------ | ------------------------------------------------------------- |
| `:style="{ width: cell * 3.8 + 'px' }"` | 内联权重 1000，外部只能 `!important` | 输出 `--GCS-xxx: 3.8cell`，CSS 里 `width: var(--GCS-xxx)`     |
| `.a.b.c.d { }` 提权                     | 不可回收，逼后人加第五层             | 加一层父作用域即可                                            |
| 把规则复制到"更靠后"的 style 块         | 注入顺序取决于 chunk 加载，不可控    | 用 `:deep` 提一层                                             |
| `!important` 压自己的组件               | 掩盖源头缺陷                         | 改源头                                                        |
| 注释写"必须 !important 才压得住"        | 注释会过期，代码不会                 | 注释写清**为什么此时不需要**                                  |
| 组件内 `--GCS-*` 定义局部变量           | 污染全局 token 命名空间              | 组件局部变量用小写或组件前缀，`--GCS-*` 只在 `style.css` 定义 |

---

## 7. 与本项目未来引入 `@layer` 的关系

当前**不使用** `@layer`：48 个 `<style scoped>` 全量迁移到分层模型中，视觉回归风险远大于收益，且现有五级阶梯已足够。

但本文规则与 `@layer` 兼容：若将来引入，层序建议为

```
@layer reset, token, base, component, business, override;
```

并在 `style.css` 顶部一次性声明（层序由**首次出现**决定，晚声明无效）。

**引入时必须注意的两条反直觉规则**（这也是当前不急着引入的理由）：

1. 未分层的样式**永远赢**过分层样式。所以必须一次性全量迁移，半迁移状态比现在更糟。
2. 层内 `!important` 的胜出方向与普通声明**相反**——越早的层里的 `!important` 越强。这与本文「禁止 `!important`」的策略同向，但会让人误判。

---

## 8. 交付前自查（改 CSS 时逐条过）

- [ ] 新增/修改的规则里没有 `!important`（`npm run stylelint` 绿）
- [ ] 若确实需要，白名单表已加行，且行内注释指明白名单序号
- [ ] 需要被外部调整的尺寸/配色，已从 `:style` 改成 CSS 变量
- [ ] 选择器没有超过"父作用域 + 一层 `:deep`"
- [ ] 注释解释的是**为什么**，不是**必须**（"必须 `!important`"这类话一律不写）
- [ ] 视觉验证：改动页面在桌面档与 <960px 控制台档各看一次（`console-body` 是两套布局）

---

## 附：本次清理的完整改动清单（2026-11-09）

| 文件                           | 改动                                                                                         | 性质                   |
| ------------------------------ | -------------------------------------------------------------------------------------------- | ---------------------- |
| `.stylelintrc.json`            | 新增 `declaration-no-important: true`                                                        | 门禁                   |
| `FloodAnalysisReportPanel.vue` | `contentStyle` 由内联属性改为 4 个 `--GCS-report-content-*` 变量；`.report-content` 消费变量 | 源头修复（消除类别 B） |
| `AppLayout.vue`                | 删 8 处 `!important`（report-content 5 + profile 3）；改写 2 处过期注释                      | 清冗余                 |
| `FloodAnalysisPage.vue`        | 删 4 处 `!important`；删除无覆盖对象的 `backdrop-filter: none`；合并重复的 `.GCS-panel` 规则 | 清冗余 + 清孤儿声明    |
| `BottomNavBar.vue`             | 删 1 处 `!important`                                                                         | 清冗余                 |
