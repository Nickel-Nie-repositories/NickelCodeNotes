# NickelCodeNotes

把 `.ncnote` 文件渲染成「侦探线索板」的 VS Code 扩展：一块可以无限平移缩放的平面，
上面散落着便签，便签之间可以用线连起来。

> 当前进度：**阶段 2 —— 文件格式 + 渲染 + 外观面板 + 相机**。
> 还没有拖动便签、编辑文本和连线。

## 画板交互

| 操作 | 效果 |
| --- | --- |
| 空白处按住左键拖动 | **框选**：选中所有与矩形相交的便签（实时更新） |
| 按住中键拖动 | **平移**画布（任意位置；中键的默认自动滚动已被屏蔽） |
| 滚轮 | 以光标为中心缩放（0.1× ~ 8×，指数步进，触控板捏合同样生效） |
| 抓便签的钉子 / 胶带拖动 | 移动便签；多选时**整组一起移动**。松手时**只提交一次**（一个撤销步），拖动途中不写文件 |
| 拖动裸图钉 | 移动这颗图钉；多选时同样整组移动 |
| 单击绳子 | 选中它（有一个透明的粗命中区，不用点得很准）；`Ctrl` 切换选中 |
| 框选 | 便签、图钉、绳子一起被选中 |
| 绳子右键 | 菜单：**删除**；多选时额外出现 **全部删除（N 项）** |
| 新建绳子 | 「绳子模式」：光标变成绳结；点第一个图钉作为起点后，一条半透明预览绳子跟着鼠标走，点第二个图钉固定。同一对图钉之间只留一条（新的覆盖旧的）。`Esc` / 右键 / 点空白取消 |
| 单击便签（含钉子） | 只选中它并浮到最上层，同时延迟 240ms 把它移到视口中心 |
| `Ctrl` / `Cmd` + 点击便签 | 把这张加入选择集，或从选择集移除（切换） |
| 悬停便签 | 显示一圈中性白光环；选中的便签是更亮的琥珀色光圈 |
| 点空白处（不拖动） | 取消选中 |
| 双击便签 | 打开编辑弹窗：全屏遮罩，点弹窗外关闭，`提交` / `重置` 两个按钮，`Esc` 也可关闭 |
| 双击标题栏 | 用同一个弹窗编辑整页标题；标题留空即隐藏标题栏 |
| 拖动时指针贴近视口边缘 | 朝那个方向持续平移，越靠边越快 |
| 空白处右键 | 菜单：**聚焦原点** / **新建便签**（新建后自动打开编辑弹窗）/ **新建图钉** / **新建绳子** |
| 裸图钉上右键 | 菜单：**删除**；多选时额外出现 **全部删除（N 项）** |
| 便签上右键 | 菜单：**编辑** / **删除**；多选时额外出现 **全部删除（N 张）** |
| 标题栏上右键 | 菜单：**编辑**（改标题与简介）/ **全局设置**（跳到 VS Code 设置里本扩展那一页） |
| 菜单打开时 | 点菜单外或按 `Esc` 关闭；第一次点击只关菜单，不会顺带平移 |

相机状态（`x` / `y` / `zoom`）只活在这个页面里：平移缩放是纯视图操作，不往扩展侧回传，
也不会写回 `.ncnote` 文件——文件里的 `camera` 只在打开时作为**初始视角**。

便签的抓取点是便签顶上那颗真实元素：图钉、活页环，或胶带。选了「无」时，顶部那条压暗的留白本身就是把手（透明，整条可拖）。
热区比视觉尺寸外扩 6px，所以缩放变小了也还点得中——每个选项都有抓取点，不存在「换了个外观就拖不动」的死角。

「文字下移」控制便签顶部留白的高度：走 CSS 变量 `--text-offset`，装饰和胶痕都落在这段留白里。
活页环的环孔是真的透出背景：纸面画在 `::before` 上，用遮罩在环心挖一个洞，所以看到的是画布网格而不是纸色。

画布背景分三层：**底色**（取色器）→ **纹理**（颗粒 / 纤维 / 斑驳 / 木纹 / 软木）→ **网格**。网格是一块 `gridSize × gridSize` 的 SVG 瓦片，线型用 `stroke-dasharray` 表达（实线 / 虚线 / 点线 / 点划线 / 双点划线，命名与办公软件一致）；
瓦片要跟着相机平移缩放，所以网格的 `background-size` / `background-position` 在每次相机变化时重算，
而纹理瓦片的周期（`textureSize`）与网格一样锚在世界坐标里：尺寸 = `textureSize × zoom`、原点 = 相机位移，
所以平移缩放时它跟着画面一起走，不像"贴在屏幕上的一层膜"。网格线的颜色按底色亮度自动选深线或浅线。
纹理尺寸会重新生成瓦片：颗粒用三层不同频率的噪声叠加（粗 / 中 / 细，频率互不成倍数），
木纹是顺纹带 + 大色斑 + 纤维，纤维的重复周期直接跟瓦片尺寸走。
纹理在屏幕上的尺寸夹在 24–200px，缩到很小或放到很大都不会糊成一片或铺满噪点。

标题栏贴在**视口**左上角（屏幕坐标 `0,0`，因为上下边框够厚，不需要留白），不在画布里：缩放、平移时它完全不动，像边缘 UI。
边框是四条 14px 的边条，**方框模式下四角做 45° 斜接**（`clip-path`），材料用平涂 + 每条边一条亮线/暗线，
所以看起来是"方框"而不是"四根柱子"；文字板收进 12px，用一圈切边（左上暗、右下亮）表现玻璃的厚度。

### 光照规范

所有投影与高光统一按这套来（对应 CSS 变量 `--light-*`）：

| 项 | 约定 |
| --- | --- |
| 主光 | 来自左上方，略朝向观察者 |
| 投影 | 一律向右下偏移，X:Y ≈ 1:1.5，越高越模糊越淡 |
| 凸起面 | 左上边缘亮、右下边缘暗 |
| 凹陷面 | 左上内壁暗、右下内壁亮 |
| 高光 / 暗部 | 白 0.28–0.5 / 黑 0.25–0.45 |

双击标题栏可以改标题与简介；简介存在文件的 `description` 字段里，鼠标悬停时从标题正下方弹出（位置固定）。
默认状态可以设为**收起**：整块牌子向上滑动、只留下面那条 14px 的边框，鼠标移上去再滑下来展开（纯 `transform` 过渡，跑在合成器上）。

编辑弹窗是页面内的普通 DOM（不随相机缩放）：全屏遮罩 + 居中卡片 + `<textarea>`。
单击与双击的分工是「延迟聚焦 + 自己维护的双击窗口」，**不依赖浏览器的 `dblclick`**——指针捕获会改变它的目标。

