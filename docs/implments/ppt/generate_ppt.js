// 辰光 Agent 平台 — 商务风格项目介绍 PPT
// 主题色取自项目设计文档 docs/design/ui/ChenguangAgentDesign.md 品牌色
const PptxGenJS = require("pptxgenjs");
const path = require("path");
const fs = require("fs");
// 运行: cd docs/implments/ppt && npm install && node generate_ppt.js
// apply_theme.js 为本地副本(来自 pptx skill),从本目录 node_modules 解析 pptxgenjs/jszip
const { applyTheme } = require("./apply_theme.js");

const OUT = path.join(__dirname, "chenguang-agent-platform-intro.pptx");
const SHOT_AGENTS = "H:/Agent平台/code/chenguang-agent-platform-v4/docs/design/ui/rbac/screenshots/06_agents_admin.png";
const SHOT_ROLES = "H:/Agent平台/code/chenguang-agent-platform-v4/docs/design/ui/rbac/screenshots/04_roles.png";

// 品牌色（ChenguangAgentDesign.md）：深蓝灰 #2C3E50 / 暖金 #EFA47F / 薄荷绿 #1ABC9C
const THEME = {
  name: "Chenguang Business",
  headFontFace: "Calibri",
  bodyFontFace: "Calibri",
  colors: {
    dk1: "1E2A38", // 页面主文字（比品牌深蓝灰更深一档，保证对比）
    lt1: "FFFFFF",
    dk2: "2C3E50", // 品牌深蓝灰（区块底色、卡片）
    lt2: "EEF2F6", // 浅底卡片
    accent1: "2C3E50",
    accent2: "EFA47F", // 暖金
    accent3: "1ABC9C", // 薄荷绿
    accent4: "D7393B", // 余烬红（点缀）
    accent5: "CADCFC", // 冰蓝（辅助）
    accent6: "7F8C9A", // 灰蓝（次级文字）
    hlink: "1ABC9C",
    folHlink: "EFA47F",
  },
};

// 十六进制常量（pptxgenjs 的 hex-only 选项不接受 scheme color）
const C_NAVY = "2C3E50";
const C_DARK = "1E2A38";
const C_GOLD = "EFA47F";
const C_TEAL = "1ABC9C";
const C_RED = "D7393B";
const C_ICE = "CADCFC";
const C_GRAY = "7F8C9A";
const C_MUTE = "5A6B7D";
const C_CARD = "EEF2F6";
const C_LINE = "D9E1E8";

const pres = new PptxGenJS();
pres.company = "Chenguang Agent Platform";
pres.author = "Chenguang Team";
pres.subject = "辰光 Agent 平台项目介绍";
pres.title = "辰光 Agent 平台 — 项目介绍";
pres.layout = "LAYOUT_WIDE"; // 13.3" x 7.5"
pres.theme = { headFontFace: "Calibri", bodyFontFace: "Calibri" };
const C = pres.SchemeColor;

const W = 13.333;
const M = 0.5; // 页边距
const CW = W - 2 * M; // 内容宽

// ===== 布局（母版） =====
pres.defineSlideMaster({
  title: "TitleOnly",
  background: { color: C.lt1 },
  objects: [
    { text: { text: "", options: { x: M, y: 0.32, w: CW - 1.0, h: 0.55, fontFace: "+mj-lt", size: 26, bold: true, color: C.text1, align: "left", valign: "middle" } }, placeholder: { type: "title" } },
    { text: { text: "", options: { x: M, y: 0.95, w: CW - 1.0, h: 0.35, fontFace: "+mn-lt", size: 12, color: C.text2, align: "left" } }, placeholder: { type: "body" } },
  ],
  slideNumber: { x: W - 0.9, y: 7.08, w: 0.4, h: 0.28, fontFace: "+mn-lt", size: 10, color: "7F8C9A", align: "right" },
});

pres.defineSlideMaster({
  title: "TitleOnlyDark",
  background: { color: C_NAVY },
  objects: [
    { text: { text: "", options: { x: M, y: 0.32, w: CW - 1.0, h: 0.55, fontFace: "+mj-lt", size: 26, bold: true, color: "FFFFFF", align: "left", valign: "middle" } }, placeholder: { type: "title" } },
    { text: { text: "", options: { x: M, y: 0.95, w: CW - 1.0, h: 0.35, fontFace: "+mn-lt", size: 12, color: C_ICE, align: "left" } }, placeholder: { type: "body" } },
  ],
  slideNumber: { x: W - 0.9, y: 7.08, w: 0.4, h: 0.28, fontFace: "+mn-lt", size: 10, color: "9FB2C4", align: "right" },
});

// 通用小工具
function card(slide, x, y, w, h, fill) {
  slide.addShape(pres.shapes.ROUNDED_RECTANGLE, {
    x, y, w, h, rectRadius: 0.05,
    fill: { color: fill || C_CARD },
    shadow: { type: "outer", color: "1E2A38", blur: 8, offset: 2, angle: 90, opacity: 0.14 },
  });
}

