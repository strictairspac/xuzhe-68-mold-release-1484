# 浅模工房·拔模方向校核

浅模工房的 3 位模型师从样件截面纸样确定脱模方向。旧做法只看最宽处，常漏掉偏心截面造成的单边倒扣，倒转抽拔时也难以逐层回看。造型员登记各道截面的轴向位置和左右缘，修模同事依据复核图定位返修段。

## 业务模块

1. 截面首页
2. 轮廓量点
3. 拔模校核
4. 修模交底

核心数据包括 量点截面、拔模方案、倒扣交底单。

## 浏览器计算

把截面按拔模方向排序，相邻截面的左缘不能向中心收回、右缘不能向中心收回，收回量超允许偏差记作倒扣。依左右缘扩张量和轴向距离计算最小侧壁角，并在剖面标示问题位置。

预置方案和演示资料由 `src/domain/` 提供。记录、演算快照和交接凭证存入当前站点的浏览器存储。每次演算保存输入名称、参数和结果，已有签发记录可随结果导出 JSON。首次打开时装载样例，刷新时保留浏览器状态。

## 使用方式

```sh
docker compose up -d --build --wait
```

访问 http://localhost:18852。可在命令前添加 `FRONTEND_PORT=其他端口`。容器运行生产版静态页面，NGINX 对前端路由做回落。结束使用后执行 `docker compose down`。

本地开发使用 Node.js 22.23.4。执行 `npm ci` 和 `npm run dev`，生产构建执行 `npm run build`。

语音跟读与测试使用 Node 内置测试运行器，执行 `npm test`（通过 `test/ts-loader.mjs` 解析无扩展名的 TypeScript 导入）。`npm run test:e2e` 用本机 Chromium 经 CDP 驱动真实页面，需先 `npm run dev`。

## 探针剖面跟读

「拔模校核」演算后，页面下方出现探针跟读面板，把倒扣交底变成师傅耳机里的逐句语音：

- 每句先报**哪侧**（左壁/右壁）、再报**哪段**（相邻截面段名与轴距、外扩量、侧壁角）。
- 探针在左壁划到凹口后整句开始播报；随后划到右壁倒扣段时，**右壁眼前风险插到待播队首**，不打断左壁还没念完的半句，左壁念完立刻播右壁。
- 探针来回扫同一凹口，**一个拔模方向内只报一遍**；师傅点名「重听」时才完整重播，且不重复登记已听完的凹口。
- **翻转拔模方向**（或换一份演算）后，旧方向的待播提示（含正在播的半句）全部作废，听到登记随新方向重新累计。
- 摘下耳机时当前半句暂停并回到队首，戴回后**从断点续播**而非从头重念；自然播完才登记，故障重试不重复登记。

队列逻辑在 `src/core/announcements.ts`，凹口拆解在 `src/core/notches.ts`，浏览器 Web Speech 发声与耳机设备监听在 `src/core/speech.ts`，均为不依赖 Vue 的纯 TypeScript，可被 `test/announcements.test.ts` 直接单测。

| 演示身份 | 录入记录 | 运行演算 | 签发 | 导出签发凭证 |
|---|---|---|---|---|
| 录入员 | 是 | 是 | 否 | 是 |
| 复核员 | 否 | 是 | 是 | 是 |
| 访客 | 否 | 否 | 否 | 否 |

这些身份用于离线演示流程和页面权限。同一浏览器站点上的人可通过页面切换身份，生产部署需要另行引入身份验证才能强制实施访问控制。

## 业务演练

1. 09:10 量取水纹压坯模内轮廓，按离模底高度登记。
2. 核对 18 mm 处左缘和右缘两张测量卡。
3. 按向顶口推出检查六道截面。
4. 试着反向抽拔，定位沿途的单侧卡口。
5. 切换高斜度口径复核弱斜面。
6. 签发带角度和轴距的交底给修模同事。

## 技术栈

Vue 3.5.47, Vue Router 5.6.1, Pinia 4.1.0, Element Plus 2.14.9, Vite 8.4.1, TypeScript 6.0.3, Node.js 22.23.4, Web Storage, NGINX, Docker Compose

## 目录结构

```text
src/                         浏览器端应用
  main.ts                    挂载 Vue、Pinia、路由和 Element Plus 组件
  Shell.vue                  全局导航与演示身份切换
  router.ts                  四个业务页面的路由与默认跳转
  store.ts                   Pinia 工作区状态与更新订阅
  library.ts                 Element Plus 按钮与状态标签封装
  library-components.d.ts    全局组件的模板类型声明
  domain/                    本项目的业务数据和计算
    records.ts               「轮廓量点」的录入字段与初始样例
    controls.ts              「拔模校核」的参数与对比方案
    analysis.ts              按拉拔方向检查轮廓横截面扩张和倒扣位置
  pages/                     路由页面
    Overview.vue             「截面首页」的示例图与当前进度
    Records.vue              「轮廓量点」的维护、检索和分组筛选
    Workbench.vue            「拔模校核」的参数调整、选样与复核结果
    Handoff.vue              「修模交底」的历史、签发与凭证下载
  components/                跨页面的界面组件
    FieldInput.vue           按字段类型显示数值、文本或选项输入
    MetricsStrip.vue         显示关键指标及读数口径
    PlotPanel.vue            把计算结果绘制成条形图或几何图
    ProbePanel.vue           探针剖面跟读：扫壁、排队、点名重听、摘戴耳机
    RecordEditor.vue         编辑记录与确认删除
    RecordTable.vue          显示业务明细并进入编辑
    ResultPanel.vue          组织计算结论、指标、图表与逐项发现
    ScenarioPicker.vue       切换业务预设
    SectionHead.vue          统一页面标题与操作区
  core/                      共享数据模型与本地工作流
    types.ts                 录入记录、计算结果、快照和身份类型
    workspace.ts             项目信息、路由路径、角色权限与数字显示
    state.ts                 协调记录更新、演算与交接签发
    storage.ts               站点隔离存储、样例装载与读写保护
    validation.ts            字段范围、选项和输入转换规则
    records.ts               记录查找、分组与选样
    exports.ts               创建和下载交接 JSON
    notches.ts               从演算结果逐段拆出左/右壁倒扣凹口并生成播报文案
    announcements.ts         探针语音队列：换侧插队、只报一遍、翻转作废、断点续播
    speech.ts                Web Speech 发声器与耳机插拔设备监听
  styles/                    界面样式
    base.css                 配色、字体、表单元素与通用样式
    layout.css               导航、页面栅格和响应式布局
    results.css              指标、分析图和复核结果的样式
brief.json                   场景信息、页面标题、主题色与演示流程
index.html                   Vite 应用入口文档
package.json                 运行脚本与锁定的直接依赖
package-lock.json            npm ci 使用的完整依赖锁
vite.config.ts               Vue 插件及生产构建配置
tsconfig.json                TypeScript 和 Vue 模板类型检查配置
Dockerfile                   Node.js 构建与 NGINX 静态发布
compose.yaml                 前端服务、监听端口与健康检查
nginx.conf                   静态资源缓存、健康检查和前端路由回落
.env.example                 前端端口 FRONTEND_PORT 的配置样例
```