绳子画在一层 SVG 里，坐标就是世界坐标（`#ropes-layer` 只有 1px 视口，靠 `overflow: visible` 画出去），所以平移缩放跟着画面走。
两端必须挂在图钉上：`{ kind: "pin" }` 是裸图钉，`{ kind: "note" }` 是便签顶部那颗（胶带、活页环也当伪图钉用）。
麻绳不是一根圆柱：中心线按弧长切成小段、左右交替偏移成之字形再描边，奇偶段交替用主色和辅色，所以**边缘是波浪的**，看起来才像绳子。
下垂形状由「编织麻绳」这组设置决定：悬链线或抛物线、下垂程度（0 绷直）、以及用 `feTurbulence` + `feDisplacementMap` 做的毛边。
下垂的偏移方向恒为**竖直向下**，幅度按水平跨度缩放——所以水平绳子正常下垂、竖直绳子完全不垂，也不会在竖直附近出现左右方向跳变。
条带则是另一套：一层光滑薄带（主色）+ 两条窄边（**辅色**）+ 沿扭转摆动的高光；带宽沿长度变化，而且带身按扭转相位分段上色（正面提亮、侧棱压暗），看起来像被拧过一个角度。「扭转幅度」控制拧的程度：0 是平直的一条纯色带，越大收窄越深、明暗越强。
面板里「绳子（默认）」的示意图会**按当前样式画出真实绳形**（麻绳的双色之字形 / 条带的薄带与窄边 / 锁链的交替色椭圆环），颜色、粗细、下垂都跟随设置。
锁链是一串沿中心线排布的椭圆环，**主色与辅色交替**、相邻环一大一小并在环心处重叠，环会跟着绳子方向旋转，所以下垂看起来是环环相扣的。
拖动便签或图钉时，绳子会**实时跟着端点走**：渲染时建了「对象 id → 挂在它上面的绳子」索引，拖动中只重算受影响的几条，其余绳子不动。
打开「抖动」后，被拖动的绳子会先经过物理层：`spring` 用一个阻尼弹簧给整根绳子加惯性（被拽时抖两下），`chain` 把它切成 6–28 个质点做 Verlet + 距离约束（抖动沿绳子传）。物理只写画面不写文件，静止后自动退回解析曲线并停止 rAF 循环。
质点链的约束长度每帧按当前解析曲线的弧长重算，所以绳子缩短时是平滑收拢，不会因为"总长超过两端距离"而挤成折线。
重绘本身还做了 rAF 合并——`pointermove` 可能来自 1000Hz 的鼠标，但一帧只按最后的位置算一次；松手前会先把最后一次位置补上，保证提交的坐标不落后于指针。
保存走 `setText` 消息，空文本也会被保存（空便签是有意义的状态）。

## 试一下

1. 用 VS Code 打开本项目，按 `F5` 启动扩展开发宿主。
2. 在开发宿主里打开仓库中的示例文件：`examples/welcome.ncnote`，应看到 6 张便签散落在画布上。
3. 命令面板执行 **NickelCodeNotes: 打开画板外观面板**，切换图钉风格／位置／背景，画板会立刻跟着变。
4. 或者执行 **NickelCodeNotes: 新建画板**，会打开一个已填好示例内容的新画板。
5. 想直接改内容：右键该文件 → **重新打开方式…** → 文本编辑器，改完保存，画板会自动刷新。

## 外观设置

两个设置项注册在原生设置页，并且说明文字里带一个跳转链接：