function iconCircle(slide, x, y, d, color, glyph, glyphColor) {
  slide.addShape(pres.shapes.OVAL, { x, y, w: d, h: d, fill: { color }, shadow: { type: "outer", color: "1E2A38", blur: 6, offset: 2, angle: 90, opacity: 0.18 } });
  slide.addText(glyph, { x: x - 0.04, y: y - 0.04, w: d + 0.08, h: d + 0.08, align: "center", valign: "middle", fontSize: d * 26, bold: true, color: glyphColor || "FFFFFF", isTextBox: true, margin: 0 });
}

function sectionDivider(section, num, title, subtitle) {
  const s = pres.addSlide({ masterName: "TitleOnlyDark", sectionTitle: section });
  s.addText(String(num), { x: M, y: 1.5, w: 2.2, h: 1.6, fontSize: 96, bold: true, color: C_GOLD, align: "left", isTextBox: true, margin: 0 });
  s.addText(title, { x: M, y: 3.15, w: CW - 1.6, h: 0.9, fontSize: 40, bold: true, color: "FFFFFF", align: "left", isTextBox: true, margin: 0 });
  s.addText(subtitle, { x: M, y: 4.1, w: CW - 1.6, h: 0.5, fontSize: 15, color: C_ICE, align: "left", isTextBox: true, margin: 0 });
  s.addText("辰光 Agent 平台 · 项目介绍", { x: M, y: 5.05, w: 4, h: 0.3, fontSize: 11, color: "9FB2C4", align: "left", isTextBox: true, margin: 0 });
  return s;
}

function contentSlide(section, title, kicker) {
  const s = pres.addSlide({ masterName: "TitleOnly", sectionTitle: section });
  s.addText(title, { placeholder: "title" });
  s.addText(kicker || section, { placeholder: "body" });
  return s;
}

// 页脚
function footer(s) {
  s.addText("辰光 Agent 平台 · 企业级 AI Agent 管理平台", { x: M, y: 7.1, w: 5, h: 0.26, fontSize: 9, color: C_GRAY, align: "left", isTextBox: true, margin: 0 });
}

/* ============ 1 封面 ============ */
pres.addSection({ title: "总览" });
{
  const s = pres.addSlide({ masterName: "TitleOnlyDark" });
  s.addShape(pres.shapes.OVAL, { x: 11.6, y: -1.4, w: 3.4, h: 3.4, fill: { color: C_TEAL, transparency: 82 }, line: { color: C_TEAL, width: 0 } });
  s.addShape(pres.shapes.OVAL, { x: 11.0, y: 5.6, w: 2.6, h: 2.6, fill: { color: C_GOLD, transparency: 80 }, line: { color: C_GOLD, width: 0 } });
  s.addText("辰光 Agent 平台", { x: M, y: 2.35, w: CW, h: 0.95, fontSize: 48, bold: true, color: "FFFFFF", align: "left", isTextBox: true, margin: 0 });
  s.addText("企业级 AI Agent 管理平台 · 项目介绍", { x: M, y: 3.35, w: CW, h: 0.5, fontSize: 20, color: C_ICE, align: "left", isTextBox: true, margin: 0 });
  s.addShape(pres.shapes.RECTANGLE, { x: M, y: 4.05, w: 1.2, h: 0.06, fill: { color: C_GOLD }, line: { color: C_GOLD, width: 0 } });
  s.addText("Agent 全生命周期 · 知识库 RAG · Prompt 工程 · 模型与供应商 · 工具编排 · RBAC 权限控制", { x: M, y: 4.3, w: 9.5, h: 0.5, fontSize: 13, color: "B9C7D6", align: "left", isTextBox: true, margin: 0 });
  s.addText([
    { text: "技术底座  ", options: { bold: true, color: "FFFFFF", breakLine: false } },
    { text: "FastAPI · React 19 · SQLAlchemy 2.0 · MinIO", options: { color: "9FB2C4", breakLine: true } },
    { text: "版本 / 日期  ", options: { bold: true, color: "FFFFFF", breakLine: false } },
    { text: "V4 · 2026 年 12 月", options: { color: "9FB2C4" } },
  ], { x: M, y: 5.15, w: 7, h: 0.8, fontSize: 12, align: "left", isTextBox: true, margin: 0 });
  footer(s);
}

