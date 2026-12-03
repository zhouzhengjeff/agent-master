/* ==========================================================================
   辰光 Agent 平台 · RBAC 深色原型共享脚本
   数据来源：docs/prd/PROJECT_PRD_V3.md §6/§7/§9（Mock，不落库）
   ========================================================================== */
(function () {
  'use strict';

  /* ---------- 权限点目录（PRD §7.2：51 显式 + 9 通配，共 60 条） ---------- */
  const MODULES = [
    { code: 'user',       name: '用户' },
    { code: 'role',       name: '角色' },
    { code: 'permission', name: '权限' },
    { code: 'provider',   name: '供应商' },
    { code: 'model',      name: '模型' },
    { code: 'prompt',     name: 'Prompt' },
    { code: 'knowledge',  name: '知识库' },
    { code: 'tool',       name: '工具' },
    { code: 'agent',      name: 'Agent' },
  ];

  const PERM_DEFS = [
    ['user', 'read', '查看用户列表与详情'],
    ['user', 'create', '新建用户'],
    ['user', 'update', '编辑用户资料'],
    ['user', 'delete', '删除用户'],
    ['user', 'reset', '重置用户密码', 'reserved'],
    ['user', 'assign_role', '为用户分配角色'],
    ['role', 'read', '查看角色列表与详情'],
    ['role', 'create', '新建角色'],
    ['role', 'update', '编辑角色'],
    ['role', 'delete', '删除角色'],
    ['role', 'assign_permission', '为角色配置权限'],
    ['permission', 'read', '查看权限点目录'],
    ['permission', 'create', '新建权限点'],
    ['permission', 'update', '编辑权限点'],
    ['permission', 'delete', '删除权限点'],
    ['provider', 'read', '查看供应商'],
    ['provider', 'create', '新建供应商'],
    ['provider', 'update', '编辑供应商'],
    ['provider', 'delete', '删除供应商'],
    ['provider', 'test', '供应商连接测试'],
    ['model', 'read', '查看模型'],
    ['model', 'create', '新建模型'],
    ['model', 'update', '编辑模型'],
    ['model', 'delete', '删除模型'],
    ['model', 'set_default', '设为默认模型', 'reserved'],
    ['prompt', 'read', '查看 Prompt 与版本'],
    ['prompt', 'create', '新建 Prompt'],
    ['prompt', 'update', '编辑 Prompt'],
    ['prompt', 'delete', '删除 Prompt'],
    ['prompt', 'publish', '发布 Prompt 版本'],
    ['prompt', 'rollback', '回滚 Prompt 版本'],
    ['prompt', 'test', 'Prompt 测试运行', 'reserved'],
    ['knowledge', 'read', '查看知识库、文档与分段'],
    ['knowledge', 'create', '新建知识库'],
    ['knowledge', 'update', '编辑知识库配置与分段'],
    ['knowledge', 'delete', '删除知识库'],
    ['knowledge', 'upload', '上传知识库文档'],
    ['knowledge', 'reindex', '重新索引 / 重试处理'],
    ['knowledge', 'retrieval_test', '知识库检索测试'],
    ['tool', 'read', '查看工具'],
    ['tool', 'create', '新建工具'],
    ['tool', 'update', '编辑与启停工具'],
    ['tool', 'delete', '删除工具'],
    ['tool', 'test', '工具测试'],
    ['agent', 'read', '查看 Agent 与版本'],
    ['agent', 'create', '新建 Agent'],
    ['agent', 'update', '编辑与启停 Agent'],
    ['agent', 'delete', '删除 Agent'],
    ['agent', 'publish', '发布 Agent 版本'],
    ['agent', 'rollback', '回滚 Agent 版本'],
    ['agent', 'test', 'Agent 测试对话', 'reserved'],
  ];

  const PERMISSIONS = [];
  MODULES.forEach(function (m) {
    PERMISSIONS.push({ code: m.code + ':*', name: m.name + ' · 全部权限', module: m.code, wildcard: true });
    PERM_DEFS.filter(function (d) { return d[0] === m.code; }).forEach(function (d) {
      PERMISSIONS.push({ code: d[0] + ':' + d[1], name: d[2], module: m.code, wildcard: false, reserved: d[3] === 'reserved' });
    });
  });

  /* ---------- 角色（PRD §6.1 / §7.4 存储形式） ---------- */
  function wildcards(codes) { return codes.map(function (c) { return c + ':*'; }); }
  function reads() { return MODULES.map(function (m) { return m.code + ':read'; }); }

  const ROLES = [
    { code: 'admin', name: '管理员', builtin: true, color: 'admin',
      perms: wildcards(MODULES.map(function (m) { return m.code; })),
      desc: '全部模块的通配权限，含系统管理', userCount: 1 },
    { code: 'operator', name: '运营人员', builtin: true, color: 'operator',
      perms: wildcards(['provider', 'model', 'prompt', 'knowledge', 'tool', 'agent']),
      desc: '六个业务模块的通配权限，无系统管理权限', userCount: 2 },
    { code: 'viewer', name: '只读访客', builtin: true, color: 'viewer',
      perms: reads(),
      desc: '全部模块的只读权限', userCount: 3 },
    { code: 'hr', name: '人事专员', builtin: false, color: 'hr',
      perms: ['user:read', 'user:create', 'user:update'],
      desc: '自定义角色：显式勾选用户模块部分权限', userCount: 1 },
  ];

  /* ---------- 演示账号与用户（Mock） ---------- */
  const DEMO_PASSWORD = '123456';
  const DEMO_ACCOUNTS = {
    admin:    { username: 'admin', name: '系统管理员', roleCodes: ['admin'], super: true },
    operator: { username: 'operator', name: '运营小王', roleCodes: ['operator'], super: false },
    viewer:   { username: 'viewer', name: '观摩只读', roleCodes: ['viewer'], super: false },
  };

  const USERS = [
    { id: 1, username: 'admin', name: '系统管理员', email: 'admin@chenguang.cn', roleCodes: ['admin'], superuser: true, status: '启用', lastLogin: '今天 09:12' },
    { id: 2, username: 'operator', name: '运营小王', email: 'wang@chenguang.cn', roleCodes: ['operator'], superuser: false, status: '启用', lastLogin: '今天 08:47' },
    { id: 3, username: 'viewer', name: '观摩只读', email: 'guest@chenguang.cn', roleCodes: ['viewer'], superuser: false, status: '启用', lastLogin: '昨天 17:20' },
    { id: 4, username: 'zhaolin', name: '赵琳', email: 'zhaolin@chenguang.cn', roleCodes: ['operator'], superuser: false, status: '启用', lastLogin: '昨天 15:03' },
    { id: 5, username: 'liufang', name: '刘芳', email: 'liufang@chenguang.cn', roleCodes: ['hr'], superuser: false, status: '启用', lastLogin: '11-26 10:31' },
    { id: 6, username: 'qianhui', name: '钱慧', email: 'qianhui@chenguang.cn', roleCodes: ['viewer'], superuser: false, status: '启用', lastLogin: '11-24 09:55' },
    { id: 7, username: 'new01', name: '新员工测试', email: 'new01@chenguang.cn', roleCodes: ['viewer'], superuser: false, status: '启用', lastLogin: '从未登录' },
  ];

  const AGENTS = [
    { name: '客服问答助手', model: 'gpt-4o', status: '运行中', version: 'v2.3', updated: '2026-11-30', desc: '多渠道客服自动应答，接入产品知识库' },
    { name: '会议纪要 Agent', model: 'qwen-max', status: '运行中', version: 'v1.4', updated: '2026-11-28', desc: '语音转写 + 摘要 + 行动项提取' },
    { name: '代码审查 Agent', model: 'claude-sonnet-5-5', status: '已停用', version: 'v1.0', updated: '2026-11-21', desc: 'MR 静态审查与安全风险提示' },
    { name: '营销文案 Agent', model: 'gpt-4o-mini', status: '运行中', version: 'v3.1', updated: '2026-11-19', desc: '按品牌语气生成投放文案' },
    { name: '知识库检索助手', model: 'bge-m3', status: '已停用', version: 'v1.2', updated: '2026-11-12', desc: 'RAG 检索问答，服务内部 Wiki' },
    { name: '数据报表 Agent', model: 'deepseek-chat', status: '运行中', version: 'v0.9', updated: '2026-11-08', desc: '自然语言查询经营指标（草稿）' },
  ];

  /* ---------- 会话 ---------- */
  var SESSION_KEY = 'cg_proto_user';

  function session() {
    try { return JSON.parse(localStorage.getItem(SESSION_KEY)); } catch (e) { return null; }
  }
  function roleByCode(code) {
    return ROLES.filter(function (r) { return r.code === code; })[0];
  }
  function loginAccount(acc) {
    var perms = [];
    acc.roleCodes.forEach(function (rc) {
      var r = roleByCode(rc);
      if (r) perms = perms.concat(r.perms);
    });
    var s = {
      username: acc.username, name: acc.name,
      roleCodes: acc.roleCodes.slice(), super: !!acc.super,
      perms: perms,
    };
    localStorage.setItem(SESSION_KEY, JSON.stringify(s));
    return s;
  }
  function logout() {
    localStorage.removeItem(SESSION_KEY);
    location.href = 'login.html';
  }

  /* 通配匹配（§19-5）：持有 agent:* 即满足任意 agent:x */
  function hasPerm(code) {
    var s = session();
    if (!s) return false;
    if (s.super) return true;
    return s.perms.indexOf(code) !== -1 || s.perms.indexOf(code.split(':')[0] + ':*') !== -1;
  }
  function canRead(module) { return hasPerm(module + ':read'); }

  /* ---------- 侧边栏导航（PRD §9.2 覆盖范围约定） ---------- */
  var NAV = [
    { label: '工作台', href: 'index.html', icon: 'grid' },
    { label: 'Agent 管理', href: 'agents.html', module: 'agent' },
    { label: '模型管理', href: null, module: 'model', proto: true },
    { label: 'Prompt 管理', href: null, module: 'prompt', proto: true },
    { label: '知识库管理', href: null, module: 'knowledge', proto: true },
    { label: '工具管理', href: null, module: 'tool', proto: true },
    { label: '对话日志', href: null, rbacFree: true, proto: true, note: '暂无后端' },
    { label: '数据统计', href: null, rbacFree: true, proto: true, note: '暂无后端' },
    { label: '系统管理', group: true, systemGroup: true },
    { label: '用户管理', href: 'users.html', module: 'user', sub: true },
    { label: '角色管理', href: 'roles.html', module: 'role', sub: true },
    { label: '权限管理', href: 'permissions.html', module: 'permission', sub: true },
    { label: 'API 密钥', href: null, rbacFree: true, proto: true, sub: true, inSystemGroup: true },
    { label: '审计日志', href: null, rbacFree: true, proto: true, sub: true, inSystemGroup: true },
    { label: '告警规则', href: null, rbacFree: true, proto: true, sub: true, inSystemGroup: true },
    { label: '系统配置', href: null, rbacFree: true, proto: true, sub: true, inSystemGroup: true },
  ];

  function navVisible(item, s) {
    if (item.group) {
      /* 系统管理组：按组内 RBAC 权限判定（§19-19），operator 整组隐藏 */
      return canRead('user') || canRead('role') || canRead('permission');
    }
    if (item.inSystemGroup) {
      return (canRead('user') || canRead('role') || canRead('permission'));
    }
    if (item.rbacFree) return true;
    if (item.module) return canRead(item.module);
    return true;
  }

  var ICONS = {
    grid: '<svg class="cg-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>',
    dot: '<svg class="cg-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="7"/></svg>',
  };

  function esc(str) {
    return String(str).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function roleChip(roleCode) {
    var r = roleByCode(roleCode);
    if (!r) return '';
    return '<span class="cg-chip cg-chip--' + r.color + '"><span class="cg-dot"></span>' + esc(r.name) + '</span>';
  }

  function renderShell(pageCfg) {
    var s = session();
    if (!s) { location.href = 'login.html'; return false; }

    var primaryRole = roleByCode(s.roleCodes[0]) || { name: s.roleCodes[0], color: 'custom' };

    /* 侧边栏 */
    var navHtml = '';
    NAV.forEach(function (item) {
      if (!navVisible(item, s)) return;
      if (item.group) { navHtml += '<div class="cg-nav-group">' + esc(item.label) + '</div>'; return; }
      var href = item.href || '#';
      var active = pageCfg.href === item.href;
      var cls = 'cg-nav-item' + (item.sub ? ' cg-nav-sub' : '') + (item.href ? '' : ' cg-nav-disabled');
      var attrs = item.href
        ? ' href="' + item.href + '"' + (active ? ' aria-current="page"' : '')
        : ' href="#" data-proto="1" title="原型未覆盖该页面（RBAC 行为与对应模块一致）"';
      var tag = item.proto ? '<span class="cg-tag-proto">' + (item.note || '原型未覆盖') + '</span>' : '';
      navHtml += '<a class="' + cls + '"' + attrs + '>' + ICONS.dot +
        '<span class="cg-label">' + esc(item.label) + '</span>' + tag + '</a>';
    });

    var sidebar = document.getElementById('cgSidebar');
    if (sidebar) {
      sidebar.innerHTML =
        '<div class="cg-brand"><em>辰光</em> Agent <small>平台</small></div>' +
        '<div class="cg-brand-mini">辰光</div>' +
        '<nav class="cg-nav" aria-label="主导航">' + navHtml + '</nav>' +
        '<div class="cg-sidebar-footer">RBAC 原型 · Mock 数据 · PRD V3</div>';
    }

    /* 顶栏 */
    var topbar = document.getElementById('cgTopbar');
    if (topbar) {
      var crumb = '<span class="cg-crumb"><b>工作台</b></span>';
      if (pageCfg.crumbs && pageCfg.crumbs.length) {
        crumb = '<span class="cg-crumb">' + pageCfg.crumbs.map(function (c, i) {
          return (i ? '<i>›</i>' : '') + (i === pageCfg.crumbs.length - 1 ? '<b>' + esc(c) + '</b>' : esc(c));
        }).join('') + '</span>';
      }
      topbar.innerHTML = crumb +
        '<div class="cg-viewer-chip cg-chip--' + primaryRole.color + '" id="cgUserChip" role="button" tabindex="0" aria-haspopup="true">' +
        '<span class="cg-dot"></span>' +
        '当前视角：' + esc(primaryRole.name) + '（' + esc(s.username) + '）' +
        '<div class="cg-menu" id="cgUserMenu">' +
        '<button type="button" data-act="logout">退出登录，切换视角</button>' +
        '</div></div>';
      var chip = document.getElementById('cgUserChip');
      var menu = document.getElementById('cgUserMenu');
      chip.addEventListener('click', function (e) {
        if (e.target.closest('button')) return;
        menu.classList.toggle('open');
      });
      menu.querySelector('[data-act="logout"]').addEventListener('click', logout);
      document.addEventListener('click', function (e) {
        if (!e.target.closest('#cgUserChip')) menu.classList.remove('open');
      });
    }

    /* 守卫：已登录但权限不足 → 内联 403（PRD §9.3） */
    if (pageCfg.perm && !hasPerm(pageCfg.perm)) {
      var main = document.getElementById('cgMain');
      var permLabel = pageCfg.crumbs ? pageCfg.crumbs[pageCfg.crumbs.length - 1] : '该页面';
      main.innerHTML =
        '<div class="cg-403">' +
        '<div class="cg-403-icon"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg></div>' +
        '<h2>无访问权限</h2>' +
        '<p>你的角色（' + esc(primaryRole.name) + '）没有权限访问「' + esc(permLabel) + '」。</p>' +
        '<p class="cg-403-fix">如需该权限，请联系管理员为你的角色授予 ' + esc(pageCfg.perm) + '。</p>' +
        '<a class="cg-btn cg-btn-primary" href="index.html">返回工作台</a>' +
        '</div>';
      main.querySelectorAll('script').forEach(function (el) { el.remove(); });
      return false;
    }
    return true;
  }

  /* ---------- 反馈组件 ---------- */
  function toast(msg, type) {
    var box = document.querySelector('.cg-toasts');
    if (!box) { box = document.createElement('div'); box.className = 'cg-toasts'; document.body.appendChild(box); }
    var el = document.createElement('div');
    el.className = 'cg-toast cg-toast--' + (type || 'ok');
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(function () {
      el.style.transition = 'opacity .3s';
      el.style.opacity = '0';
      setTimeout(function () { el.remove(); }, 320);
    }, 2600);
  }

  function openModal(innerHtml, opts) {
    opts = opts || {};
    var backdrop = document.createElement('div');
    backdrop.className = 'cg-backdrop' + (opts.drawer ? ' cg-drawer-side' : '');
    backdrop.innerHTML = '<div class="cg-modal' + (opts.drawer ? ' cg-drawer' : '') + '" role="dialog" aria-modal="true">' + innerHtml + '</div>';
    document.body.appendChild(backdrop);
    function close() { backdrop.remove(); }
    backdrop.addEventListener('click', function (e) { if (e.target === backdrop) close(); });
    backdrop.querySelectorAll('[data-close]').forEach(function (b) { b.addEventListener('click', close); });
    document.addEventListener('keydown', function handler(e) {
      if (e.key === 'Escape') { close(); document.removeEventListener('keydown', handler); }
    });
    return { el: backdrop, close: close };
  }

  /* ---------- 对外 API ---------- */
  window.CG = {
    MODULES: MODULES,
    PERMISSIONS: PERMISSIONS,
    ROLES: ROLES,
    USERS: USERS,
    AGENTS: AGENTS,
    DEMO_PASSWORD: DEMO_PASSWORD,
    session: session,
    loginAccount: loginAccount,
    logout: logout,
    hasPerm: hasPerm,
    canRead: canRead,
    roleByCode: roleByCode,
    roleChip: roleChip,
    esc: esc,
    toast: toast,
    openModal: openModal,

    /* 页面入口：先渲染外壳与守卫，通过后再执行页面初始化 */
    init: function (pageCfg, pageInit) {
      var ok = renderShell(pageCfg);
      if (ok && typeof pageInit === 'function') pageInit();
      /* 原型占位菜单：点击给出说明，不发生跳转 */
      document.querySelectorAll('.cg-nav [data-proto]').forEach(function (a) {
        a.addEventListener('click', function (e) {
          e.preventDefault();
          toast('原型未包含该页面；其 RBAC 行为与「' + a.textContent.trim().replace(/原型未覆盖|暂无后端/g, '') + '」所属模块一致');
        });
      });
    },
  };
})();