| 设置项 | 可选值 | 默认 |
| --- | --- | --- |
| `nickelCodeNotes.note.paper` | `note` 便签 / `photo` 相纸 / `plastic` 塑料卡 / `binder` 活页纸 / `tear` 记事本页（普通便签用哪种纸） | `note` |
| `nickelCodeNotes.note.pin` | `none` 无 / `tape` 胶带 / `magnet` 白板磁铁 / `pin` 圆头图钉 / `thumbtack` 平头图钉 / `ring` 活页环 | `pin` |
| `nickelCodeNotes.table.paper` | 同上（表格便签用哪种纸） | `note` |
| `nickelCodeNotes.table.pin` | 同上（表格便签的图钉） | `pin` |
| `nickelCodeNotes.photo.paper` | 同上（图片便签用哪种纸） | `photo` |
| `nickelCodeNotes.photo.pin` | 同上（图片便签的图钉） | `tape` |
| `nickelCodeNotes.barePin.style` | `round` 圆头 / `thumbtack` 平头（裸图钉用） | `round` |
| `nickelCodeNotes.note.selection` / `.selectionColor` / `.selectionWidth` / `.selectionOffset` | 便签选中效果：样式（`ring` / `dash` / `brackets` / `pulse` / `march` / `sketch` / `scan` / `flow` / `focus`）/ 颜色 / 厚度 / 外圈距离 | `ring` / `#ffd666` / `2` / `2` |
| `nickelCodeNotes.rope.selection` / `.selectionColor` / `.selectionWidth` / `.selectionOffset` | 绳子选中效果：样式（`ring` / `pulse` / `scan` / `flow`）/ 颜色 / 厚度 / 外圈距离 | `ring` / `#ffd666` / `2` / `2` |
| `nickelCodeNotes.pin.selection` / `.selectionColor` / `.selectionWidth` / `.selectionOffset` | 裸图钉选中效果：样式（`ring` / `pulse`）/ 颜色 / 厚度 / 外圈距离 | `ring` / `#ffd666` / `2` / `2` |
| `nickelCodeNotes.rope.style` | `braid` 编织麻绳 / `ribbon` 条带 / `chain` 锁链（绳子默认） | `braid` |
| `nickelCodeNotes.rope.color` | 绳子主色调（取色器） | `#b98b5e` |
| `nickelCodeNotes.rope.accent` | 绳子辅色调（取色器） | `#7a5232` |
| `nickelCodeNotes.rope.width` | 2–20 世界单位（滑块） | `5` |
| `nickelCodeNotes.rope.physics` | `none` 无 / `spring` 阻尼弹簧 / `chain` 质点链（拖动时的抖动） | `spring` |
| `nickelCodeNotes.braid.curve` | `catenary` 悬链线 / `parabola` 抛物线（编织麻绳的下垂形状） | `catenary` |
| `nickelCodeNotes.braid.sag` | 0–100%（0 = 绷直） | `45` |
| `nickelCodeNotes.braid.rough` | 0–100%（feTurbulence 位移强度，0 = 光滑） | `35` |
| `nickelCodeNotes.braid.shadow` | `none` 无 / `soft` 有（偏移描边） | `soft` |
| `nickelCodeNotes.ribbon.curve` | `catenary` 悬链线 / `parabola` 抛物线（条带下垂形状） | `catenary` |
| `nickelCodeNotes.ribbon.sag` | 0–100%（0 = 绷直） | `45` |
| `nickelCodeNotes.ribbon.gloss` | 0–100%（边缘高光强度） | `45` |
| `nickelCodeNotes.ribbon.twist` | 0–100%（扭转幅度：0 平直，越大越收窄越明暗分明） | `45` |
| `nickelCodeNotes.ribbon.shadow` | `none` 无 / `soft` 有（偏移描边） | `soft` |
| `nickelCodeNotes.chain.curve` | `catenary` 悬链线 / `parabola` 抛物线（锁链下垂形状） | `catenary` |
| `nickelCodeNotes.chain.sag` | 0–100%（0 = 绷直） | `45` |
| `nickelCodeNotes.chain.shadow` | `none` 无 / `drop` 有（`feDropShadow` 按环轮廓） | `drop` |
| `nickelCodeNotes.cable.curve` / `.sag` / `.gloss` / `.shadow` | 线缆：下垂曲线 / 下垂程度 / 表面光泽 / 阴影 | `catenary` / `45` / `55` / `soft` |
| `nickelCodeNotes.twisted.curve` / `.sag` / `.pitch` / `.shadow` | 双绞线：下垂曲线 / 下垂程度 / 缠绕密度 / 阴影 | `catenary` / `45` / `55` / `soft` |
| `nickelCodeNotes.tape.curve` / `.sag` / `.gloss` / `.shadow` | 彩带：下垂曲线 / 下垂程度 / 金属光泽 / 阴影 | `catenary` / `45` / `55` / `soft` |
| `nickelCodeNotes.line.curve / .sag / .dash` | 简单线（单色）：下垂曲线 / 下垂程度 / 虚线疏密 | `catenary / 45 / 45` |
| `nickelCodeNotes.duo.curve / .sag / .period / .slant` | 双色线：下垂曲线 / 下垂程度 / 交替周期 / 分段倾斜 | `catenary / 45 / 45 / 0` |
| `nickelCodeNotes.<kind>.paper` | `note` 便签 / `photo` 相纸 / `plastic` 塑料卡 / `binder` 活页纸 / `tear` 记事本页（`<kind>` = `note` / `table` / `photo` / `todo`） | 普通、表格、待办 `note`，图片 `photo` |
| `nickelCodeNotes.<kind>.pin` | `none` / `tape` / `magnet` / `pin` / `thumbtack` / `ring` | 普通与表格 `pin`，图片 `tape` |
| `nickelCodeNotes.<kind>.pos` | `left` 左上 / `right` 右上 / `center` 居中 | `center` |
| `nickelCodeNotes.<kind>.shadow` | `off` 无 / `single` 单层 / `double` 双层 | `double` |
| `nickelCodeNotes.<kind>.rotation` | `none` 端正 / `slight` 轻微 / `strong` 明显 | `slight` |
| `nickelCodeNotes.<kind>.press` | `off` / `on`（底部压痕） | `on` |
| `nickelCodeNotes.<kind>.fontScheme` | `board` / `editor` / `serif` / `mono` | `board` |
| `nickelCodeNotes.note.textOffset` | 0–40 像素（滑块，三种便签共用） | `14` |
| `nickelCodeNotes.motion.level` | `low` 低 / `mid` 中 / `high` 高（便签拖拽动效；`high` 暂未实现，按 `mid` 处理） | `low` |
| `nickelCodeNotes.note.tableMaxWidth` | 240–960 世界单位（滑块） | `460` |
| `nickelCodeNotes.note.tableMaxHeight` | 160–800 世界单位（滑块） | `380` |
| `nickelCodeNotes.note.photoMaxWidth` | 240–720 世界单位（滑块，图片显示宽度上限） | `420` |
| `nickelCodeNotes.tag.length` | 40–160 世界单位（滑块，标签长度） | `88` |
| `nickelCodeNotes.tag.height` | 16–36 世界单位（滑块，标签厚度） | `22` |
| `nickelCodeNotes.tag.gap` | 0–8 世界单位（滑块，同边相邻标签的间隔） | `6` |
| `nickelCodeNotes.tag.alignLeft` | `left` / `center` / `right`（左侧标签的文字对齐） | `center` |
| `nickelCodeNotes.tag.alignRight` | `left` / `center` / `right`（右侧标签的文字对齐） | `center` |
| `nickelCodeNotes.tag.alignBottom` | `left` / `center` / `right`（下侧标签的文字对齐） | `center` |
| `nickelCodeNotes.tag.shape` | `round` 圆角 / `square` 直角 / `triangle` 三角尖形 / `swallowtail` 燕尾形 | `round` |
| `nickelCodeNotes.background.color` | 任意十六进制颜色（取色器） | `#23262d` |
| `nickelCodeNotes.background.texture` | `none` 无 / `grain` 颗粒 / `fiber` 纤维 / `speckle` 斑驳 / `wood` 木纹 / `cork` 软木 | `none` |
| `nickelCodeNotes.background.textureSize` | 16–256 像素（滑块） | `16` |
| `nickelCodeNotes.background.grid` | `none` 无 / `solid` 实线 / `dashed` 虚线 / `dotted` 点线 / `dashDot` 点划线 / `dashDotDot` 双点划线 | `dotted` |
| `nickelCodeNotes.background.gridSize` | 32–384 世界单位（滑块） | `32` |
| `nickelCodeNotes.background.gridWidth` | 1–6 世界单位（滑块，线的粗细） | `2` |
| `nickelCodeNotes.background.gridDepth` | 0–100%（滑块，线的深浅；0 几乎看不见） | `35` |
| `nickelCodeNotes.title.width` | 120–720 像素（滑块） | `320` |
| `nickelCodeNotes.title.align` | `left` 左对齐 / `center` 居中 | `center` |
| `nickelCodeNotes.title.size` | 10–40 像素（滑块） | `16` |
| `nickelCodeNotes.title.border` | `topBottom` 上下 / `box` 包围 / `none` 无 | `topBottom` |
| `nickelCodeNotes.title.color` | 任意十六进制颜色（取色器） | `#9aa0a6` |
| `nickelCodeNotes.title.material` | `metal` 金属 / `wood` 木纹 / `ceramic` 陶瓷 | `metal` |
| `nickelCodeNotes.title.opacity` | 0–100%（滑块） | `45` |
| `nickelCodeNotes.title.collapsed` | `expanded` 展开 / `collapsed` 收起（悬停展开） | `expanded` |

设置页里那句 **“在画板外观面板里选择…”** 是 markdown 的 `command:` 链接，点它会打开可视化面板。
（如果某个 VS Code 版本不渲染该链接，用命令面板里的同名命令即可。）

面板本身是一个 `WebviewPanel`（编辑器区域里的单例标签页）。内容按**设置小节**拆成卡片：
「便签」「背景」「标题」各一张，每张卡片里是**这一组自己的示意图 + 这一组的控件**，改哪组看哪组的图，不用上下翻。
卡片用 `repeat(auto-fit, minmax(340px, 1fr))` 排布——窗口宽时并排两三列，窄时自动落成一列，
这样标签页再宽也不会只剩中间一细条。

改动立刻写回 `settings.json` 的**用户设置**，并广播给所有已打开的画板。加设置项只是在数据里加一条，卡片会自动多一行。

### 背景纹理（PNG 素材）

`background.texture` 设为 `grain` 或 `speckle` 时，用的是 `media/textures/` 下的 PNG，而不是现场生成的 SVG：

| 纹理 | 文件 |
| --- | --- |
| `grain` | `media/textures/grain-256.png` |
| `speckle` | `media/textures/speckle-256.png` |
| `fiber` / `wood` / `cork` | 仍是 SVG 生成（没有对应 PNG） |

文件名登记在 `src/ncnote/appearance.ts` 的 `TEXTURE_ASSETS` 里，扩展侧通过 `webview.asWebviewUri` 把它变成页面能加载的地址——**纹理不进消息体**，所以素材多大都不会拖慢渲染消息。

要换成自己做的纹理，直接覆盖同名文件即可（不用改代码）。素材规格：