/* ============ 2 目录 ============ */
{
  const s = contentSlide("总览", "内容框架", "AGENDA");
  const items = [
    ["01", "项目简介", "定位 · 背景 · 核心卖点 · 基本业务流程"],
    ["02", "技术栈与架构", "选型决策 · 分层架构 · 数据服务层"],
    ["03", "项目创新点", "业务实现 · 技术实现"],
    ["04", "项目展望", "后续路线图 · 生态演进"],
  ];
  let y = 1.75;
  for (const [num, title, sub] of items) {
    card(s, M, y, CW, 1.06);
    s.addText(num, { x: M + 0.25, y: y + 0.18, w: 0.95, h: 0.7, fontSize: 30, bold: true, color: C_GOLD, align: "left", isTextBox: true, margin: 0 });
    s.addText(title, { x: M + 1.35, y: y + 0.16, w: 3.4, h: 0.7, fontSize: 20, bold: true, color: C.text1, align: "left", valign: "middle", isTextBox: true, margin: 0 });
    s.addText(sub, { x: M + 4.9, y: y + 0.16, w: CW - 5.4, h: 0.7, fontSize: 13, color: C_MUTE, align: "left", valign: "middle", isTextBox: true, margin: 0 });
    y += 1.28;
  }
  footer(s);
}

/* ============ 章节 1 分隔页 ============ */
pres.addSection({ title: "项目简介" });
sectionDivider("项目简介", "01", "项目简介", "定位 · 背景 · 核心卖点 · 基本业务流程");

/* ============ 4 平台定位 ============ */
{
  const s = contentSlide("项目简介", "平台定位：企业级 AI Agent 全生命周期管理平台", "PROJECT INTRODUCTION");
  s.addText("辰光 Agent 平台面向企业 AI 应用落地场景，把「建 Agent」的整条链路产品化：从模型接入、提示词、知识库到工具编排，再到发布、回滚与权限管控，一条流水线内完成。", {
    x: M, y: 1.35, w: CW, h: 0.75, fontSize: 13, color: C_MUTE, align: "left", isTextBox: true, margin: 0,
  });
  const caps = [
    [C_NAVY, "Agent 管理", "创建 · 编排 · 发布 · 回滚\n语义化版本快照", "A"],
    [C_TEAL, "知识库 RAG", "文档上传 · 自动分段\n检索策略 · 召回测试", "K"],
    [C_GOLD, "Prompt 工程", "变量定义 · 版本管理\n一键发布与回滚", "P"],
    [C_RED, "模型与供应商", "多供应商接入\n连接测试 · 默认模型", "M"],
  ];
  const x0 = M, gap = 0.3, w = (CW - 3 * gap) / 4;
  caps.forEach((c, i) => {
    const x = x0 + i * (w + gap);
    card(s, x, 2.4, w, 2.15);
    iconCircle(s, x + w / 2 - 0.3, 2.7, 0.6, c[0], c[3]);
    s.addText(c[1], { x: x + 0.1, y: 3.45, w: w - 0.2, h: 0.35, fontSize: 16, bold: true, color: C.text1, align: "center", isTextBox: true, margin: 0 });
    s.addText(c[2], { x: x + 0.15, y: 3.85, w: w - 0.3, h: 0.6, fontSize: 11, color: C_MUTE, align: "center", isTextBox: true, margin: 0 });
  });
  s.addText("前后端分离 · 本地免 Docker 开发（SQLite + fakeredis）· 可选 MySQL / Redis / MinIO 生产形态", { x: M, y: 4.85, w: CW, h: 0.4, fontSize: 12, color: C_MUTE, align: "left", isTextBox: true, margin: 0 });
  footer(s);
}

/* ============ 5 背景 ============ */
{
  const s = contentSlide("项目简介", "项目背景：AI 能力正在产品化，管理缺位是落地瓶颈", "BACKGROUND");
  const pains = [
    ["模型调用分散", "多供应商 API 各自为战，密钥散落，成本与可用性缺乏统一视图"],
    ["提示词失控", "Prompt 散落在代码与聊天记录里，无版本、无回滚、无法评审"],
    ["知识接入昂贵", "RAG 文档处理手工分段、检索质量无法度量，上线一个助手周期长"],
    ["权限裸奔", "平台化之后人人可删 Agent、可改用户，越权操作无拦截、无审计"],
  ];
  const x0 = M, gap = 0.3, w = (CW - 3 * gap) / 4;
  pains.forEach((p, i) => {
    const x = x0 + i * (w + gap);
    card(s, x, 1.55, w, 2.0);
    s.addText("痛点 " + String(i + 1).padStart(2, "0"), { x: x + 0.2, y: 1.75, w: w - 0.4, h: 0.3, fontSize: 11, bold: true, color: C_RED, align: "left", isTextBox: true, margin: 0 });
    s.addText(p[0], { x: x + 0.2, y: 2.1, w: w - 0.4, h: 0.4, fontSize: 15, bold: true, color: C.text1, align: "left", isTextBox: true, margin: 0 });
    s.addText(p[1], { x: x + 0.2, y: 2.55, w: w - 0.4, h: 0.85, fontSize: 11, color: C_MUTE, align: "left", isTextBox: true, margin: 0 });
  });
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: M, y: 3.95, w: CW, h: 1.15, rectRadius: 0.06, fill: { color: C_NAVY }, shadow: { type: "outer", color: "1E2A38", blur: 8, offset: 3, angle: 90, opacity: 0.25 } });
  s.addText([
    { text: "我们的回答：", options: { bold: true, color: C_GOLD, breakLine: false } },
    { text: "一个平台管住全链路 —— 模型接入、知识库、Prompt、工具、Agent 与权限，统一生命周期、统一控制台。", options: { color: "FFFFFF" } },
  ], { x: M + 0.35, y: 3.95, w: CW - 0.7, h: 1.15, fontSize: 15, align: "left", valign: "middle", isTextBox: true, margin: 0 });
  s.addText("目标用户：AI 应用研发 / 运营团队；演示账号：admin / operator / viewer 三视角", { x: M, y: 5.35, w: CW, h: 0.35, fontSize: 12, color: C_MUTE, align: "left", isTextBox: true, margin: 0 });
  footer(s);
}