| 项 | 要求 |
| --- | --- |
| 格式 | PNG，8 位、**RGBA**（透明底） |
| 尺寸 | **正方形**，建议 256×256（与 `background.textureSize ≈ 256` 时接近 1:1，最锐利） |
| 无缝 | 必须能**四边无缝平铺**；纯随机点是天然无缝的，有结构的纹理要在生成工具里做 seamless |
| 颜色 | 只表达"深浅颗粒"：暗点用 `rgba(0,0,0,α)`，亮点用 `rgba(255,255,255,α)`，不要铺底色 |
| 密度 | 颗粒类建议 **8–18%** 像素不透明、α 在 30–90 之间；太高会变成灰雾 |

`node tools/make-textures.mjs` 会重新生成本仓库自带的两个素材（无依赖，确定性随机，每次结果一致）。替换素材后需要**重启扩展开发宿主**——webview 会缓存资源 URI。

### 便签里的 Markdown

便签正文按 **Markdown 子集**渲染，认这一套语法：

| 语法 | 效果 |
| --- | --- |
| `**粗**` / `*斜*` / `***都有***` | 加粗 / 斜体 / 两者 |
| `` `代码` `` | 等宽行内代码（内容不再解析） |
| `~~删除~~` | 删除线 |
| `# 标题`（1–6 级） | 标题 |
| `- 项` / `1. 项` | 无序 / 有序列表（单层，不处理嵌套） |
| `- [ ] 待办` / `- [x] 已完成` | 任务列表：方框可以直接点，点完写回文件里的 `[ ]` / `[x]` |
| `> 引用` | 引用块 |
| `---` | 分隔线 |
| `[文字](链接)` | 链接（只放行 http/https/mailto，点击交给系统打开） |
| `\| 表头 \|` + `\| --- \|` | 表格（支持 `:---` 左 / `---:` 右 / `:---:` 居中） |
| `$E=mc^2$` | 行内公式（LaTeX，MathJax 渲染成 SVG） |
| `$$ ... $$`（单行或独占一段） | 块级公式，居中、超宽横向滚动 |
| `\*` | 转义 |

两条刻意的方言差异：**单个换行就是换行**（CommonMark 会折叠成空格）；**`_` 不做强调**（避免和数学下标打架）。

不支持的写法原样显示成文本。渲染全程用 `createElement` / `createTextNode`，**不碰 `innerHTML`**，所以便签里写 `<script>` 也只是文字，不需要额外的消毒步骤。

### 数学公式

- 渲染引擎是 **MathJax 3（SVG 输出）**，库文件在 `media/mathjax/tex-svg.js`（约 2 MB，随扩展打包，不联网）；
- 选 SVG 是因为画板能放大到 8×，矢量不会糊，而且**不需要字体文件**（省掉 `font-src` 和字体加载时序）；
- 进程是「先占位、后升级」：渲染时只建一个带 `data-tex` 的占位节点，MathJax 就绪后再把 SVG 换进去；渲染结果按源码缓存，所以便签重渲染不会重复排版；
- `$5 和 $10` 这类金额不会被误判成公式（要求内容非空、两端不贴空格、结束 `$` 不紧跟数字）；`\$` 是字面美元符；行内代码里的 `$` 不解析；
- 表格里单元格的 `|` 在 `$...$` 内不会被切开；
- **预留了输入语法这一层**：`MATH_NORMALIZERS` 里 `latex` 是恒等转换，以后要支持 UnicodeMath，只需加一条 `unicodemath: (source) => unicodeMathToLatex(source)`，payload 里的 `math.input` 决定用哪一条；渲染管线和缓存都不用动。

任务框是普通的行内元素（`role="checkbox"`），点一下在页面上翻转，同时按「这张便签里的第几个任务」回到 Markdown 原文里把那对方括号改掉，再走一次普通的文本提交——所以撤销、保存、diff 全都按平常的路径走。

表格包在一层可横向滚动的容器里，宽表格不会撑破纸面。

### 图标

正文里可以写 `:name:` 插入行内图标，例如 `:pin:`、`:flag:`。

- **名字只能是纯字母**（`[A-Za-z]+`）——这条规则同时排除了时间（`10:30`）、网址（`https://…`）、普通行文冒号（`key: value`）和中文全角冒号；
- 只有**当前图标表里存在的名字**才会被替换，其余原样显示；
- 行内代码里的不解析（`` `:pin:` `` 原样保留）；
- 需要字面量时用 `\:pin:` 转义；
- 图标用 `currentColor` 描边/填充，跟随文字颜色；尺寸 `1em`，与文字基线对齐。

内置图标放在 **`media/icons/*.svg`**，文件名就是 `:name:` 里的 name（`pin.svg` → `:pin:`）。这个目录和 `media/` 下其他素材一样会随扩展打包，补图标只需要往里丢 `.svg` 文件（改完重启扩展开发宿主）。

读取时会做白名单化：只保留 `path/circle/rect/line/polyline/polygon` 与纯样式属性，脚本、事件、`style`、`class` 一律丢弃——放进去的图标不会带来可执行内容。

文件里还预留了顶层 `icons` 表，用来放**用户自定义图标**（以后做导入 UI 时写入），让单文件保持自包含：

```json
{
  "version": 1,
  "icons": {
    "warehouse": { "viewBox": "0 0 24 24", "parts": [{ "tag": "path", "attrs": { "d": "M3 21V8l9-5 9 5v13" } }] }
  },
  "notes": [{ "id": "n1", "x": 0, "y": 0, "w": 220, "color": "yellow", "text": "去 :warehouse: 看看" }]
}
```

同名时文件里的定义覆盖内置；表为空时不写进文件。

### 纸张与图钉

三种便签（普通 / 表格 / 图片）各自在外观面板里有**独立的一组**「纸张 + 图钉」：

| 纸张 | 样子 |
| --- | --- |
| `note` 便签 | 现在的方形便条 |
| `photo` 相纸 | 四周留白边框，图片嵌在框里；标题在左上、说明在右下 |
| `plastic` 塑料卡 | 半透明塑料片：圆角 10px、斜向高光、`backdrop-filter` 轻微磨砂 |
| `binder` 活页纸 | 左边一列**打穿**的孔（真正透出背景）+ 每孔往左一条撕缝，内容有横线 |
| `tear` 记事本页 | 左边一条略不齐的撕边 + 横线，没有孔 |

- 默认：普通便签 = 便签 + 圆头图钉；表格便签 = 便签 + 圆头图钉；**图片便签 = 相纸 + 胶带**；待办便签 = 便签 + 圆头图钉；
- 六种便签：普通、**待办**、**注释**（这两种外观与普通便签完全一样，只是各自单独占一组设置）、**着色器（实验性）**（正文是 GLSL，便签上渲成图）、表格、图片；右键「新建便签」是一个子菜单，六种都从这里建；
- 纸张决定纸面纹理与内容排布（`note--paper-*`），图钉决定顶部的装饰（`note--pin-*`），两者互不影响；
- 三种便签各有**独立的一组**：纸张、图钉、图钉位置、阴影、倾斜、压痕、字体；表格/图片的尺寸也各自归组，只有 `note.textOffset`（文字下移）三种共用；
- 活页纸的孔用**单层** `mask`（每 34px 一个径向渐变）挖穿纸面，撕缝画在 `::after` 上；记事本页的撕边用 `::before` 上的 `clip-path`。两者都只作用于纸面这一层，**图钉不会被裁掉**；

### 图片便签的大小

图片便签的编辑弹窗里有一个「图片大小」下拉：`x0.5 / x1 / x1.5 / x2 / x3`。`x1` 对应普通便签的宽度（220px），它是一个**上限**：图片本身更窄时便签跟着图片收窄，不会留一圈空白；高度始终按图片比例。不需要连续滑块，因为镜头本来就能缩放。

### 手绘

右下角的圆形按钮展开工具条，里面有四种笔和一块橡皮。色板（6 个默认色）来自全局设置「手绘 → 默认笔色 1–6」，外观面板里可以直接改：

| 工具 | 特征 | 层 |
| --- | --- | --- |
| 细笔 | 等宽、圆头、不透明 | 便签**下方**（写在板子上） |
| 记号笔 | 更粗的等宽笔 | 便签下方 |
| 钢笔 | 当前与细笔同参数（压感变宽待做） | 便签下方 |
| 荧光笔 | 半透明、平头、multiply | 便签**上方**，接触便签时绑定并跟随移动 |
| 橡皮 | 三档半径（8/16/28 世界像素），虚线圈光标，圈到即整条删除 | — |

- 选中工具后图标排到最左，右侧是粗细（三档示例圆）与颜色（六个预设 + 自定义），最右是「完成」；
- 退出：工具栏「完成」、`Esc`、右键；
- 笔模式下中键仍可平移镜头（不会退出工具），方便画到别处；
- 展开但还没选工具时，点板子任意位置会收起工具栏；
- 每条笔画是一次编辑，`Ctrl/Cmd+Z` 可撤销；
- 笔迹可以像便签一样被选中（点击/框选/Marquee、Ctrl+点击加减选），选中时带描边阴影，并显示一个虚线包围盒（方便点中很细的笔迹）；包围盒可以拖动、右键复制/删除，拖它等于拖动整组选中对象。荧光笔复制出去会转成世界坐标，粘贴后不再绑定原便签；
- 笔迹存在文件文本段的 `ink` 数组里（世界坐标、点用扁平数组），荧光笔绑定便签时坐标相对那张便签。

### 图例

图例是「这本笔记的自我协议」：把常用的记号画一次存进图例，之后点击卡片就能复制。

- 入口仍是左下角圆形按钮（与右下角手绘工具条对称）；面板固定在左上角、标题栏下方，向下展开（标题栏收起/展开时自动上移或下移）；卡片是缩小预览 + 名字，描述放在悬停提示里；
- 折叠状态写进文件（`legend.collapsed`），读者打开时保持作者选的状态；
- 制作：选中一个或多个对象 → 右键 → **加入图例** → 弹窗里确认预览、填名字和描述；
  - 多选时：图片便签的图片会被清空（图例里是空图片框）、两个端点不全在选区里的绳子会被丢掉；
  - 只选一条绳子时允许单独成为图例条目，只保留样式；
- 复制：普通卡片点击进入**图章模式**——鼠标处出现半透明的真实尺寸幽灵预览（带虚线包围框）跟着走，点画布落点放置，`Esc`/右键取消；只有一条绳子的卡片点击后直接进入**结绳模式**，带着它的样式；
- 卡片右键可以删除这条图例。

### 代码分析框架（开发中）

`src/ncnote/code/` 是"单行代码 → 符号引用列表"的框架。L0/L1 已实现；C/C++ 走全量递归下降（不再使用 L2 规则表），L2/L3 规则框架保留给其他语言/局部结构：

- `kinds.ts`：全局唯一的符号类型 / 引用类型词表（字符串，可扩展）；
- `types.ts`：Token、AnalyzedLineRef、LanguageAdapter 等契约；
- `engine.ts`：只做"按语言分发 + 结果收敛"，不做分词/过滤/分类；
- `languages/index.ts`：languageId → 适配器入口表；
- `languages/typescript.ts`：TS 的函数库式解析，**自己决定**是否分词、用哪套词法、怎么过滤注释、怎么判断不完整；
- `languages/c.ts`：C 的试水解析（函数/变量声明、struct/union/enum、typedef、#define、调用）；

通用工具（供语言调用，不强加）：