/* ============ 6 卖点 ============ */
{
  const s = contentSlide("项目简介", "核心卖点：四个「统一」", "VALUE PROPOSITION");
  const sells = [
    [C_TEAL, "统一生命周期", "Agent 语义化版本（v1.0 → v2.3）快照发布、一键回滚；Prompt 与知识库同构的版本治理"],
    [C_NAVY, "统一模型接入", "供应商 / 模型两级目录 + 连接测试；多模型能力、上下文长度、价格一表可视"],
    [C_GOLD, "统一知识接入", "文档上传 MinIO 托管 → 自动分段 → 检索策略可调 → 召回测试闭环，RAG 全流程可度量"],
    [C_RED, "统一权限管控", "RBAC 三角色矩阵 + 60 条权限目录，72 条路由逐路挂权，前后端双层控制、实时生效"],
  ];
  let y = 1.45;
  sells.forEach((p) => {
    card(s, M, y, CW, 1.12);
    iconCircle(s, M + 0.25, y + 0.26, 0.6, p[0], "");
    s.addText(p[1], { x: M + 1.15, y: y + 0.12, w: 3.1, h: 0.88, fontSize: 16, bold: true, color: C.text1, align: "left", valign: "middle", isTextBox: true, margin: 0 });
    s.addText(p[2], { x: M + 4.3, y: y + 0.12, w: CW - 4.7, h: 0.88, fontSize: 12.5, color: C_MUTE, align: "left", valign: "middle", isTextBox: true, margin: 0 });
    y += 1.34;
  });
  s.addText("前后端双层控制：前端菜单 / 路由 / 按钮三级可见性 + 后端逐路由鉴权（默认拒绝），隐藏入口只是体验，安全靠后端兜底。", { x: M, y: 6.75, w: CW, h: 0.35, fontSize: 11, color: C_MUTE, align: "left", isTextBox: true, margin: 0 });
  footer(s);
}