- `tokenize.ts`：可配置的单行 tokenizer + `CSTYLE_LEX`（C 系注释/字符串预设）+ `significantTokens`（过滤注释/字符串）；
- `utils.ts`：`lineIsIncomplete`、`filterDeclarations`、`normalizeRefs`、`classifyGenericCalls`，以及 token 相邻判断（`tokenMatches` / `nextMatches` / `prevMatches` / `nextToken` / `prevToken`）；
- `pattern.ts`：掩码/占位符工具（`maskSpans`、`matchMasked`、`originalSpanFor`），用于把嵌套片段换成 `<S>` 再做外层正则；
- `semantic.ts`：用 VS Code 语言服务补符号类型（定义 → 文档符号树 → kind，带缓存和数量上限）；调试命令走的就是语法 + 语义这条链路；
- `unit.ts`：通用的"找闭合"（括号/跨行字符串/块注释/续行，最多 60 行）；语言也可以用适配器的 `findUnit` 覆盖。
- `nodes.ts`：L1 平衡组树（`buildNodeTree`），把 token 变成 `TokenNode / GroupNode / ReducedNode`，括号配对只需做一次；
- `refs.ts`：统一的发射器（`RefSink`：call / declaration / type / read / write / argument / operand），规则通过 sink 写结果，不靠返回值穿层；
- `confidence.ts`：四档置信度（1.0 语义 / 0.9 L2 / 0.6 L3 / 0.3 兜底）；`merge.ts` 负责语义事实合并（语义记录 refType 留空，kind 覆盖结构记录）和同位置同 refType 的取高去重；
- `features.ts`：语言层能力表（`LanguageFeature` 只有 `id` + `appliesTo`），不含任何菜单文案或注册逻辑；功能统一返回 `CodeLocation[]`。
- `menuFeatures.ts`：provider 侧的菜单声明（`MENU_FEATURES`：菜单 label、需要的语言功能、符号级/语句级、是否反复展开），并在“符号存在 + 语言能提供该功能”时生成动作；多个菜单项可以复用同一个语言功能。
- `LanguageAdapter.featureHandlers` 提供功能 id → 实现；当前 C/C++ 只实现 `expandNext`，其余功能静默返回空。
- `languages/*.features.ts`：C / C++ / TS 各自只暴露能力 id：`references` / `internalReferences` / `tracePrevious` / `traceNext` / `expandNext`。
- `placement.ts`：`processDirection` / `inheritanceDirection` / `spacing` 来自设置；过程方向默认从左到右，生成下一步骤便签时放在锚点便签右侧，间距取设置值。
- 位置避让：向右时默认向下避让，右侧占位便签的父便签比自己的父便签更靠下时改向上；向下时向右避让。按候选整列/整行的已有便签取最外沿，不填空穴；webview 会把 DOM 实测便签矩形一起发给 provider。
- 便签分析完成时 provider 用菜单声明 + 当前语言能力生成动作并回传 webview；右键菜单按功能分组，组内列符号，语句级「展开下一步骤」单独一项。
- 执行菜单时 provider 负责反复调用语言功能、逐个算位置、写便签/幽灵箭头；语言层不负责递归展开或布局。
- 由「展开下一步骤」生成的便签会自动与来源便签之间写入一条幽灵箭头，这是幽灵箭头唯一的产生方式。
- 剪断/固化：点击幽灵箭头删除它并重算森林（树自动分裂）；固化还会在两端建裸图钉，用剪贴板里的箭头样式（没有则用默认箭头外观）放一条普通绳子。
- `ruleEngine.ts`：L3 文法引擎入口（旧 `analyzeNodes` 局部匹配器已移除）；`grammarTypes.ts` 提供 `choice / reference / sequence / repeat / expression` 等 GrammarPattern 与 AST 节点，`grammarParser.ts` 负责把静态规则编译成 `(nodes, index, ctx) -> { node, next }` 解析函数；index 直接透传，不使用独立 Cursor 对象。
- `pratt.ts`：通用 Pratt 内核（prefix / infix / postfix 表、左右结合、自定义 handler、`parseType` 钩子、`tryParsePostfix` 歧义回退）；不包含任何语言关键字。
- `languages/ts.expression.ts`：TS 自己的操作符优先级表与表达式解析器；成员、调用、索引、可选链、三元、赋值、`as`/`satisfies` 等由 TS 层提供 handler；`tryParsePostfix` 在 `<...>` 后确认调用结构时提交泛型调用。
- `languages/ts.types.ts`：TS 类型表达式 parser；条件/union/intersection/泛型实参/`keyof`/`typeof`/`infer`/`[]` 等；类型流中处理 `>>` 拆分，不修改全局 lexer。
- `ExpressionPattern`：`mode: 'full' | 'opaque'`、`minDetail`、`stop`；detail 不够时只 opaque 消费完整表达式区间，不静默跳过位置；detail 足够时调用语言传入的 Pratt 回调。语法层只产 AST，不写 refs。
- `split.ts`：一层拆分工具——`splitArgs`（组/节点按顶层逗号拆参数，保留嵌套组）、`splitOperandFromExpr`（按顶层运算符拆 operand，保留括号组，不做深递归，语言可再次调用）、`splitTopLevel` 通用拆分；
- `pending.ts`：待填符号表（`Map<string, PendingSymbol>`），支持加入（重复不重置）、标记 kind/refType、按插入顺序 pop、填一个删一个、判空；用 Map 而非 Set，因为每个符号还要带 `TokenNode`、阶段、已试规则等元数据。
- `scope.ts`：找外层作用域——`findEnclosingScopes(documentText, line)` 返回从外到内的 `class/struct/interface/method/function/block` 链（含函数头行、开括号行），`findNearestScope` 取最近一层；`hasFunctionScope` / `isContainerScope` 用于区分函数/方法、字段/局部变量。
- `local.ts`：L2 局部规则框架（`classifyLocally`）：收集每个标识符的邻域上下文（父组、兄弟 token、祖先组、组前符号、位置），用声明式条件表直接产出 refs（默认 0.9）；支持 `selfKind` / `selfIsDeclaration` / `groupOwnerKind` / `groupOwnerIsGroup` / `groupOwnerIsDeclaration` / `groupOwnerInnerKind` / `groupOwnerInnerKeyword`，语义信息由调用方通过 `resolveSymbol` 预先解析；给出覆盖率，`fullyCovered` 为 true 时可以只靠 L2 出结果、跳过 L3。
- `languages/c.declaration.ts`：C 的 L3 声明解析（类型说明符、typedef、struct/union/enum、多声明符、指针/数组/函数声明符、函数指针、参数、字段、位域；初始化器只跳过不分析）。
- `languages/c.preprocessor.ts`：C 预处理行分析（`#include` → import file、`#define` → macro；预处理不是符号中心的 L2，单列一层）。
- `languages/c.analyze.ts`：C 的唯一入口 `analyzeCLine`——词法 → 预处理 / 表达式 / 声明，全量递归下降；声明解析产出 declaration/type/field/constant/macro，表达式解析产出 call/argument/operand/access。
- `languages/c.expression.ts`：C 表达式 refs 识别（调用、参数、operand；成员访问的容器/接收者标 `access`，成员本身按 call/argument/write/read 标注，不计算优先级）。
- `languages/c.index.ts`：C 文件级声明索引（typedef/struct/enum/macro/function/variable），按 uri+version 缓存；声明解析用它回答“这个名字是什么类型”。
- `languages/cpp.lex.ts`：C++ 关键字表（C 关键字 + C++ 关键字），词法沿用 C 的注释/字符串规则。
- `languages/cpp.analyze.ts`：C++ 第一版解析——class/struct/union/enum/namespace/using、构造/析构、`template` 参数、class 头部只到 `{`；成员由后续行按作用域解析。
- `languages/cpp.declaration.ts`：C++ 声明归一化（constexpr → const、virtual/explicit/friend 去掉、引用 & → 指针、std:: 前缀去掉），再复用 C 的声明解析；不改 C 解析器。
- `projectIndex.ts`：项目级共享符号表（.c / .cpp 共用），按 uri 登记，查询时优先当前文件；C 文件索引整文件登记，C++ 逐行登记声明。
- `languages/cpp.ts`：C++ 适配器，语言 id `cpp`，已注册到入口表。
- `REF_KINDS` 新增 `argument`（作为实参传入）和 `operand`（参与运算），`read` 保留为通用读取。

加语言的步骤：新建语言模块（自己的关键字表、词法、解析函数）→ 在 `languages/index.ts` 加一行。适配器只需要实现 `analyzeLine(line, options) → { refs, incomplete }`。

调试：在 TypeScript 文件里把光标放到某行 → 编辑器右键「分析当前行（调试）」（或命令面板）→ 结果打印到 Output 面板的「NickelCodeNotes 代码分析」通道；不完整的行（`if (`、函数声明第一行等）会单独标注。

### 代码链接

便签可以指向一段源码，用来把"线索"和代码对应起来。

- 打开便签编辑窗 → 「编辑代码链接」→ 填 `文件:行号`（也支持 `文件:行号:列`，如 `src/model.ts:42:8`）；
- 路径不需要声明基准：跳转时依次当作「相对画板文件 → 相对项目根（多根工作区逐个试，支持 `文件夹名/...`）→ 绝对路径」解析，哪个能打开用哪个；
- 保存时插件会补全 `language`（按扩展名），并保留 `symbol` / `symbols` 两个空字段给后续分析器用；
- 有链接的便签，右键菜单多一项「转到源码」：打开文件、定位到行/列并临时高亮；打开方式由 `nickelCodeNotes.codeLink.openMode` 控制（`split` 旁分屏 / `tab` 当前窗口新标签页）；
- 文件不存在、行号越界、便签没有链接等情况会在画板上弹 toast，不会静默失败。

编辑器里也可以反向复制位置：右键 →「复制位置（路径:行号）」，把当前光标（或选区起点）写成可以直接粘进画板的路径；工作区内输出相对项目根的路径（多根带文件夹名），工作区外输出绝对路径。设置 `nickelCodeNotes.codeLink.includeColumn` 打开后会附带列号（`路径:行:列`）。

存储结构（文本段）：

```json
"codeLink": {
  "path": "src/model.ts",
  "line": 42,
  "column": 8,
  "language": "typescript",
  "symbol": "",
  "symbols": []
}
```

### 复制与粘贴

- `Ctrl/Cmd+C`：复制选中的便签、图钉与绳子（右键菜单里也有「复制」）；同时会把一段纯文本写进系统剪贴板，粘到外部软件不会空；
- `Ctrl/Cmd+V`：剪贴板里是图片 → 在鼠标位置**新建一张图片便签**接住（原图进二进制段、显示版用于渲染）；否则走内部粘贴，自动重编号并保持相对位置，绳子会重新连到粘贴出来的对象上；
- 复制的内容存在扩展侧，所以**可以在另一个 `.ncnote` 文件里粘贴**（同一个窗口内）；
- **跨窗口/跨机器**：复制时会往系统剪贴板的 `text/html` 段里塞一份带版本号的载荷（`<!--ncnote:v1:...-->`，Base64 + FNV 校验），别的窗口粘贴时从中还原。为了控制体积，跨窗口载荷只带**压缩后的显示版图片**，不带无损原图；载荷超过 8MB 时会丢掉图片、只留文字与结构（粘出来是空图片框）；
- `text/plain` 段只放一段人类可读的摘要，粘到记事本/聊天软件不会看到 JSON；
- 载荷被截断或校验不通过时会提示「无法解析」，不会插入半截内容；
- 只复制一条绳子时，粘贴会带着它的样式（种类/主辅色/粗细/端头）进入结绳模式，下一次结绳就用这套样式，`Esc` 取消；
- 如果复制之后又在外部软件里复制了别的东西，板子会交还系统剪贴板（不会粘出旧内容）。

### 新建箭头

外观面板里的「默认箭头」组决定新建箭头长什么样：绳子种类、主色、辅色、粗细、绳头、绳尾。空白处右键 →「新建箭头」，会在点击位置钉两根图钉、并挂一条按这组配置的绳子（带端头）。绳子本身的右键菜单里也有「编辑」，可以直接改这一条的样式。

### 编辑绳子

双击任意一条绳子会打开「编辑绳子」窗口：主色、辅色、类型（编织麻绳 / 条带 / 锁链 / 线缆 / 双绞线 / 彩带 / 七种简单线）、粗细。窗口里还有**绳头**、**绳尾**两个下拉，可以选 无 / 普通箭头 / 倒普通箭头 / 空心三角 / 实心三角 / 空心菱形 / 实心菱形。箭头尖端落在锚点上、朝绳内展开，画之前会把线身裁短一截，所以线头不会从空心箭头里穿出来；chevron 系列是折线描边，三角/菱形是闭合多边形（空心只描边、实心填主色）。数据层对应 `head` / `tail` 字段（取值为 `none` 时不写进文件）。

### 表格便签

空白处右键 →「新建表格便签」，会建一张内容为 Markdown 表格模板的便签。

和普通便签的区别在**尺寸**：普通便签宽度固定（`w` 字段），表格便签宽度由内容撑开（CSS `fit-content`），所以表格几列、内容多长，纸就多大。两个上限由设置控制：

- 超过 `note.tableMaxWidth` → 出现横向滚动条；
- 超过 `note.tableMaxHeight` → 出现纵向滚动条。

滚动条是细的、颜色跟随纸色（每种便签一条同色系深色条），不是系统默认的深色块。另外**表格便签不参与倾斜**：原生滚动条跟着便签旋转渲染时边缘会出现锯齿，所以这类便签保持水平。

表格便签可以带一行**标题**：双击打开编辑弹窗，最上面多一个「表格标题」输入框。标题渲染在滚动区**外面**，所以表格上下滚动时它一直钉在顶部（太长会省略成 `…`，避免撑宽便签）。文件里只有非空的标题才会写入 `title` 字段。

文件里的 `kind: "table"` 只在表格便签上出现，普通文本便签不写这个字段；`w` 对表格便签只作为兜底（绳索锚点会优先读元素的实际渲染宽度）。

### 图片便签

空白处右键 →「新建图片便签」，便签中间是一个**虚线方框 + 加号**，点它打开系统文件对话框选图（也可以在编辑弹窗里直接 `Ctrl+V` 粘贴图片）。

- 图片会先压到**长边 1200px**（有透明通道存 PNG，照片存 JPEG 0.85）再写进文件；
- 显示时**小图保持原尺寸，大图封顶** `note.photoMaxWidth`，也不会拉伸小图；
- 弹窗里可以填**标题**（图片上方）和**说明**（图片下方），字体固定、不解析 markdown；
- 数据存成 `image: { mime, width, height, data }`，`data` 是 base64（不带 `data:` 前缀，页面自己拼）。

`image.full` 是**预留**的原始清晰度版本：文件里如果存在它，镜头放大到 1.6 倍时会换成原图、缩回去再换回显示版本。目前导入流程不写 `full`——毕竟单文件 JSON 里放大图会让文本模型和解码内存都吃紧，等以后换二进制容器再启用。

### 附属标签

便签可以贴若干**短窄条**，分别贴在左、右、下三条边上（像索引贴）。

- **编辑**：双击便签 →「编辑标签」，进入同一个弹窗里的第二层视图（不是再叠一个弹窗）；
- **标签自己也是可点的对象**：单击聚焦（橙色描边，便签的选中会被清掉），双击弹出它自己的小弹窗——只有一个文本框加一个拾色器；
- 每一行是：**拖拽把手**（左侧，按住上下拖可以调整顺序）、文本框、**方位按钮**（左/下/右循环切换）、**颜色按钮**、删除；
- 最下面「+ 添加标签」加一行，空文字的行提交时自动丢掉；提交顺序就是列表里的顺序；
- 视觉上左右两边是**横条**（文字水平，从侧边探出），下边是**竖条**；长度固定，文字超出按设置的长度显示省略号；
- **下边竖条用真正的竖排**（`writing-mode: vertical-rl` + `text-orientation: mixed`）：中文保持正立、英文数字自动转 90°，比整体 `rotate` 一个角度更像竖标签；
- **字号跟随正文**（`calc(1em - 1px)`，比正文小一号），不可单独调整；
- 标签画在**纸面之下**（`z-index: -2`，纸面是 `-1`），所以探出去的部分露在外面、压在便签下的那一截被纸盖住，看起来像贴上去的；
- 被纸压住的那一侧会给文字留出 **7px** 内边距（左标签右留白、右标签左留白、下标签上留白），所以左/右对齐时文字也不会钻进纸底下；
- 三条边的文字对齐可以**分别配置**（`tag.alignLeft` / `tag.alignRight` / `tag.alignBottom`），形状可选圆角、直角、**三角尖形**、**燕尾形**（`tag.shape`）；
  - 尖头和燕尾只裁**远端**（探出便签的那一头）：左右标签在左右两侧、下标签在下端；靠便签的一端保持平口，这样看起来是"从纸下面伸出来的一截"；
  - 这两种形状用 `clip-path` 实现，文字会避让尖端 10px，不会被切掉；
  - 下边是竖排，所以 `left` / `right` 对应条子的**上端 / 下端**（映射成 CSS 的 `start` / `end`）；