/* ============ 7 业务流程图 ============ */
{
  const s = contentSlide("项目简介", "基本业务流程：从模型接入到 Agent 上线", "PROCESS FLOW");
  // 泳道
  const lanes = [
    ["管理层：管理员", 1.55],
    ["运营层：operator", 3.0],
    ["平台层：系统服务", 4.45],
  ];
  for (const [label, y] of lanes) {
    card(s, M, y, 1.35, 0.95, C_CARD);
    s.addText(label, { x: M + 0.05, y: y + 0.08, w: 1.25, h: 0.8, fontSize: 10.5, bold: true, color: C_NAVY, align: "center", valign: "middle", isTextBox: true, margin: 0 });
    s.addShape(pres.shapes.RECTANGLE, { x: M + 1.5, y: y + 0.46, w: CW - 1.5, h: 0.012, fill: { color: C_LINE }, line: { color: C_LINE, width: 0 } });
  }
  // 节点：[x, y, w, h, text, 底色, 文字色]
  function node(x, y, w, h, lines, fill, fg) {
    s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y, w, h, rectRadius: 0.05, fill: { color: fill }, shadow: { type: "outer", color: "1E2A38", blur: 5, offset: 2, angle: 90, opacity: 0.1 } });
    s.addText(Array.isArray(lines) ? lines.join("\n") : lines, { x: x + 0.05, y, w: w - 0.1, h, fontSize: 11, bold: true, color: fg || "FFFFFF", align: "center", valign: "middle", isTextBox: true, margin: 0 });
  }
  function arrow(x1, y1, x2, y2) {
    s.addShape(pres.shapes.LINE, { x: x1, y: y1, w: x2 - x1, h: y2 - y1, line: { color: C_GRAY, width: 1.5, endArrowType: "arrow" } });
  }
  // 管理层
  node(3.1, 1.65, 1.5, 0.75, ["配置供应商", "分配角色"], C_NAVY);
  node(5.15, 1.65, 1.5, 0.75, ["定义权限矩阵", "内置三角色"], C_NAVY);
  node(7.2, 1.65, 1.5, 0.75, ["审批发布", "回滚处置"], C_RED);
  // 运营层
  node(3.1, 3.1, 1.5, 0.75, ["接入模型", "连接测试"], C_TEAL);
  node(5.15, 3.1, 1.5, 0.75, ["建知识库", "分段 · 检索"], C_TEAL);
  node(7.2, 3.1, 1.5, 0.75, ["编排 Prompt", "挂载工具"], C_TEAL);
  node(9.25, 3.1, 1.5, 0.75, ["发布 Agent", "启停 · 版本"], C_TEAL);
  // 平台层
  node(3.1, 4.55, 1.5, 0.75, ["JWT 鉴权", "401 / 403"], C_CARD === "FFFFFF" ? C_GOLD : C_GOLD, "1E2A38");
  node(5.15, 4.55, 1.5, 0.75, ["权限实时判定", "角色→权限并集"], C_GOLD, "1E2A38");
  node(7.2, 4.55, 1.5, 0.75, ["MinIO 对象存储", "异步分段处理"], C_NAVY);
  node(9.25, 4.55, 1.5, 0.75, ["日志 · 统计", "审计告警（规划）"], C_NAVY);
  // 箭头
  arrow(4.6, 2.02, 5.15, 2.02);
  arrow(6.65, 2.02, 7.2, 2.02);
  arrow(4.6, 3.47, 5.15, 3.47);
  arrow(6.65, 3.47, 7.2, 3.47);
  arrow(8.7, 3.47, 9.25, 3.47);
  arrow(3.85, 2.4, 3.85, 3.1); // 管理层授权 → 运营接入
  arrow(7.95, 2.4, 7.95, 3.1);
  arrow(3.85, 3.85, 3.85, 4.55);
  arrow(5.9, 3.85, 5.9, 4.55);
  // 右侧说明
  s.addText([
    { text: "读侧", options: { bold: true, color: C_NAVY, breakLine: false } },
    { text: "：登录后 /auth/me 拉取角色与权限集，菜单 / 按钮按权限渲染", options: { color: C_MUTE, breakLine: true } },
    { text: "写侧", options: { bold: true, color: C_RED, breakLine: false } },
    { text: "：每个接口逐路由挂权限点，默认拒绝，越权返回 403 并指明缺失编码", options: { color: C_MUTE } },
  ], { x: 11.0, y: 3.1, w: 1.9, h: 1.9, fontSize: 10, align: "left", isTextBox: true, margin: 0 });
  s.addText("三层泳道：管理配置在上，业务运营居中，平台服务托底；任一操作先过「JWT 鉴权 → 权限判定」两关。", { x: M, y: 5.7, w: CW, h: 0.4, fontSize: 11.5, color: C_MUTE, align: "left", isTextBox: true, margin: 0 });
  footer(s);
}

/* ============ 8 章 2 分隔 ============ */
pres.addSection({ title: "技术栈与架构" });
sectionDivider("技术栈与架构", "02", "技术栈与架构选型", "选型决策 · 分层架构 · 数据服务层");

/* ============ 9 技术栈 ============ */
{
  const s = contentSlide("技术栈与架构", "技术栈：现代全栈 + 企业级组件", "TECH STACK");
  const cols = [
    ["后端", [
      "Python 3.13 + FastAPI（全异步 ASGI）",
      "SQLAlchemy 2.0 异步 ORM · Alembic 迁移",
      "本地 SQLite + fakeredis 免 Docker；生产可选 MySQL 8.4 / Redis / MinIO",
      "JWT（HS256, 30min）+ bcrypt + 图片验证码",
      "pytest + httpx 异步测试，72 条路由全量鉴权测试",
    ]],
    ["前端", [
      "React 19 + TypeScript 严格模式 + Vite 7",
      "React Router v7 · Shadcn / Radix · Tailwind v4",
      "服务层 Mock / 真实 API 一键切换（USE_MOCK）",
      "原生 fetch 封装：自动 token 注入、401 清跳、data 解包",
      "ESLint 扁平配置 + 严格 noUnused 检查",
    ]],
    ["集成与工具", [
      "MinIO 对象存储：知识库文档托管",
      "Loguru 日志 + 请求日志中间件",
      "Docker Compose 一键拉起完整基础设施",
      "Alembic + 幂等种子脚本（start.bat 一键启动）",
      "OpenAPI 规范文档（docs/openapi.json）",
    ]],
  ];
  const x0 = M, gap = 0.35, w = (CW - 2 * gap) / 3;
  cols.forEach((c, i) => {
    const x = x0 + i * (w + gap);
    card(s, x, 1.5, w, 4.7);
    s.addText(c[0], { x: x + 0.25, y: 1.7, w: w - 0.5, h: 0.4, fontSize: 17, bold: true, color: C_NAVY, align: "left", isTextBox: true, margin: 0 });
    s.addShape(pres.shapes.RECTANGLE, { x: x + 0.25, y: 2.14, w: 0.5, h: 0.045, fill: { color: i === 1 ? C_TEAL : i === 2 ? C_GOLD : C_NAVY }, line: { color: C_LINE, width: 0 } });
    s.addText(c[1].map((t, j) => ({ text: t, options: { bullet: true, breakLine: j < c[1].length - 1, paraSpaceAfter: 10 } })), { x: x + 0.25, y: 2.35, w: w - 0.5, h: 3.7, fontSize: 11.5, color: C_MUTE, align: "left", isTextBox: true, margin: 0, valign: "top" });
  });
  footer(s);
}

/* ============ 10 架构 ============ */
{
  const s = contentSlide("技术栈与架构", "架构选型：前后端分离 + 五件套分层", "ARCHITECTURE");
  // 左侧分层图
  const layers = [
    ["前端 React 19", "页面 · 布局 · 权限上下文 · 服务层（Mock/API 切换）", C_TEAL, 1.5],
    ["REST 网关", "/api/v1 前缀 · JWT Bearer · 401/403 真实状态码 · 默认拒绝", C_NAVY, 2.6],
    ["API 路由层", "11 个模块 router · Depends(require_permission) 逐路由挂权", C_NAVY, 3.7],
    ["Service 业务层", "校验 · ORM→Pydantic 转换 · 72 条路由挂权 67 项测试通过", C_GOLD, 4.8],
    ["Repository + ORM", "BaseRepository[T] 通用 CRUD/分页 · SQLAlchemy 2.0 异步", C_NAVY, 5.9],
    ["数据与存储", "SQLite/MySQL · fakeredis/Redis · MinIO · 缓存 5min 验证码", C_TEAL, 7.0],
  ];
  layers.forEach((l) => {
    s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: M, y: l[3], w: 6.6, h: 0.82, rectRadius: 0.05, fill: { color: l[2] }, shadow: { type: "outer", color: "1E2A38", blur: 4, offset: 1, angle: 90, opacity: 0.12 } });
    s.addText([
      { text: l[0] + "    ", options: { bold: true, color: "FFFFFF", fontSize: 13, breakLine: false } },
      { text: l[1], options: { color: "E8EEF4", fontSize: 10.5 } },
    ], { x: M + 0.2, y: l[3], w: 6.3, h: 0.82, align: "left", valign: "middle", isTextBox: true, margin: 0 });
  });
  // 右侧选型决策
  s.addText("关键决策", { x: 7.9, y: 1.5, w: 4.5, h: 0.4, fontSize: 16, bold: true, color: C.text1, align: "left", isTextBox: true, margin: 0 });
  const dec = [
    ["模块五件套", "model / schema / repository / service / api 固定分工，新模块照抄即可扩展"],
    ["本地免 Docker", "默认 SQLite + fakeredis，开发零依赖；docker-compose 保留生产形态"],
    ["鉴权集中式", "权限判定统一在 security 判定链（角色并集 + 通配展开），业务层零感知"],
    ["数据服务层", "前端 Mock/API 同接口切换，UI 开发与后端联调解耦、并行推进"],
  ];
  let y = 1.95;
  for (const d of dec) {
    card(s, 7.9, y, 4.93, 1.0, "FFFFFF");
    s.addText(d[0], { x: 8.15, y: y + 0.1, w: 4.5, h: 0.3, fontSize: 12.5, bold: true, color: C_NAVY, align: "left", isTextBox: true, margin: 0 });
    s.addText(d[1], { x: 8.15, y: y + 0.4, w: 4.5, h: 0.5, fontSize: 10.5, color: C_MUTE, align: "left", isTextBox: true, margin: 0 });
    y += 1.15;
  }
  footer(s);
}

/* ============ 11 章 3 分隔 ============ */
pres.addSection({ title: "项目创新点" });
sectionDivider("项目创新点", "03", "项目创新点", "业务实现 · 技术实现");