- 尺寸与间距只由「标签」这组设置控制：长度、厚度、间隔（0–8px）。

**贴不下会怎样**：渲染时按便签的**实际尺寸**算每条边能放几个（左右看高度、下边看宽度），放不下的标签**只存不显示**——数据还在，把便签拉大或换到别的边就会重新出现。

数据是便签上的一个数组：

```json
"tags": [
  { "id": "t1", "text": "待查", "color": "#ffcc00", "side": "left" }
]
```

`side` 只能是 `left` / `right` / `bottom`，非法的会退回 `right`；颜色非法退回默认灰色；文字上限 40 字、每条便签最多 12 个。`kind`（固定 `"label"`）是预留字段，目前是默认值所以不写进文件。

标签在画板上的交互：**标签画在纸面之下**，所以只有探出来的那部分能点到；单击选中、双击编辑，点它不会拖动便签。

### 便签颜色

便签的编辑弹窗里有一个**拾色器**，可以给这张纸单独挑一个颜色。挑的颜色写在便签的 `tint` 字段上（`#rrggbb`），渲染时以 CSS 变量 `--note-tint` 覆盖预设色：

```json
{ "id": "n1", "x": 0, "y": 0, "w": 220, "color": "yellow", "tint": "#e8f0ff", "text": "…" }
```

选回预设色时 `tint` 会被清掉，文件回到「只有 `color` 预设」的状态。

## 文件格式

`.ncnote` 是一个「文本段 + 二进制段」的容器（v1，见 `src/ncnote/container.ts`）：

```
偏移  内容
0     magic  8 字节  N C N O T E 0x00 0x01
8     jsonLen   uint32 LE
12    binLen    uint32 LE
16    binCrc    uint32 LE（二进制段的 CRC32）
20    flags     uint32 LE（保留，固定 0）
24    json      UTF-8 画板数据（文本段）
24+jsonLen  binary  图片字节依次排列（二进制段）
```

文本段就是原来的画板 JSON，只是图片改成对二进制段的引用；一张图片便签同时带**显示版**（压缩）和**原图**（无损）：

```json
{
  "image": {
    "mime": "image/webp",
    "width": 640,
    "height": 480,
    "scale": 2,
    "offset": 0,
    "length": 123456,
    "full": { "mime": "image/png", "width": 2400, "height": 1600, "offset": 123456, "length": 456789 }
  }
}
```

- 平铺/普通缩放下用显示版（压缩，帧率高）；镜头放大到 `1.6` 倍以上会自动换成原图；
- `scale` 是便签显示宽度相对普通便签的倍数（`x1` = 220px 宽，按比例定高），在图片便签的编辑弹窗里选；
- 二进制段按**内容哈希去重**：复制多张一样的图，文件里只存一份（文本段里是多个引用）。

- 图片不再 base64 存在 JSON 里：省 1/3 体积，解析时也不用解码大字符串；
- 引用是「偏移 + 长度」，读写都是 O(1)；
- 文本段仍是普通 JSON：可以人眼查看、出问题时能用脚本处理；
- 读到不带 magic 的旧版纯 JSON 文件会照常解析，**首次保存时自动升级成容器**，不需要迁移命令。

### 保存与撤销

- 编辑（拖动、改文字、加绳子…）只改内存并触发脏标记，**不会立刻写盘**；
- `Ctrl/Cmd+S` 或 VS Code 的自动保存触发 `saveCustomDocument`，这时才编码容器并写文件；
- 撤销/重做由编辑器的撤销栈提供（`Ctrl/Cmd+Z` / `Ctrl/Cmd+Shift+Z`），每次编辑是一步；
- 关闭未保存的画板会走 VS Code 的常规「是否保存」提示。

## 实现要点

| 关注点 | 选择 | 原因 |
| --- | --- | --- |
| 编辑器类型 | `CustomEditorProvider`（自定义文档，二进制容器） | 文件是「文本段 + 二进制段」，编辑器自己维护内容、脏标记与撤销栈 |
| 渲染方式 | DOM 便签 + 一层 CSS 变换 | 文字排版、输入法、命中检测都由浏览器负责 |
| 数据所有权 | 扩展侧解析校验，页面只渲染 | 页面不理解格式，换渲染方式不动协议 |
| 通信 | `postMessage` + `ready` 握手 | 页面加载完成前发的消息会丢 |
| 样式隔离 | 画板用 `ncnote.css`，面板用 `appearance.css`，互不引用 | 面板的示例图以后可能和真实便签长得不一样，不该互相牵制 |

坐标系约定：`screen = world * zoom + camera`，`transform-origin: 0 0`。
平移缩放时**只改世界容器的一个 `transform`**，便签位置和层级一概不动。

## 目录结构

```text
NickelCodeNotes/
├─ .vscode/                 # F5 调试与任务配置
├─ docs/
│  └─ ncnote-format.md      # 文件格式规范
├─ examples/
│  └─ welcome.ncnote        # 示例画板（由 sample.ts 生成，勿手改）
├─ media/
│  ├─ ncnote.js/.css        # 画板页面：布局、便签纸片、图钉
│  ├─ appearance.js/.css    # 外观面板页面：示例图 + 下拉框（独立样式）
│  └─ icon*.png             # 占位图标
├─ src/
│  ├─ extension.ts          # 入口：注册编辑器 + 两个命令
│  ├─ ncnote/
│  │  ├─ format.ts          # 解析/校验/默认值（不依赖 vscode，可单测）
│  │  ├─ appearance.ts      # 外观设置的唯一事实来源（键名、选项、默认值）
│  │  ├─ editorProvider.ts  # CustomTextEditorProvider
│  │  ├─ appearancePanel.ts # 外观面板（WebviewPanel，单例）
│  │  ├─ webview.ts         # HTML 外壳：CSP / nonce / asWebviewUri
│  │  └─ sample.ts          # 新建画板时的示例内容
│  └─ test/
│     ├─ format.test.ts     # 解析逻辑单测
│     └─ extension.test.ts  # 激活、命令、清单、外观常量
├─ dist/                    # esbuild 产物（不提交）
└─ out/                     # tsc 产物，仅供测试（不提交）
```

## 常用脚本

| 命令 | 作用 |
| --- | --- |
| `npm run compile` | 类型检查 + 打包到 `dist/` |
| `npm run watch` | 监听源码变化持续打包（改完在开发宿主里 `Ctrl+R`） |
| `npm test` | 在真实扩展宿主中运行测试（首次会下载 VS Code） |
| `npm run vsix` | 打包成 `.vsix` |

## 后续阶段

1. ~~**阶段 2**：相机 —— 拖动平移、滚轮缩放、缩放到光标~~（已完成）
2. **阶段 3**：拖动便签并把坐标写回文件（注意撤销粒度：`pointerup` 时提交一次编辑）。
3. **阶段 4**：连线（锚点 + 贝塞尔/正交走线）。
4. **阶段 5**：编辑文本、增删便签、多选。

## License

[MIT](LICENSE)