/* ============ 12 业务创新 ============ */
{
  const s = contentSlide("项目创新点", "业务实现：把「建 Agent」做成一条可治理的产品线", "BUSINESS INNOVATION");
  const items = [
    [C_NAVY, "生命周期产品化", "Agent 不是「一个配置」，而是可发布、可回滚、可追溯的版本体：语义化版本 + 配置快照（模型参数 / 提示词 / RAG / 工具），发布即快照，回滚即切版本"],
    [C_TEAL, "RAG 全流程闭环", "文档进 MinIO → 策略化自动分段 → 检索策略可调 → 召回测试量化，知识库从「能问答」进阶为「可度量、可运维」"],
    [C_GOLD, "三角色业务视角", "管理员 / 运营 / 只读三套演示视角开箱即用：operator 管业务不碰系统，viewer 全程观摩，权限即业务边界"],
    [C_RED, "权限即矩阵", "角色 × 权限点矩阵（9 模块 × 60 编码）成为组织分工的「可视化合同」，改矩阵必须改文档，可审计、可复述"],
  ];
  let y = 1.45;
  items.forEach((it, idx) => {
    card(s, M, y, 7.6, 1.2);
    s.addShape(pres.shapes.OVAL, { x: M + 0.28, y: y + 0.4, w: 0.42, h: 0.42, fill: { color: it[0] }, line: { color: it[0], width: 0 } });
    s.addText(String(idx + 1), { x: M + 0.28, y: y + 0.4, w: 0.42, h: 0.42, fontSize: 14, bold: true, color: "FFFFFF", align: "center", valign: "middle", isTextBox: true, margin: 0 });
    s.addText(it[1], { x: M + 0.95, y: y + 0.12, w: 6.4, h: 0.35, fontSize: 14, bold: true, color: C.text1, align: "left", isTextBox: true, margin: 0 });
    s.addText(it[2], { x: M + 0.95, y: y + 0.47, w: 6.4, h: 0.65, fontSize: 11, color: C_MUTE, align: "left", isTextBox: true, margin: 0 });
    y += 1.34;
  });
  // 右侧截图
  s.addImage({ path: SHOT_ROLES, x: 8.45, y: 1.45, w: 4.38, h: 2.47, rounding: false });
  s.addText("角色管理 · 权限矩阵（界面截图）", { x: 8.45, y: 3.97, w: 4.38, h: 0.3, fontSize: 10, color: C_GRAY, align: "center", isTextBox: true, margin: 0 });
  s.addText("内置 admin 角色「不可修改、不可删除」，自定义角色（如人事专员）显式勾选 3 项权限 —— 矩阵即制度。", { x: 8.45, y: 4.4, w: 4.38, h: 0.9, fontSize: 11, color: C_MUTE, align: "left", isTextBox: true, margin: 0 });
  s.addImage({ path: SHOT_AGENTS, x: 8.45, y: 5.05, w: 4.38, h: 1.43, rounding: false });
  s.addText("Agent 管理 · 运营视角（界面截图）", { x: 8.45, y: 6.5, w: 4.38, h: 0.3, fontSize: 10, color: C_GRAY, align: "center", isTextBox: true, margin: 0 });
  footer(s);
}

/* ============ 13 技术创新 ============ */
{
  const s = contentSlide("项目创新点", "技术实现：工程化的安全与工程效率", "TECHNICAL INNOVATION");
  const items = [
    [C_NAVY, "逐路由默认拒绝", "require_permission(code) 依赖工厂把权限声明写进路由定义本身——漏挂即穿透在设计上被测试一致性校验（A15）钉死，权限表与路由声明互为镜像"],
    [C_TEAL, "401/403 语义修复", "认证 / 授权失败改回真实 HTTP 状态码（业务异常维持 200+业务码），前端既有「401 清 token 跳登录」链路第一次真正生效，网关与监控可识别"],
    [C_GOLD, "权限实时查库 + 通配展开", "权限不入 JWT：每请求取角色并集、模块通配按原样匹配，授权调整下一请求即生效（验收 A10）；不落库展开，避免「扩权黑洞」"],
    [C_RED, "种子换血迁移", "Alembic 数据迁移完成 60 条权限目录换血，只动权限数据、保留全部业务演示数据；旧编码定向清理、自定义权限一律保留"],
  ];
  let y = 1.45;
  items.forEach((it, idx) => {
    card(s, M, y, 7.6, 1.2);
    s.addShape(pres.shapes.OVAL, { x: M + 0.28, y: y + 0.4, w: 0.42, h: 0.42, fill: { color: it[0] }, line: { color: it[0], width: 0 } });
    s.addText(String(idx + 1), { x: M + 0.28, y: y + 0.4, w: 0.42, h: 0.42, fontSize: 14, bold: true, color: "FFFFFF", align: "center", valign: "middle", isTextBox: true, margin: 0 });
    s.addText(it[1], { x: M + 0.95, y: y + 0.12, w: 6.4, h: 0.35, fontSize: 14, bold: true, color: C.text1, align: "left", isTextBox: true, margin: 0 });
    s.addText(it[2], { x: M + 0.95, y: y + 0.47, w: 6.4, h: 0.65, fontSize: 11, color: C_MUTE, align: "left", isTextBox: true, margin: 0 });
    y += 1.34;
  });
  card(s, 8.45, 1.45, 4.38, 2.5, C_NAVY);
  s.addText("67 项测试通过", { x: 8.7, y: 1.7, w: 3.9, h: 0.55, fontSize: 30, bold: true, color: C_GOLD, align: "left", isTextBox: true, margin: 0 });
  s.addText("RBAC 全量验收自动化：pytest + httpx AsyncClient，独立测试库 + 三角色登录 fixture，404 边界烟测确认「未实现接口不踢登录用户」（A14）。", { x: 8.7, y: 2.45, w: 3.9, h: 1.3, fontSize: 11, color: "D6E0EA", align: "left", isTextBox: true, margin: 0 });
  card(s, 8.45, 4.2, 4.38, 2.3, "FFFFFF");
  s.addText("14 份实施计划书", { x: 8.7, y: 4.42, w: 3.9, h: 0.5, fontSize: 22, bold: true, color: C_NAVY, align: "left", isTextBox: true, margin: 0 });
  s.addText("docs/design/plans 按批次（P1 测试脚手架 → P2 鉴权核心 → P3 种子 → P4 六业务模块并行 → P5 前端）编排，每份自含 TDD 任务清单与验收映射。", { x: 8.7, y: 5.0, w: 3.9, h: 1.3, fontSize: 11, color: C_MUTE, align: "left", isTextBox: true, margin: 0 });
  footer(s);
}

/* ============ 14 章 4 分隔 ============ */
pres.addSection({ title: "项目展望" });
sectionDivider("项目展望", "04", "项目展望", "后续路线图 · 生态演进");

/* ============ 15 展望 ============ */
{
  const s = contentSlide("项目展望", "下一步：从「受控」到「可观测、可计费、可多租户」", "ROADMAP");
  const items = [
    [C_TEAL, "可观测", "对话日志 / 数据统计 / 工作台三模块后端落地（conversation、analytics 权限编码已预留），Recharts 趋势图接入，调用链路与费用可视"],
    [C_GOLD, "可审计", "审计日志模块完整入库：登录与操作审计落库、/system/audit 可查；403 事件由写日志升级为事件流"],
    [C_NAVY, "可扩展", "API Key 机器身份（与用户 JWT 并行）、数据级权限（所有权 / 部门隔离）、多租户与组织架构树"],
    [C_RED, "可运营", "超级管理员授予 / 转移接口、登录失败锁定与密码策略、MFA 多因子；告警规则与系统配置页补齐后端"],
  ];
  const x0 = M, gap = 0.3, w = (CW - 3 * gap) / 4;
  items.forEach((it, i) => {
    const x = x0 + i * (w + gap);
    card(s, x, 1.55, w, 2.5);
    s.addText("V" + (i + 1) + " 路线", { x: x + 0.2, y: 1.72, w: w - 0.4, h: 0.3, fontSize: 10.5, bold: true, color: it[0], align: "left", isTextBox: true, margin: 0 });
    s.addText(it[1], { x: x + 0.2, y: 2.05, w: w - 0.4, h: 0.4, fontSize: 15, bold: true, color: C.text1, align: "left", isTextBox: true, margin: 0 });
    s.addText(it[2], { x: x + 0.2, y: 2.5, w: w - 0.4, h: 1.4, fontSize: 11, color: C_MUTE, align: "left", isTextBox: true, margin: 0, valign: "top" });
  });
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x: M, y: 4.4, w: CW, h: 1.5, rectRadius: 0.06, fill: { color: C_NAVY }, shadow: { type: "outer", color: "1E2A38", blur: 8, offset: 3, angle: 90, opacity: 0.22 } });
  s.addText([
    { text: "愿景  ", options: { bold: true, color: C_GOLD, fontSize: 16, breakLine: false } },
    { text: "让每一个企业 Agent 都有版本、有边界、有审计 —— 平台先于规模就位。", options: { color: "FFFFFF", fontSize: 16, breakLine: true } },
    { text: "本期 RBAC 已全量落地：72 条路由挂权、67 项测试通过、前端三视角可演示；后续版本沿「可观测 → 可审计 → 可扩展 → 可运营」递进。", options: { color: C_ICE, fontSize: 11.5 } },
  ], { x: M + 0.35, y: 4.55, w: CW - 0.7, h: 1.2, align: "left", valign: "middle", isTextBox: true, margin: 0 });
  footer(s);
}

/* ============ 16 尾页 ============ */
{
  const s = pres.addSlide({ masterName: "TitleOnlyDark" });
  s.addShape(pres.shapes.OVAL, { x: -1.2, y: 4.8, w: 3.2, h: 3.2, fill: { color: C_TEAL, transparency: 85 }, line: { color: C_TEAL, width: 0 } });
  s.addShape(pres.shapes.OVAL, { x: 11.8, y: -1.2, w: 3.0, h: 3.0, fill: { color: C_GOLD, transparency: 82 }, line: { color: C_GOLD, width: 0 } });
  s.addText("让 AI Agent 在组织里有序生长", { x: M, y: 2.9, w: CW, h: 0.8, fontSize: 36, bold: true, color: "FFFFFF", align: "center", isTextBox: true, margin: 0 });
  s.addShape(pres.shapes.RECTANGLE, { x: W / 2 - 0.5, y: 3.9, w: 1.0, h: 0.05, fill: { color: C_GOLD }, line: { color: C_GOLD, width: 0 } });
  s.addText("演示账号：admin / operator / viewer（密码 123456）   ·   一键启动：start.bat", { x: M, y: 4.2, w: CW, h: 0.4, fontSize: 13, color: C_ICE, align: "center", isTextBox: true, margin: 0 });
  s.addText("辰光 Agent 平台 · Chenguang Agent Platform · 2026", { x: M, y: 4.7, w: CW, h: 0.35, fontSize: 11, color: "9FB2C4", align: "center", isTextBox: true, margin: 0 });
}

pres.writeFile({ fileName: OUT }).then((f) => {
  applyTheme(f, THEME)
    .then(() => console.log("OK " + f))
    .catch((e) => { console.error("applyTheme failed: " + e.message); process.exit(1); });
});
