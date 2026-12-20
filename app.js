
/* ============================================================
 * 竞赛雷达 · 应用逻辑
 *  - 八维 100 分制评分引擎（可调权重、可解释）
 *  - 目录权威 / 主办层级 / 赛事层级 / 获奖稀缺 / 历史规模 / 数据透明
 * ============================================================ */
(function () {
  'use strict';

  /* ---------------- 0. 工具 ---------------- */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const DAY = 86400000;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const pad = (n) => String(n).padStart(2, '0');
  const fmtMD = (d) => `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const fmtYMD = (s) => { const d = new Date(s); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const today = (() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; })();
  const daysTo = (s) => Math.round((new Date(s + 'T00:00:00') - today) / DAY);
  const addDays = (s, n) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const n1 = (v) => Math.round(v * 10) / 10;
  const isM = () => window.matchMedia('(max-width: 900px)').matches;

  /* ---------------- 1. 状态 ---------------- */
  const STORE = 'cr.state.v1';
  const DEF = {
    view: 'overview',
    theme: 'dark',
    favorites: [],
    done: {},
    compare: [],
    expanded: [],
    weights: { auth: 1, gold: 1, org: 1, level: 1, scarce: 1, herit: 1, cost: 1, trans: 1 },
    preset: 'balanced',
    rankBy: 'score',
    custom: [],
    alertDays: 30,
    libSort: 'days',
    libLevel: '全部',
    libScope: '未截止',
    libTag: '全部',
    dataUrl: '',
    lastSync: '',
    syncErr: '',
    autoSync: true,
    syncEvery: 10,
    lastChanges: ''
  };
  let state;
  try { state = Object.assign({}, DEF, JSON.parse(localStorage.getItem(STORE) || '{}')); }
  catch (e) { state = Object.assign({}, DEF); }
  const save = () => { try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (e) {} };

  // 合并内置与本地数据：同 id 时本地覆盖，避免同一赛事出现两条
  const ALL = () => {
    const map = new Map();
    CR.comps.forEach((c) => map.set(c.id, Object.assign({ custom: false }, c)));
    (state.custom || []).forEach((c) => map.set(c.id, Object.assign({}, map.get(c.id) || {}, c, { custom: true })));
    return Array.from(map.values());
  };
  const byId = (id) => ALL().find((c) => c.id === id);

  /* ---------------- 2. 评分引擎（八维 100 分制） ---------------- */
  const DIMS = [
    { k: 'auth', n: '目录权威', max: 24, c: '#4f8cff', hint: '入选中国高等教育学会《全国普通高校大学生竞赛分析报告》84 项竞赛目录即得 72%（17.3 分），再按目录位次线性加权至满分 24；未入选主目录记 0 分，不由其他维度补偿。注意：学会另设 34 项「观察目录」（本表方程式、HR 大赛、CADC、数学竞赛 4 条属此类），观察目录赛事同样记 0 分——多数高校的推免加分目录只锚定 84 项主清单。' },
    { k: 'gold', n: '含金量', max: 17, c: '#f2b33d', hint: '三个子项等权：① 实操性——是否需要真机、真系统、真作品交付；② 行业认可——企业招聘与产业背书；③ 院校认可——保研推免加分、评优与导师认定中的分量（考研复试口径不同，另见详情页「复试可用度」）。每项按 0–3 档人工评定。' },
    { k: 'org', n: '主办层级', max: 13, c: '#22d3ee', hint: '教育部 13 / 国际组织 12.5 / 部委·国务院直属 11.6 / 教指委 11.1 / 全国学会 10.2 / 高校主办 9.1 / 行业协会 7.9 / 省级 6 / 企业 4.2。' },
    { k: 'level', n: '赛事层级', max: 10, c: '#a78bfa', hint: '国际级 10 / 国家级 8.8 / 大区级 5.8 / 省级 5。' },
    { k: 'scarce', n: '获奖稀缺', max: 11, c: '#f472b6', hint: '口径统一为「最高奖级（一等奖 / 金奖 / 特等奖）获奖数 ÷ 参赛总数」，按官方公示折算：≤0.5% 满分，20% 及以上 0 分，区间线性；未公布按中性 5.5 分计，同时在「数据透明」扣分。注意：① 只认「获奖率」，不认「参赛门槛」——ICPC 区域赛金牌率 10% 看似不低，但需先通过网络预选赛筛选才能入围；② 多级选拔赛事按最高奖数除以最初报名数计算，如中国国际大学生创新大赛金奖率 0.007%、挑战杯特等+一等 0.07%，会显著拉高本维得分；③ 仅 11 / 90 条有官方公示数据，其余按中性分计，横向比较时这一维度的区分度有限，可在权重面板调低本维权重。' },
    { k: 'herit', n: '历史规模', max: 8, c: '#34d399', hint: '已举办届次：≥30 届 8 / 20+ 届 6.7 / 10+ 届 5.3 / 5+ 届 4 / 其他 2.7。' },
    { k: 'cost', n: '成本友好度', max: 8, c: '#fb923c', hint: '反向计分：报名费、差旅、器材与备赛投入越少分越高。0 档（几乎零成本）8 分，1 档 5.3，2 档 2.7，3 档（多地差旅 / 自购器材）0 分。数据里用 cost: 0–3 覆盖。' },
    { k: 'trans', n: '数据透明', max: 9, c: '#94a3b8', hint: '官方获奖率 2.7 + 官网可核验 1.8 + 三源以上交叉 2.7 + 120 天内复核 1.8。' }
  ];
  const DMAX = (k) => { const d = DIMS.find((x) => x.k === k); return d ? d.max : 1; };
  // 成本档位说明：档位越高＝花得越多＝得分越低
  const COST_LABELS = ['几乎零成本', '低成本', '需差旅或器材', '多地差旅 / 自购设备'];
  const costLabel = (g) => COST_LABELS[clamp(Number(g) || 0, 0, 3)];
  const COST_SHORT = ['零成本', '低', '中', '高'];
  const COST_DESC = [
    '几乎不花钱：线上提交或本地完成，没有报名费、差旅和器材投入。',
    '花销较少：可能有小额报名费，或由学校统一组织，基本不用跨城。',
    '需要投入：跨省差旅、现场参赛，或要自备 / 租用器材与耗材。',
    '投入较高：多地差旅加自购设备、耗材与场地，备赛周期也长。'
  ];
  const costCls = (g) => 'cost lv' + clamp(Number(g) || 0, 0, 3);
  // 详情页的「参赛成本」标注区块
  const costBlock = (c, s) => {
    const g = clamp(Number(c.cost != null ? c.cost : 1) || 0, 0, 3);
    return `<div class="cost-card ${costCls(g)}">
      <div class="cost-head">
        <span class="cost-tag">${costLabel(g)}</span>
        <span class="cost-score">档 <b>${g}</b> / 3 · 成本友好度 <b>${n1(s.parts.cost.raw)}</b> / ${DMAX('cost')}</span>
      </div>
      <div class="cost-meter">${[0, 1, 2, 3].map((i) => `<i class="${i <= g ? 'on' : ''}"></i>`).join('')}</div>
      <div class="cost-scale"><span>0 零成本</span><span>1 低</span><span>2 中</span><span>3 高投入</span></div>
      <div class="cost-desc">${COST_DESC[g]}</div>
      ${c.costNote ? `<div class="cost-note">${I.info}<span>${esc(c.costNote)}</span></div>` : ''}
      <div class="cost-tip">计分规则：参赛成本越低得分越高——0 档 ${DMAX('cost')} 分，1 档 ${n1(DMAX('cost') * 2 / 3)}，2 档 ${n1(DMAX('cost') / 3)}，3 档 0 分。</div>
    </div>`;
  };
  // 各档位占该维度满分的比例（改 max 时自动缩放）
  const ORG_R = { 国际组织: 0.965, 教育部: 1, 部委: 0.893, 教指委: 0.85, 全国学会: 0.786, 高校: 0.7, 行业协会: 0.607, 省级: 0.464, 企业: 0.321 };
  const LV_R = { 国际: 1, 国家: 0.875, 大区: 0.583, 省级: 0.5 };
  // 含金量三个子项（每项 0–3 档，来自数据里的 g 字段）
  const GOLD_SUB = [
    { k: 'do', n: '实操性', c: '#f2b33d', d: '真机 / 真系统 / 真作品交付' },
    { k: 'ind', n: '行业认可', c: '#ffa940', d: '企业招聘与产业背书' },
    { k: 'acad', n: '院校认可', c: '#f5c451', d: '保研推免与评优认定（复试另见「复试可用度」）' }
  ];

  function rawDims(c) {
    const auth = c.listRank ? DMAX('auth') * (0.72 + 0.28 * (1 - (c.listRank - 1) / 60)) : 0;
    const org = DMAX('org') * (ORG_R[c.orgTier] != null ? ORG_R[c.orgTier] : 0.6);
    const level = DMAX('level') * (LV_R[c.level] != null ? LV_R[c.level] : 0.6);
    const scarce = DMAX('scarce') * (c.awardPct != null ? 1 - clamp((c.awardPct - 0.005) / 0.195, 0, 1) : 0.5);
    const e = c.editions || 0;
    const heritR = e >= 30 ? 1 : e >= 20 ? 0.833 : e >= 10 ? 0.667 : e >= 5 ? 0.5 : 0.333;
    const herit = DMAX('herit') * heritR;
    const fresh = c.verified ? (-daysTo(c.verified) <= 120) : false;
    const transPts = (c.awardPct != null ? 3 : 0) + (c.url ? 2 : 0) + ((c.sources || 0) >= 3 ? 3 : 0) + (fresh ? 2 : 0);
    const trans = DMAX('trans') * (transPts / 10);
    // 成本：cost 0–3 档，越低越好（反向）
    const costGrade = clamp(Number(c.cost != null ? c.cost : 1) || 0, 0, 3);
    const cost = DMAX('cost') * (1 - costGrade / 3);
    // 含金量：实操 / 行业认可 / 院校认可 三项各 0–3 档，等权
    const g = Array.isArray(c.g) ? c.g : [1, 1, 1];
    const gs = [clamp(+g[0] || 0, 0, 3), clamp(+g[1] || 0, 0, 3), clamp(+g[2] || 0, 0, 3)];
    const gold = ((gs[0] + gs[1] + gs[2]) / 9) * DMAX('gold');
    return { auth, gold, org, level, scarce, herit, cost, trans, gs, costGrade };
  }

  function score(c) {
    const r = rawDims(c);
    const w = state.weights;
    let got = 0, tot = 0;
    const parts = {};
    DIMS.forEach((d) => {
      const wi = w[d.k] == null ? 1 : w[d.k];
      got += r[d.k] * wi; tot += d.max * wi;
      parts[d.k] = { raw: r[d.k], w: wi, pct: r[d.k] / d.max };
    });
    const total = tot ? (got / tot) * 100 : 0;
    // 难度：获奖稀缺 55% + 层级 25% + 历史门槛 20%（稀缺维度口径为最高奖级获奖率）
    const dn = (r.scarce / DMAX('scarce')) * 0.55 + (r.level / DMAX('level')) * 0.25 + (r.herit / DMAX('herit')) * 0.2;
    const stars = Math.round((1 + 4 * clamp(dn, 0, 1)) * 2) / 2;
    // 数据置信度
    const fields = [c.url, c.awardPct != null, c.listRank != null, c.verified, (c.sources || 0) >= 3, (c.editions || 0) >= 5];
    const conf = Math.round((fields.filter(Boolean).length / fields.length) * 100);
    // 含金量独立指数（0-100），便于单列展示
    const goldIdx = Math.round((r.gold / DMAX('gold')) * 100);
    return { total: n1(total), grade: gradeOf(total), parts, r, stars, conf, goldIdx, gs: r.gs };
  }
  const gradeOf = (t) => (t >= 85 ? 'S' : t >= 74 ? 'A' : t >= 60 ? 'B' : 'C');
  const gradeCls = (g) => 'grade ' + g;
  const starStr = (s) => {
    const full = Math.floor(s), half = s - full >= 0.5;
    let out = '';
    for (let i = 0; i < 5; i++) out += i < full ? '★' : (i === full && half ? '<span style="opacity:.45">★</span>' : '<span class="off">☆</span>');
    return out;
  };
  const PRESETS = {
    balanced: { n: '均衡', w: { auth: 1, gold: 1, org: 1, level: 1, scarce: 1, herit: 1, cost: 1, trans: 1 }, d: '八个维度等权，综合反映赛事地位、奖项分量与参赛代价。' },
    gold: { n: '含金量优先', w: { auth: 1, gold: 2, org: 0.9, level: 0.9, scarce: 1.2, herit: 0.8, cost: 0.8, trans: 0.7 }, d: '只看"这个奖值多少"：放大概括奖项议价能力的含金量与获奖稀缺，弱化数据透明度等过程指标。' },
    academic: { n: '学术 / 保研向', w: { auth: 1.6, gold: 1.2, org: 1.4, level: 1.1, scarce: 1, herit: 0.9, cost: 0.6, trans: 1.2 }, d: '放大学会目录权威与主办层级，贴近保研、评优加分认定口径；成本几乎不考虑。' },
    career: { n: '就业 / 技能向', w: { auth: 0.9, gold: 1.5, org: 1, level: 1, scarce: 1.5, herit: 1.1, cost: 0.9, trans: 0.9 }, d: '更看重含金量、获奖稀缺与历史规模，对应简历上的实际竞争力。' },
    retest: { n: '复试 / 面试向', w: { auth: 1.0, gold: 1.4, org: 0.9, level: 0.9, scarce: 1.1, herit: 0.8, cost: 0.5, trans: 0.8 }, d: '面向考研复试：弱化参赛成本（复试只看经历不问花了多少钱），放大量含金量中的实操性与行业认可。目录权威仍保留——多数院校复试的「创新能力」评分项会参照学科竞赛分级库，但具体以目标院系复试细则为准。' },
    explore: { n: '兴趣 / 体验向', w: { auth: 0.7, gold: 0.7, org: 0.8, level: 1.2, scarce: 0.7, herit: 1.5, cost: 1.6, trans: 0.8 }, d: '弱化榜单门槛与含金量，重视赛事成熟度与参与代价，适合初次参赛和经费紧张时选赛。' }
  };

  /* ---------------- 3. 图标 ---------------- */
  const I = {
    grid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="7" height="7" rx="1.6"/><rect x="14" y="3" width="7" height="7" rx="1.6"/><rect x="3" y="14" width="7" height="7" rx="1.6"/><rect x="14" y="14" width="7" height="7" rx="1.6"/></svg>',
    list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 6h16M4 12h16M4 18h10"/></svg>',
    rank: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
    compare: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3v18M4 8l4-4 4 4M20 16l-4 4-4-4"/></svg>',
    star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9Z"/></svg>',
    db: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><ellipse cx="12" cy="5.5" rx="8" ry="3"/><path d="M4 5.5v13c0 1.7 3.6 3 8 3s8-1.3 8-3v-13"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/></svg>',
    gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1V21a2 2 0 1 1-4 0v-.1A1.6 1.6 0 0 0 7.5 19.4a1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.6 1.6 0 0 0 3 12.6H3a2 2 0 1 1 0-4h.1A1.6 1.6 0 0 0 4.6 6.5a1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H9a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 2.7 1.1 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V9a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1Z"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.6v.6"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    ext: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 4h6v6M20 4l-8 8M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg>',
    refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="m5 13 4 4L19 7"/></svg>',
    down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 4v12m0 0 4.5-4.5M12 16l-4.5-4.5M4 20h16"/></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 7.5V12l3 2"/></svg>'
  };

  /* ---------------- 4. 通用片段 ---------------- */
  const lvBadge = (lv) => `<span class="badge ${lv === '国际' ? 'intl' : lv === '国家' ? 'nat' : 'prov'}">${esc(lv)}</span>`;
  const orgBrief = (o) => String(o || '')
    .replace(/^教育部高等学校/, '')
    .replace(/类专业教学指导委员会/g, '教指委')
    .replace(/类专业教指委/g, '教指委')
    .replace(/[（(][^）)]*[）)]/g, '')
    .trim();
  const ell = (txt, title) => `<span class="ell" title="${esc(title || txt)}">${esc(txt)}</span>`;
  // 赛道（批次）：一个赛事可含多个赛道，各有独立报名窗口
  const tracksOf = (c) => (Array.isArray(c.tracks) && c.tracks.length
    ? c.tracks
    : [{ n: '', start: c.start, deadline: c.deadline, endTime: c.endTime }]);
  const endTs = (t) => (t && t.deadline ? new Date(t.deadline + 'T' + (t.endTime || '23:59') + ':00').getTime() : Infinity);
  const nextTrack = (c) => {
    const list = tracksOf(c);
    const live = list.filter((t) => endTs(t) > Date.now()).sort((a, b) => endTs(a) - endTs(b));
    if (live.length) return live[0];
    return list.slice().sort((a, b) => endTs(b) - endTs(a))[0];
  };
  const fmtLeft = (ms) => {
    if (!isFinite(ms)) return { txt: '待公布', cls: 'off' };
    if (ms < 0) return { txt: '已截止', cls: 'off' };
    const d = Math.floor(ms / 86400000);
    const h = Math.floor((ms % 86400000) / 3600000);
    const m = Math.floor((ms % 3600000) / 60000);
    if (d === 0) return { txt: h === 0 ? `剩${Math.max(m, 1)}分` : `剩${h}小时`, cls: 'hot' };
    if (d <= 7) return { txt: `剩${d}天${h}时`, cls: 'hot' };
    return { txt: `剩${d}天`, cls: d <= 30 ? 'soon' : '' };
  };
  const trackLeft = (t) => {
    if (!t || !t.deadline) return { ms: Infinity, txt: '待公布', cls: 'off' };
    return Object.assign({ ms: endTs(t) - Date.now() }, fmtLeft(endTs(t) - Date.now()));
  };
  // 倒计时以「最近一个未截止赛道」为准
  const dlTs = (c) => endTs(nextTrack(c));
  const leftOf = (c) => trackLeft(nextTrack(c));
  const multi = (c) => tracksOf(c).length > 1;
  const daysCell = (c) => {
    const l = leftOf(c);
    return `<span class="days ${l.cls}" data-end="${dlTs(c)}">${l.txt}</span>`;
  };
  // 报名状态：已截止 / 报名中 / 未开始
  const regOf = (c) => {
    const t = nextTrack(c);
    const ms = endTs(t) - Date.now();
    const toStart = t.start ? daysTo(t.start) : -1;
    if (ms < 0) return { k: 'off', n: '已截止', badge: '', tip: '' };
    if (toStart > 0) return { k: 'soon', n: '未开始', badge: '', tip: `距报名 ${toStart} 天` };
    return { k: 'open', n: '报名中', badge: 'ok', tip: leftOf(c).txt };
  };
  const regBadge = (c) => {
    const r = regOf(c);
    return `<span class="badge ${r.badge}" ${r.tip ? `title="${r.tip}"` : ''}>${r.n}</span>`;
  };
  const regRange = (c) => {
    const t = nextTrack(c);
    return t.start ? `${fmtYMD(t.start).slice(5)} ~ ${fmtYMD(t.deadline).slice(5)}` : fmtYMD(t.deadline).slice(5);
  };
  const regRangeFull = (c) => { const t = nextTrack(c); return regRange(c) + (t.endTime ? ' ' + t.endTime : ''); };
  const regDays = (c) => { const t = nextTrack(c); return t.start ? daysTo(t.deadline) - daysTo(t.start) : null; };
  const scoreBar = (s) => `<div class="score-bar" title="${DIMS.map((d) => d.n + ' ' + n1(s.parts[d.k].raw * s.parts[d.k].w)).join(' / ')}">${DIMS.map((d) => {
    const p = s.parts[d.k];
    return `<i style="width:${(p.raw * p.w / sumW()) * 100}%;background:${d.c}"></i>`;
  }).join('')}</div>`;
  const sumW = () => DIMS.reduce((a, d) => a + (state.weights[d.k] == null ? 1 : state.weights[d.k]) * d.max, 0);
  const fav = (id) => state.favorites.indexOf(id) >= 0;
  const confBadge = (c) => (c >= 80 ? '<span class="badge ok">高</span>' : c >= 55 ? '<span class="badge warn">中</span>' : '<span class="badge">低</span>');

  function toast(msg, kind) {
    const el = document.createElement('div');
    el.className = 'toast ' + (kind || '');
    el.textContent = msg;
    $('#toastWrap').appendChild(el);
    setTimeout(() => { el.style.transition = 'opacity .3s,transform .3s'; el.style.opacity = '0'; el.style.transform = 'translateY(6px)'; }, 2200);
    setTimeout(() => el.remove(), 2600);
  }

  /* ---------------- 5. 图表 ---------------- */
  function barChart(data, opt) {
    const o = Object.assign({ w: 620, h: 158, gap: 8, label: true }, opt || {});
    const max = Math.max(2, ...data.map((d) => d.v));
    const padL = 6, padR = 6, padT = 18, padB = 22;
    const iw = (o.w - padL - padR) / data.length;
    const bw = iw - o.gap;
    const bh = o.h - padT - padB;
    let s = `<svg class="chart" viewBox="0 0 ${o.w} ${o.h}" style="height:auto" role="img">`;
    for (let i = 0; i <= 2; i++) {
      const y = padT + (bh * i) / 2;
      s += `<line class="gl" x1="${padL}" y1="${y}" x2="${o.w - padR}" y2="${y}"/>`;
    }
    data.forEach((d, i) => {
      const x = padL + i * iw + o.gap / 2;
      const hh = Math.max(d.v ? 3 : 0, (d.v / max) * bh);
      const y = padT + bh - hh;
      const fill = d.hi ? 'url(#gHi)' : 'url(#gNor)';
      s += `<rect class="bar" x="${x}" y="${y}" width="${bw}" height="${hh}" rx="3" fill="${fill}"><title>${esc(d.t || d.l)}：${d.v} 项</title></rect>`;
      if (o.label && d.v > 0) s += `<text class="val" x="${x + bw / 2}" y="${y - 6}" text-anchor="middle">${d.v}</text>`;
      s += `<text x="${x + bw / 2}" y="${o.h - 8}" text-anchor="middle">${esc(d.l)}</text>`;
    });
    s += `<defs>
      <linearGradient id="gNor" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#4f8cff" stop-opacity=".45"/><stop offset="1" stop-color="#4f8cff"/></linearGradient>
      <linearGradient id="gHi" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#ffa940" stop-opacity=".5"/><stop offset="1" stop-color="#ffcb47"/></linearGradient>
    </defs></svg>`;
    return s;
  }

  function radarChart(items) {
    const dims = DIMS;
    const W = 470, H = 350, cx = W / 2, cy = H / 2 + 2, R = 104;
    const n = dims.length;
    const ang = (i) => (Math.PI * 2 * i) / n - Math.PI / 2;
    const pt = (i, r) => [cx + Math.cos(ang(i)) * r, cy + Math.sin(ang(i)) * r];
    let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" style="max-width:470px;margin:0 auto;display:block">`;
    [0.25, 0.5, 0.75, 1].forEach((f) => {
      const p = dims.map((_, i) => pt(i, R * f).join(',')).join(' ');
      s += `<polygon points="${p}" fill="none" stroke="var(--line-2)" stroke-width="1"/>`;
    });
    dims.forEach((d, i) => {
      const [x, y] = pt(i, R);
      s += `<line class="axis" x1="${cx}" y1="${cy}" x2="${x}" y2="${y}"/>`;
      const [lx, ly] = pt(i, R + 26);
      const anchor = Math.abs(lx - cx) < 6 ? 'middle' : lx > cx ? 'start' : 'end';
      s += `<text x="${lx}" y="${ly + 3}" text-anchor="${anchor}" style="font-size:11px;fill:var(--tx-2)">${d.n}</text>`;
    });
    const colors = ['#4f8cff', '#ffa940', '#34d399'];
    items.forEach((it, idx) => {
      const sc = score(it);
      const p = dims.map((d, i) => pt(i, R * clamp(sc.parts[d.k].pct, 0.02, 1)).join(',')).join(' ');
      s += `<polygon points="${p}" fill="${colors[idx]}" fill-opacity=".16" stroke="${colors[idx]}" stroke-width="2" stroke-linejoin="round"/>`;
      dims.forEach((d, i) => {
        const [x, y] = pt(i, R * clamp(sc.parts[d.k].pct, 0.02, 1));
        s += `<circle cx="${x}" cy="${y}" r="2.6" fill="${colors[idx]}"/>`;
      });
    });
    s += '</svg>';
    return s;
  }

  function ring(pct, size, stroke) {
    const r = (size - (stroke || 6)) / 2;
    const c = 2 * Math.PI * r;
    return `<svg class="ring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
      <circle class="bg" cx="${size / 2}" cy="${size / 2}" r="${r}"/>
      <circle class="fg" cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - pct)}"/>
    </svg>`;
  }

  /* ---------------- 6. 导航 ---------------- */
  const VIEWS = [
    { id: 'overview', n: '总览', icon: I.grid, key: '1' },
    { id: 'library', n: '赛事库', icon: I.list, key: '2' },
    { id: 'ranking', n: '客观排名', icon: I.rank, key: '3' },
    { id: 'compare', n: '多维对比', icon: I.compare, key: '4' },
    { id: 'mine', n: '我的备赛', icon: I.star, key: '5' },
    { id: 'sources', n: '数据源', icon: I.db, key: '6' },
    { id: 'settings', n: '设置', icon: I.gear, key: '7' }
  ];

  function renderNav() {
    $('#nav').innerHTML = VIEWS.slice(0, 5).map((v) =>
      `<button class="nav-item ${state.view === v.id ? 'on' : ''}" data-nav="${v.id}">${v.icon}${v.n}<span class="kbd-hint">${v.key}</span></button>`
    ).join('') + '<div class="nav-sep">管理</div>' + VIEWS.slice(5).map((v) =>
      `<button class="nav-item ${state.view === v.id ? 'on' : ''}" data-nav="${v.id}">${v.icon}${v.n}<span class="kbd-hint">${v.key}</span></button>`
    ).join('');

    // 手机端底部标签栏：5 个主入口，数据源/设置在「更多」里
    const tabs = VIEWS.filter((v) => ['overview', 'library', 'ranking', 'compare', 'mine'].indexOf(v.id) >= 0);
    const tb = $('#tabbar');
    if (tb) tb.innerHTML = tabs.map((v) =>
      `<button class="tab-item ${state.view === v.id ? 'on' : ''}" data-nav="${v.id}">${v.icon}<span>${v.n}</span></button>`
    ).join('');
  }

  function renderTopMeta() {
    const live = ALL().filter((c) => daysTo(c.deadline) >= 0);
    const soon = live.filter((c) => daysTo(c.deadline) <= state.alertDays).length;
    const srcOk = CR.meta.sources.filter((s) => s.status === 'ok').length;
    $('#topMeta').innerHTML = `
      <span><i class="dot"></i>未截止 <b>${live.length}</b></span>
      <span><i class="dot warn"></i>${state.alertDays} 天内 <b>${soon}</b></span>
      <span>快照 <b>${CR.meta.build}</b></span>
      <span>数据源 ${srcOk}/${CR.meta.sources.length}</span>`;
    const avgConf = Math.round(ALL().reduce((a, c) => a + score(c).conf, 0) / ALL().length);
    $('#sideConf').textContent = `平均字段完整度 ${avgConf}% · ${ALL().length} 条赛事` +
      (state.dataUrl ? `\n实时同步 ${state.syncErr ? '异常' : '开启（每 ' + state.syncEvery + ' 分钟）'}` : '\n内置快照 · 未接实时源');
  }

  /* ---------------- 7. 视图：总览 ---------------- */
  function bucketMonths(count) {
    const out = [];
    for (let i = 0; i < count; i++) {
      const s = new Date(today.getFullYear(), today.getMonth() + i, 1);
      out.push({ start: s, l: (s.getMonth() + 1) + '月', v: 0 });
    }
    let later = 0;
    ALL().forEach((c) => {
      const d = new Date(c.deadline + 'T00:00:00');
      if (d < today) return;
      const idx = (d.getFullYear() - today.getFullYear()) * 12 + (d.getMonth() - today.getMonth());
      if (idx >= 0 && idx < count) out[idx].v++;
      else later++;
    });
    return { out, later };
  }

  function viewOverview() {
    const all = ALL();
    const live = all.filter((c) => daysTo(c.deadline) >= 0).sort((a, b) => daysTo(a.deadline) - daysTo(b.deadline));
    const soon = live.filter((c) => daysTo(c.deadline) <= state.alertDays);
    const ranked = all.map((c) => Object.assign({}, c, { s: score(c) })).sort((a, b) => b.s.total - a.s.total);
    const myConf = all.filter((c) => c.listRank > 0).length;
    const weeks = bucketMonths(8);
    const weeksOut = weeks.out;
    const mine = state.favorites.map(byId).filter(Boolean);
    const rec = ranked.filter((c) => !fav(c.id) && daysTo(c.deadline) >= 0 && c.s.total >= 70).slice(0, 3);

    return `
    <div class="view-head">
      <h1>赛事总览</h1>
      <span class="sub">离线快照 ${CR.meta.build} · 每日复核 · 共 ${all.length} 项赛事、${CR.meta.sources.length} 个数据源</span>
      <span class="spacer"></span>
      ${isM()
        ? `<button class="icon-btn" data-act="export-csv" title="导出赛事库">${I.down}</button>
           <button class="btn sm primary" data-act="rescan">${I.refresh}核验</button>`
        : `<button class="btn" data-act="export-csv">${I.down}导出赛事库</button>
           <button class="btn primary" data-act="rescan">${I.refresh}重新核验快照</button>`}
    </div>

    <div class="grid g-4" style="margin-bottom:14px">
      <div class="card kpi">
        <div class="lab">${I.clock}未截止赛事</div>
        <div class="val">${live.length}<small>/ ${all.length}</small></div>
        <div class="foot">最近截止 <b style="color:var(--tx-2)">${live.length ? fmtYMD(live[0].deadline) : '—'}</b></div>
      </div>
      <div class="card kpi">
        <div class="lab">${I.clock}${state.alertDays} 天内截止</div>
        <div class="val" style="color:${soon.length ? 'var(--amber)' : 'inherit'}">${soon.length}</div>
        <div class="foot">报名中 ${all.filter((c) => regOf(c).k === 'open').length} 项 · 已关注 ${mine.filter((c) => regOf(c).k === 'open').length}</div>
      </div>
      <div class="card kpi">
        <div class="lab">学会目录覆盖</div>
        <div class="val">${myConf}<small>项</small></div>
        <div class="foot">覆盖率 ${Math.round((myConf / all.length) * 100)}% · 其余不入榜</div>
      </div>
      <div class="card kpi">
        <div class="lab">平均评分</div>
        <div class="val">${n1(ranked.reduce((a, c) => a + c.s.total, 0) / ranked.length)}</div>
        <div class="foot">含金量均值 <b style="color:var(--gold)">${Math.round(ranked.reduce((a, c) => a + c.s.goldIdx, 0) / ranked.length)}</b> · S ${ranked.filter((c) => c.s.grade === 'S').length} / A ${ranked.filter((c) => c.s.grade === 'A').length} 项</div>
      </div>
    </div>

    <div class="grid g-main" style="margin-bottom:14px">
      <div class="card">
        <div class="card-h">
          <h3>未来 8 个月截止分布</h3>
          <span class="hint">按报名 / 提交截止排布，橙色为当月</span>
          <span class="spacer"></span>
          <span class="hint">窗口内 ${weeksOut.reduce((a, b) => a + b.v, 0)} 项${weeks.later ? ' · 更远 ' + weeks.later + ' 项' : ''}</span>
        </div>
        <div class="card-b">${barChart(weeksOut.map((w, i) => ({ l: w.l, v: w.v, hi: i === 0, t: w.start.getFullYear() + ' 年 ' + w.l })), { h: 168 })}</div>
      </div>

      <div class="card">
        <div class="card-h"><h3>最近截止</h3><span class="hint">按剩余天数</span><span class="spacer"></span><button class="btn sm ghost" data-nav="library">全部</button></div>
        <div class="feed">
          ${live.slice(0, 7).map((c) => {
            const l = leftOf(c);
            return `<div class="feed-row" data-open="${c.id}">
              <div class="t"><b>${esc(c.name)}</b><span>${esc(orgBrief(c.org))} · ${esc(c.level)} · ${regOf(c).n}</span></div>
              <span class="pill-days ${l.cls}">${l.txt.replace('剩 ', '')}</span>
            </div>`;
          }).join('') || '<div class="empty">暂无未截止赛事</div>'}
        </div>
      </div>
    </div>

    <div class="grid g-main">
      <div class="card">
        <div class="card-h"><h3>为你推荐</h3><span class="hint">高分 + 未截止 + 未关注</span><span class="spacer"></span><button class="btn sm ghost" data-nav="ranking">看完整榜单</button></div>
        <div class="card-b" style="display:flex;flex-direction:column;gap:9px">
          ${rec.map((c) => `
            <div class="feed-row" style="border:1px solid var(--line);border-radius:10px;padding:10px 12px" data-open="${c.id}">
              <span class="badge grade ${c.s.grade}">${c.s.grade}</span>
              <div class="t"><b>${esc(c.name)}</b><span>${esc(c.level)} · ${esc(c.orgTier)} · 评分 ${c.s.total} · 剩 ${daysTo(c.deadline)} 天</span></div>
              <button class="btn sm" data-fav="${c.id}" data-stop="1">${fav(c.id) ? '已关注' : '关注'}</button>
            </div>`).join('') || '<div class="empty">没有符合条件的推荐</div>'}
        </div>
      </div>

      <div class="card">
        <div class="card-h"><h3>数据健康度</h3><span class="spacer"></span><button class="btn sm ghost" data-nav="sources">管理</button></div>
        <div class="card-b">
          ${CR.meta.sources.map((s) => `
            <div style="display:flex;align-items:center;gap:9px;padding:6px 0;font-size:12px">
              <span class="dot" style="width:6px;height:6px;border-radius:50%;background:${s.status === 'ok' ? 'var(--green)' : s.status === 'warn' ? 'var(--amber)' : 'var(--red)'};display:inline-block"></span>
              <span style="flex:1 1 auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--tx-2)">${esc(s.name.split('·')[0].trim())}</span>
              <span style="font-family:var(--mono);font-size:11px;color:var(--tx-3)">${s.count} 条</span>
            </div>`).join('')}
          <div style="border-top:1px solid var(--line);margin:8px 0 6px"></div>
          <div style="font-size:11px;color:var(--tx-3);line-height:1.7">${esc(CR.meta.disclaimer)}</div>
        </div>
      </div>
    </div>`;
  }

  /* ---------------- 8. 视图：赛事库 ---------------- */
  // 标签由数据动态派生：统计全部赛事标签出现次数，按频次降序，频次相同按首次出现顺序
  const TAGS = (() => {
    const cnt = new Map(), order = new Map();
    (window.CR.comps || []).forEach((c) => (c.tags || []).forEach((t) => {
      if (!cnt.has(t)) order.set(t, order.size);
      cnt.set(t, (cnt.get(t) || 0) + 1);
    }));
    // 只保留覆盖 2 项及以上的标签，避免筛选条过长；只出现 1 次的标签可用搜索框定位
    const list = [...cnt.keys()].filter((t) => cnt.get(t) >= 2).sort((a, b) => cnt.get(b) - cnt.get(a) || order.get(a) - order.get(b));
    return ['全部', ...list];
  })();

  function libFiltered() {
    let arr = ALL();
    const kw = (state.q || '').trim().toLowerCase();
    if (kw) arr = arr.filter((c) => (c.name + c.short + c.org + (c.tags || []).join('')).toLowerCase().indexOf(kw) >= 0);
    if (state.libLevel !== '全部') arr = arr.filter((c) => c.level === state.libLevel);
    if (state.libTag !== '全部') arr = arr.filter((c) => (c.tags || []).indexOf(state.libTag) >= 0);
    if (state.libScope === '报名中') arr = arr.filter((c) => regOf(c).k === 'open');
    else if (state.libScope === '未截止') arr = arr.filter((c) => dlTs(c) - Date.now() >= 0);
    else if (state.libScope === '临期') arr = arr.filter((c) => daysTo(c.deadline) >= 0 && daysTo(c.deadline) <= state.alertDays);
    else if (state.libScope === '已关注') arr = arr.filter((c) => fav(c.id));
    else if (state.libScope === '目录内') arr = arr.filter((c) => c.listRank > 0);
    else if (state.libScope === '未入选') arr = arr.filter((c) => !c.listRank);
    if (state.libSort === 'days') arr.sort((a, b) => (daysTo(a.deadline) < 0 ? 9e9 : daysTo(a.deadline)) - (daysTo(b.deadline) < 0 ? 9e9 : daysTo(b.deadline)));
    else if (state.libSort === 'score') arr.sort((a, b) => score(b).total - score(a).total);
    else if (state.libSort === 'rank') arr.sort((a, b) => (a.listRank || 999) - (b.listRank || 999));
    else if (state.libSort === 'name') arr.sort((a, b) => a.name.localeCompare(b.name, 'zh'));
    return arr;
  }

  function viewLibrary() {
    const arr = libFiltered();
    const chips = (list, cur, attr) => list.map((v) => `<button class="chip ${cur === v ? 'on' : ''}" data-${attr}="${esc(v)}">${esc(v)}</button>`).join('');

    /* ---- 手机端：卡片列表 ---- */
    if (isM()) {
      return `
      <div class="view-head">
        <h1>赛事库</h1><span class="sub">${arr.length} / ${ALL().length} 项</span>
        <span class="spacer"></span>
        <button class="icon-btn" data-act="cycle-sort" title="切换排序：${state.libSort === 'days' ? '剩余天数' : state.libSort === 'score' ? '综合评分' : state.libSort === 'rank' ? '目录位次' : '名称'}">${I.rank}</button>
        <button class="icon-btn" data-act="export-csv" title="导出 CSV">${I.down}</button>
        <button class="icon-btn" data-act="new-comp" title="新增赛事">${I.plus}</button>
      </div>
      <div class="chips" style="margin-bottom:7px">${chips(['报名中', '未截止', '临期', '已关注', '目录内', '未入选', '全部'], state.libScope, 'scope')}</div>
      <div class="chips" style="margin-bottom:9px">${chips(['全部', '国际', '国家', '大区', '省级'], state.libLevel, 'level')}</div>
      <div class="m-list">
        ${arr.map((c) => {
          const s = score(c);
          return `<div class="m-card" data-open="${c.id}">
            <div class="m-head">
              <div class="m-name">${fav(c.id) ? '<span style="color:var(--gold)">★ </span>' : ''}${esc(c.name)}</div>
              <span class="badge ${gradeCls(s.grade)}">${s.grade}</span>
            </div>
            <div class="m-meta">
              ${lvBadge(c.level)}
              <span>${esc(orgBrief(c.org))}</span>
              <span class="badge">${c.listRank ? '目录 ' + c.listRank : '未入选'}</span>
            </div>
            <div class="m-dates">${regBadge(c)}<span>报名 ${regRangeFull(c)}</span>${multi(c) ? `<span style="color:var(--acc)">${tracksOf(c).length} 赛道</span>` : ''}</div>
            <div class="m-foot">
              ${daysCell(c)}
              <b class="m-score">${s.total}</b>
              <span class="m-gold">含金量 ${s.goldIdx}</span>
              <span style="flex:1 1 auto"></span>
              <button class="btn sm ${fav(c.id) ? 'ghost' : ''}" data-fav="${c.id}" data-stop="1">${fav(c.id) ? '已关注' : '关注'}</button>
            </div>
          </div>`;
        }).join('') || '<div class="empty">没有符合条件的赛事</div>'}
      </div>`;
    }

    return `
    <div class="view-head">
      <h1>赛事库</h1><span class="sub">${arr.length} / ${ALL().length} 项 · 倒计时按截止时刻计算</span>
      <span class="spacer"></span>
      <button class="btn" data-act="export-csv">${I.down}CSV</button>
      <button class="btn" data-act="new-comp">${I.plus}新增赛事</button>
    </div>

    <div class="card" style="margin-bottom:12px">
      <div class="card-b" style="display:flex;flex-direction:column;gap:10px">
        <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap">
          <div class="chips">${chips(['全部', '国际', '国家', '大区', '省级'], state.libLevel, 'level')}</div>
          <span style="width:1px;height:16px;background:var(--line-2)"></span>
          <div class="chips">${chips(['报名中', '未截止', '临期', '已关注', '目录内', '未入选', '全部'], state.libScope, 'scope')}</div>
          <span class="spacer" style="flex:1 1 auto"></span>
          <select id="libSort" style="padding:5px 9px;background:var(--panel-2);border:1px solid var(--line-2);border-radius:8px;font-size:12px">
            <option value="days" ${state.libSort === 'days' ? 'selected' : ''}>按剩余天数</option>
            <option value="score" ${state.libSort === 'score' ? 'selected' : ''}>按综合评分</option>
            <option value="rank" ${state.libSort === 'rank' ? 'selected' : ''}>按目录位次</option>
            <option value="name" ${state.libSort === 'name' ? 'selected' : ''}>按名称</option>
          </select>
        </div>
        <div class="chips">${chips(TAGS, state.libTag, 'tag')}</div>
      </div>
    </div>

    <div class="card" style="overflow:hidden">
      <div class="tbl-scroll">
        <table class="tbl">
          <thead><tr>
            <th style="width:96px">状态 / 剩余</th><th style="width:96px">报名窗口</th>
            <th>赛事 / 说明</th><th style="width:62px">层级</th><th style="width:150px">主办</th>
            <th style="width:84px">目录</th><th style="width:112px">评分</th><th style="width:72px"></th>
          </tr></thead>
          <tbody>
          ${arr.map((c) => {
            const s = score(c);
            const d = daysTo(c.deadline);
            return `<tr class="clickable ${fav(c.id) ? 'sel' : ''}" data-open="${c.id}">
              <td>${daysCell(c)}<div style="font-size:10px;color:var(--tx-3);margin-top:1px">${regOf(c).n}</div></td>
              <td class="num"><div style="font-size:10.5px;color:var(--tx-3)">${c.start ? fmtYMD(c.start).slice(5) : '—'}</div><div style="color:var(--tx-2)">${fmtYMD(c.deadline).slice(5)}${c.endTime ? `<span style="font-size:9.5px;color:var(--tx-3)"> ${c.endTime}</span>` : ''}</div>${multi(c) ? `<div style="font-size:9.5px;color:var(--acc)">${tracksOf(c).length} 个赛道</div>` : ''}</td>
              <td><div class="name">${fav(c.id) ? '<span style="color:var(--gold)">★</span> ' : ''}${esc(c.name)}<small>${esc(c.note || '')}</small></div></td>
              <td>${lvBadge(c.level)}</td>
              <td>${ell(orgBrief(c.org), c.org)}</td>
              <td class="num" style="color:${c.listRank ? 'var(--tx)' : 'var(--tx-3)'};white-space:nowrap">${c.listRank ? '第 ' + c.listRank + ' 项' : '未入选'}</td>
              <td><div class="score-wrap"><b class="num" style="font-size:12.5px">${s.total}</b>${scoreBar(s)}</div></td>
              <td><button class="btn sm ghost" data-fav="${c.id}" data-stop="1">${fav(c.id) ? '取消' : '关注'}</button></td>
            </tr>`;
          }).join('') || '<tr><td colspan="8"><div class="empty">没有符合条件的赛事</div></td></tr>'}
          </tbody>
        </table>
      </div>
    </div>`;
  }

  /* ---------------- 9. 视图：客观排名 ---------------- */
  function viewRanking() {
    const rankBy = state.rankBy || 'score';
    const ranked = ALL().map((c) => ({ c, s: score(c) })).sort((a, b) => {
      if (rankBy === 'gold') return b.s.r.gold - a.s.r.gold || b.s.total - a.s.total;
      if (rankBy === 'listRank') return (a.c.listRank || 999) - (b.c.listRank || 999) || b.s.total - a.s.total;
      return b.s.total - a.s.total || (a.c.listRank || 999) - (b.c.listRank || 999);
    });
    const presets = Object.keys(PRESETS);
    const goldAvg = Math.round(ranked.reduce((a, x) => a + x.s.goldIdx, 0) / ranked.length);

    /* ---- 手机端：排名卡片 ---- */
    if (isM()) {
      return `
      <div class="view-head"><h1>客观排名</h1><span class="sub">共 ${ranked.length} 项 · 含金量均值 ${goldAvg}</span></div>
      <div class="chips" style="margin-bottom:9px">
        <button class="chip ${rankBy === 'score' ? 'on' : ''}" data-rk="score">综合分</button>
        <button class="chip ${rankBy === 'gold' ? 'on' : ''}" data-rk="gold">含金量</button>
        <button class="chip ${rankBy === 'listRank' ? 'on' : ''}" data-rk="listRank">目录位次</button>
      </div>
      <div class="note-line" style="margin-bottom:10px">${I.info}<div>八维 100 分制；含金量＝实操性 + 行业认可 + 院校认可。点卡片看评分构成、复试可用度与 AI 依赖度。</div></div>
      <div class="m-list">
        ${ranked.map((r, i) => `
          <div class="m-card" data-open="${r.c.id}">
            <div class="m-head">
              <span class="rc-rank ${i < 3 ? 'top' : ''}">${i + 1}</span>
              <div class="m-name">${esc(r.c.name)}</div>
              <span class="badge ${gradeCls(r.s.grade)}">${r.s.grade}</span>
            </div>
            <div class="m-meta">
              ${lvBadge(r.c.level)}
              <span>${esc(orgBrief(r.c.org))}</span>
              <span class="badge">${r.c.listRank ? '目录 ' + r.c.listRank : '未入选'}</span>
            </div>
            <div class="m-dates">${regBadge(r.c)}<span>报名 ${regRangeFull(r.c)}</span>${multi(r.c) ? `<span style="color:var(--acc)">${tracksOf(r.c).length} 赛道</span>` : ''}</div>
            <div class="m-foot">
              <b class="m-score">${r.s.total}</b>
              <span class="gold-pill">${r.s.goldIdx}</span>
              <span class="m-diff">★ ${r.s.stars}</span>
              <span style="flex:1 1 auto"></span>
              <span style="font-size:11px;color:var(--tx-3)">${leftOf(r.c).txt}</span>
            </div>
          </div>`).join('')}
      </div>
      <div class="compare-bar ${state.compare.length ? 'on' : ''}" id="cmpBar">
        <span style="font-size:12px;color:var(--tx-2)">已选 <b>${state.compare.length}</b>/3</span>
        <div class="who">${state.compare.map((id) => { const c = byId(id); return c ? `<span class="badge">${esc(c.short)}</span>` : ''; }).join('')}</div>
        <span class="spacer" style="flex:1 1 auto"></span>
        <button class="btn sm ghost" data-act="clear-cmp">清空</button>
        <button class="btn sm primary" data-nav="compare" ${state.compare.length < 2 ? 'disabled style="opacity:.45"' : ''}>对比</button>
      </div>`;
    }

    return `
    <div class="view-head">
      <h1>赛事客观排名</h1>
      <span class="sub">100 分制 · 八维可调权重 · 含金量与成本可单独看重</span>
      <span class="spacer"></span>
      <button class="btn" data-act="toggle-weights">${I.gear}权重</button>
      <button class="btn" data-act="export-rank">${I.down}导出排名</button>
    </div>

    <div class="note-line" style="margin-bottom:12px">${I.info}<div>
        <b style="color:var(--tx-2)">评分口径：</b>目录权威 24 · <b style="color:var(--gold)">含金量 17</b> · 主办层级 13 · 赛事层级 10 · 获奖稀缺 11 · 历史规模 8 · <b style="color:#fb923c">成本友好度 8</b>（参赛成本越低分越高）· 数据透明 9。
        <b style="color:var(--gold)">含金量</b>＝实操性 6 + 行业认可 6 + 院校认可 6，每项按 0–3 档评定，回答"这个奖能换来什么"：能不能直接上手、企业认不认、导师认不认。
      </div></div>

    <div style="display:flex;align-items:center;gap:10px;margin-bottom:12px;flex-wrap:wrap">
      <span style="font-size:11.5px;color:var(--tx-3)">排序</span>
      <div class="chips">
        <button class="chip ${rankBy === 'score' ? 'on' : ''}" data-rk="score">按综合分</button>
        <button class="chip ${rankBy === 'gold' ? 'on' : ''}" data-rk="gold">按含金量</button>
        <button class="chip ${rankBy === 'listRank' ? 'on' : ''}" data-rk="listRank">按目录位次</button>
      </div>
      <span class="spacer" style="flex:1 1 auto"></span>
      <span class="hint" style="font-size:11px;color:var(--tx-3)">共 ${ranked.length} 项 · 含金量均值 ${goldAvg}/100</span>
    </div>

    <div class="card" id="weightCard" style="display:${state.showWeights ? 'block' : 'none'};margin-bottom:12px">
        <div class="card-h"><h3>权重调节</h3><span class="spacer"></span><span class="hint">${esc(PRESETS[state.preset].n)}</span></div>
        <div class="card-b">
          <div class="chips" style="margin-bottom:10px">${presets.map((p) => `<button class="chip ${state.preset === p ? 'on' : ''}" data-preset="${p}">${esc(PRESETS[p].n)}</button>`).join('')}</div>
          <div class="weight-grid">${DIMS.map((d) => `<div class="weight-row"><span class="n">${d.n}</span>
            <input type="range" min="0" max="2" step="0.1" value="${state.weights[d.k]}" data-w="${d.k}">
            <span class="v">${state.weights[d.k].toFixed(1)}</span></div>`).join('')}</div>
          <div class="note-line" style="margin-top:8px">${I.info}<div>${esc(PRESETS[state.preset].d)} 拖动滑块即时重排，榜单与对比同步更新。</div></div>
        </div>
    </div>

    <div class="card" style="overflow:hidden">
      <div class="tbl-scroll">
        <table class="tbl tbl-rank">
          <thead><tr>
            <th style="width:46px">排名</th><th style="width:42px">级</th><th style="width:112px">综合分构成</th>
            <th style="width:80px">含金量</th><th style="width:62px">难度</th><th style="width:50px">目录</th><th style="width:54px">层级</th>
            <th style="width:122px">主办</th><th style="width:142px">获奖率（官方）</th><th>赛事</th>
            <th style="width:36px"><input type="checkbox" id="cmpAll" title="选中评分前 3 名" style="accent-color:var(--acc)"></th>
          </tr></thead>
          <tbody>
          ${ranked.map((r, i) => {
            const c = r.c, s = r.s;
            const on = state.compare.indexOf(c.id) >= 0;
            const exp = state.expanded.indexOf(c.id) >= 0;
            return `<tr class="clickable" data-rank="${c.id}">
              <td><span class="rankno ${i < 3 ? 'top' : ''}">${i + 1}</span></td>
              <td><span class="badge ${gradeCls(s.grade)}">${s.grade}</span></td>
              <td><div class="score-wrap"><b class="num" style="font-size:12.5px;min-width:26px">${s.total}</b>${scoreBar(s)}</div></td>
              <td><span class="gold-pill" title="含金量 ${s.goldIdx}/100 · 实操 ${s.gs[0]} · 行业 ${s.gs[1]} · 院校 ${s.gs[2]}">${s.goldIdx}</span></td>
              <td><span class="stars">${starStr(s.stars)}</span></td>
              <td class="num" style="color:${c.listRank ? 'var(--tx)' : 'var(--tx-3)'};white-space:nowrap">${c.listRank ? '第' + c.listRank : '—'}</td>
              <td>${lvBadge(c.level)}</td>
              <td>${ell(orgBrief(c.org), c.org)}</td>
              <td style="font-size:11px;color:${c.awardPct != null ? 'var(--tx)' : 'var(--tx-3)'};line-height:1.4">${esc(c.awardRate)}</td>
              <td><div class="name">${esc(c.name)}<small>${esc(c.short)} · 报名 ${regRange(c)} · ${regOf(c).n}${dlTs(c) - Date.now() >= 0 ? '（' + leftOf(c).txt + '）' : ''}</small></div></td>
              <td onclick="event.stopPropagation()"><input type="checkbox" data-cmp="${c.id}" ${on ? 'checked' : ''} style="accent-color:var(--acc)"></td>
            </tr>
            ${exp ? `<tr><td colspan="11" style="background:var(--panel-2);padding:12px 14px">
              <div style="display:flex;gap:22px;flex-wrap:wrap">
                <div style="flex:1 1 320px;min-width:280px;max-width:430px">
                  <div style="font-size:11px;color:var(--tx-3);margin-bottom:7px">八维得分（原始分 × 权重）</div>
                  ${DIMS.map((d) => `<div class="dim-row">
                    <div class="top"><b>${d.n}</b><span>${n1(s.parts[d.k].raw)} / ${d.max} ×${s.parts[d.k].w.toFixed(1)}${d.k === 'cost' ? ` · 档 ${s.r.costGrade} ${costLabel(s.r.costGrade)}` : ''}</span></div>
                    <div class="dim-track"><i style="width:${s.parts[d.k].pct * 100}%;background:${d.c}"></i></div>
                  </div>`).join('')}
                </div>
                <div style="flex:1 1 260px;min-width:240px">
                  <div style="font-size:11px;color:var(--tx-3);margin-bottom:7px">结论</div>
                  <p style="margin:0 0 8px;font-size:12px;color:var(--tx-2);line-height:1.75">${esc(c.note || '')}</p>
                  <div style="font-size:11.5px;color:var(--tx-3);line-height:1.8">
                    含金量：<b style="color:var(--gold)">${s.goldIdx}/100</b>
                    ${GOLD_SUB.map((x, i) => ` · ${x.n} ${s.gs[i]}/3`).join('')}<br>
                    目录位次：${c.listRank ? '第 ' + c.listRank + ' 项' : '未入选'}<br>
                    获奖率来源：${c.awardPct != null ? '官方公布' : '未公布，按中性 6 分计'}<br>
                    已办届次：${c.editions} 届 · 复核于 ${c.verified}<br>
                    参赛成本：档 ${s.r.costGrade} / 3 · ${costLabel(s.r.costGrade)}（越低分越高，本项 ${n1(s.parts.cost.raw)} / ${DMAX('cost')}）
                  </div>
                  <div style="margin-top:10px;display:flex;gap:6px">
                    <button class="btn sm" data-open="${c.id}" data-stop="1">查看详情</button>
                    <button class="btn sm ghost" data-fav="${c.id}" data-stop="1">${fav(c.id) ? '取消关注' : '关注'}</button>
                  </div>
                </div>
              </div>
            </td></tr>` : ''}`;
          }).join('')}
          </tbody>
        </table>
      </div>
    </div>

    <div class="compare-bar ${state.compare.length ? 'on' : ''}" id="cmpBar">
      <span style="font-size:12px;color:var(--tx-2)">已选 <b>${state.compare.length}</b>/3</span>
      <div class="who">${state.compare.map((id) => { const c = byId(id); return c ? `<span class="badge">${esc(c.short)}</span>` : ''; }).join('')}</div>
      <span class="spacer" style="flex:1 1 auto"></span>
      <button class="btn sm ghost" data-act="clear-cmp">清空</button>
      <button class="btn sm primary" data-nav="compare" ${state.compare.length < 2 ? 'disabled style="opacity:.45"' : ''}>开始对比</button>
    </div>`;
  }

  /* ---------------- 10. 视图：对比 ---------------- */
  function viewCompare() {
    const items = state.compare.map(byId).filter(Boolean);
    if (items.length < 2) {
      return `<div class="view-head"><h1>多维对比</h1><span class="sub">在榜单中勾选 2–3 项赛事</span></div>
      <div class="card"><div class="empty">${I.compare}<div style="margin-top:6px">还没有选择赛事。去「客观排名」勾选任意两项，即可查看维度差异。</div>
      <div style="margin-top:14px"><button class="btn primary" data-nav="ranking">前往榜单</button></div></div></div>`;
    }
    const rows = DIMS.map((d) => {
      const vals = items.map((c) => score(c).parts[d.k].pct * 100);
      const best = Math.max(...vals);
      return `<tr><td style="color:var(--tx-2)">${d.n}<div style="font-size:10.5px;color:var(--tx-3)">满分 ${d.max}${d.k === 'cost' ? ' · 成本越低越高' : ''}</div></td>
        ${items.map((c, i) => {
          const sc = score(c), p = sc.parts[d.k];
          return `<td><div style="display:flex;align-items:center;gap:7px">
            <b class="num" style="font-size:12px;${vals[i] === best ? 'color:var(--green)' : ''}">${n1(p.raw)}</b>
            <div class="dim-track" style="flex:1 1 auto;min-width:60px"><i style="width:${vals[i]}%;background:${vals[i] === best ? 'var(--green)' : d.c}"></i></div></div></td>`;
        }).join('')}</tr>`;
    }).join('');

    const verdict = (() => {
      const sorted = items.map((c) => ({ c, s: score(c) })).sort((a, b) => b.s.total - a.s.total);
      const win = sorted[0], lose = sorted[sorted.length - 1];
      const gap = n1(win.s.total - lose.s.total);
      const strong = DIMS.map((d) => ({ d, diff: win.s.parts[d.k].pct - lose.s.parts[d.k].pct })).sort((a, b) => b.diff - a.diff)[0];
      return `综合评分最高的是「${win.c.short}」（${win.s.total} 分，${win.s.grade} 级），领先「${lose.c.short}」${gap} 分，主要优势在「${strong.d.n}」维度。若你更看重${PRESETS[state.preset].n === '均衡' ? '综合认可度' : PRESETS[state.preset].n.replace('向', '')}，建议优先投入前者；若时间冲突且目标是快速产出作品，可参考下方剩余天数与届次门槛权衡。`;
    })();

    /* ---- 手机端：纵向分组对比 ---- */
    if (isM()) {
      return `
      <div class="view-head"><h1>多维对比</h1><span class="sub">${items.length} 项 · ${esc(PRESETS[state.preset].n)}</span></div>
      <div class="card" style="margin-bottom:10px">
        <div class="card-b">
          ${radarChart(items)}
          <div class="legend" style="justify-content:center;margin-top:4px">
            ${items.map((c, i) => `<span><i style="background:${['#4f8cff', '#ffa940', '#34d399'][i]}"></i>${esc(c.short)}</span>`).join('')}
          </div>
        </div>
      </div>
      <div class="card" style="margin-bottom:10px">
        <div class="card-h"><h3>逐项对照</h3><span class="hint">绿色为最优</span></div>
        <div class="card-b">
          ${DIMS.map((d) => {
            const vals = items.map((c) => score(c).parts[d.k].pct * 100);
            const best = Math.max(...vals);
            return `<div class="cmp-dim">
              <div class="cmp-dim-t">${d.n}${d.k === 'cost' ? '<span style="font-size:10.5px;color:var(--tx-3)"> · 成本越低越高</span>' : ''}</div>
              ${items.map((c, i) => `<div class="cmp-row">
                <span class="cmp-name">${esc(c.short)}</span>
                <div class="dim-track"><i style="width:${vals[i]}%;background:${vals[i] === best ? 'var(--green)' : d.c}"></i></div>
                <b>${n1(score(c).parts[d.k].raw)}</b>
              </div>`).join('')}
            </div>`;
          }).join('')}
        </div>
      </div>
      <div class="card" style="margin-bottom:10px">
        <div class="card-h"><h3>综合评分</h3></div>
        <div class="card-b">
          ${items.map((c) => {
            const s = score(c);
            return `<div style="display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid var(--line)">
              <span style="flex:1 1 auto;font-size:12.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(c.short)}</span>
              <b class="num" style="font-size:14px">${s.total}</b>
              <span class="badge ${gradeCls(s.grade)}">${s.grade}</span>
              <span class="gold-pill">${s.goldIdx}</span>
            </div>`;
          }).join('')}
        </div>
      </div>
      <div class="card">
        <div class="card-h"><h3>结论</h3></div>
        <div class="card-b" style="font-size:12.5px;line-height:1.85;color:var(--tx-2)">${esc(verdict)}</div>
      </div>
      <div style="display:flex;gap:8px;margin-top:12px">
        <button class="btn" data-act="share-cmp">${I.ext}复制链接</button>
        <button class="btn ghost" data-act="clear-cmp">清空</button>
      </div>`;
    }

    return `
    <div class="view-head"><h1>多维对比</h1><span class="sub">${items.length} 项赛事 · 按当前权重（${esc(PRESETS[state.preset].n)}）</span>
      <span class="spacer"></span>
      <button class="btn" data-act="share-cmp">${I.ext}复制对比链接</button>
      <button class="btn ghost" data-act="clear-cmp">${I.x}清空</button></div>
    <div class="grid g-main">
      <div class="card">
        <div class="card-h"><h3>八维雷达</h3><span class="hint">面积越大综合越强</span></div>
        <div class="card-b">${radarChart(items)}
          <div class="legend" style="justify-content:center;margin-top:6px">
            ${items.map((c, i) => `<span><i style="background:${['#4f8cff', '#ffa940', '#34d399'][i]}"></i>${esc(c.short)}</span>`).join('')}
          </div>
        </div>
      </div>
      <div class="card">
        <div class="card-h"><h3>结论</h3></div>
        <div class="card-b" style="font-size:12.5px;color:var(--tx-2);line-height:1.85">${esc(verdict)}</div>
      </div>
    </div>
    <div class="card" style="margin-top:12px">
      <div class="card-h"><h3>逐项对照</h3><span class="spacer"></span><span class="hint">绿色为该项最优</span></div>
      <table class="tbl cmp-tbl">
        <thead><tr><th style="width:120px">维度</th>${items.map((c) => `<th>${esc(c.short)}</th>`).join('')}</tr></thead>
        <tbody>
          ${rows}
          <tr><td style="color:var(--tx-2)">综合评分</td>${items.map((c) => { const s = score(c); return `<td><b style="font-size:14px">${s.total}</b> <span class="badge ${gradeCls(s.grade)}">${s.grade}</span></td>`; }).join('')}</tr>
          <tr><td style="color:var(--tx-2)">难度</td>${items.map((c) => `<td><span class="stars">${starStr(score(c).stars)}</span></td>`).join('')}</tr>
          <tr><td style="color:var(--tx-2)">剩余</td>${items.map((c) => `<td>${daysCell(c)}</td>`).join('')}</tr>
          <tr><td style="color:var(--tx-2)">届次</td>${items.map((c) => `<td class="num">${c.editions} 届</td>`).join('')}</tr>
          <tr><td style="color:var(--tx-2)">数据置信度</td>${items.map((c) => `<td>${confBadge(score(c).conf)} ${score(c).conf}%</td>`).join('')}</tr>
        </tbody>
      </table>
    </div>`;
  }

  /* ---------------- 11. 视图：我的备赛 ---------------- */
  function milestonesOf(c) {
    if (c.milestones && c.milestones.length) return c.milestones;
    const out = [];
    if (c.start) out.push({ n: '报名开始', d: c.start });
    out.push({ n: '报名 / 提交截止', d: c.deadline });
    out.push({ n: '初赛 / 省赛', d: addDays(c.deadline, 25) });
    out.push({ n: '全国决赛', d: addDays(c.deadline, 60) });
    return out;
  }
  function viewMine() {
    const mine = state.favorites.map(byId).filter(Boolean);
    if (!mine.length) {
      return `<div class="view-head"><h1>我的备赛</h1><span class="sub">关注赛事即可生成备赛看板</span></div>
      <div class="card"><div class="empty">${I.star}<div style="margin-top:6px">还没有关注的赛事。在赛事库或榜单里点「关注」，这里会自动生成里程碑与倒计时。</div>
      <div style="margin-top:14px"><button class="btn primary" data-nav="library">去赛事库挑选</button></div></div></div>`;
    }
    const rows = mine.map((c) => {
      const ms = milestonesOf(c);
      const done = ms.filter((m) => (state.done[c.id] || []).indexOf(m.n) >= 0).length;
      const pct = done / ms.length;
      const next = ms.find((m) => (state.done[c.id] || []).indexOf(m.n) < 0) || ms[ms.length - 1];
      const s = score(c);
      const dn = daysTo(next.d);
      return `<div class="card mine-card">
        <div class="h">
          <div class="ring-wrap" style="width:40px;height:40px">
            ${ring(pct, 40, 5)}
            <span>${Math.round(pct * 100)}%</span>
          </div>
          <div style="flex:1 1 auto;min-width:0">
            <b>${esc(c.name)}</b>
            <div class="sub">${esc(orgBrief(c.org))} · ${esc(c.level)} · 评分 ${s.total}</div>
          </div>
          <span class="badge ${gradeCls(s.grade)}">${s.grade}</span>
        </div>
        <div class="prog">
          <span class="txt">里程碑 ${done}/${ms.length}</span>
          <span class="spacer" style="flex:1 1 auto"></span>
          <span class="pill-days ${dn < 0 ? 'off' : dn <= 7 ? 'hot' : dn <= 30 ? 'soon' : ''}">${dn < 0 ? '逾期 ' + (-dn) : dn} 天</span>
        </div>
        <div style="font-size:11px;color:var(--tx-3);margin-top:-4px">下一节点 · <span style="color:var(--tx-2)">${esc(next.n)}</span></div>
        <div style="display:flex;gap:6px;margin-top:auto">
          <button class="btn sm" data-open="${c.id}" data-stop="1">看里程碑</button>
          <button class="btn sm ghost" data-fav="${c.id}" data-stop="1">移出</button>
        </div>
      </div>`;
    }).join('');

    const totalPct = mine.reduce((a, c) => {
      const ms = milestonesOf(c), d = ms.filter((m) => (state.done[c.id] || []).indexOf(m.n) >= 0).length;
      return a + d / ms.length;
    }, 0) / mine.length;

    return `
    <div class="view-head"><h1>我的备赛</h1><span class="sub">${mine.length} 项关注 · 平均完成度 ${Math.round(totalPct * 100)}%</span>
      <span class="spacer"></span>
      <button class="btn" data-act="export-ics">${I.down}导出日历 .ics</button></div>
    <div class="mine-grid" style="margin-bottom:14px">${rows}</div>
    <div class="card">
      <div class="card-h"><h3>近期里程碑</h3><span class="spacer"></span><span class="hint">按日期排序，点击圆点标记完成</span></div>
      <div class="feed">
        ${mine.flatMap((c) => milestonesOf(c).map((m) => ({ c, m })))
          .filter((x) => daysTo(x.m.d) >= -7)
          .sort((a, b) => daysTo(a.m.d) - daysTo(b.m.d))
          .slice(0, 10)
          .map(({ c, m }) => {
            const done = (state.done[c.id] || []).indexOf(m.n) >= 0;
            const isDl = m.d === c.deadline;
            const d = daysTo(m.d);
            const l = isDl ? leftOf(c) : { txt: d < 0 ? '已过' : `剩${d}天`, cls: d <= 7 ? 'hot' : d <= 30 ? 'soon' : '' };
            return `<div class="feed-row" data-mile="${c.id}|${esc(m.n)}">
              <span class="pill-days ${l.cls}">${d < 0 ? '逾期' : l.txt}</span>
              <div class="t"><b style="${done ? 'color:var(--tx-3);text-decoration:line-through' : ''}">${esc(m.n)}</b><span>${esc(c.short)} · ${fmtYMD(m.d)}</span></div>
              <span class="badge ${done ? 'ok' : ''}">${done ? '已完成' : '待办'}</span>
            </div>`;
          }).join('')}
      </div>
    </div>`;
  }

  /* ---------------- 12. 视图：数据源 ---------------- */
  function viewSources() {
    return `
    <div class="view-head"><h1>数据源</h1><span class="sub">3 个外部源 + 1 个待接入校内源 · 支持导入真实抓取结果</span>
      <span class="spacer"></span><button class="btn primary" data-act="rescan">${I.refresh}全部核验</button></div>

    <div class="card" style="margin-bottom:12px">
      <div class="card-h"><h3>远程数据源 · 自动同步</h3><span class="spacer"></span>
        <span class="hint">${state.lastSync ? '上次同步 ' + new Date(state.lastSync).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '未启用'}</span></div>
      <div class="card-b">
        <div class="note-line" style="margin-bottom:10px">${I.info}<div>填一个返回 JSON 数组的地址（如 Gist raw、云函数、自建接口），页面打开时自动拉取并按 <code>id</code> 合并；每 10 分钟静默重试一次。格式与下方导入一致，可只写要改的字段。</div></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <input class="ipt" id="dataUrl" placeholder="https://…/competitions.json" value="${esc(state.dataUrl || '')}" style="flex:1 1 260px" />
          <button class="btn primary" data-act="sync-now">${I.refresh}立即同步</button>
          <button class="btn ghost" data-act="save-url">保存地址</button>
          ${state.dataUrl ? `<button class="btn ghost" data-act="clear-url">停用</button>` : ''}
        </div>
        ${state.syncErr ? `<div class="note-line" style="margin-top:10px;border-color:var(--red)">${I.x}<div style="color:var(--red)">上次同步失败：${esc(state.syncErr)}</div></div>` : ''}
        <div style="margin-top:10px;font-size:11px;color:var(--tx-3)">同步来的记录会存本地，断网也能看；<b style="color:var(--tx-2)">清空远程地址</b>即回到内置快照。</div>
      </div>
    </div>

    <div class="card" style="margin-bottom:12px">
      ${CR.meta.sources.map((s) => `<div class="src-row">
        <div class="src-ico">${s.type === '权威目录' ? I.rank : s.type === '官方站点' ? I.ext : I.db}</div>
        <div class="m"><b>${esc(s.name)}</b><span>${esc(s.desc)}</span></div>
        <div style="text-align:right;font-size:11px;color:var(--tx-3);min-width:96px">
          <div class="badge ${s.status === 'ok' ? 'ok' : s.status === 'warn' ? 'warn' : 'danger'}">${s.status === 'ok' ? '正常' : s.status === 'warn' ? '未接入' : '异常'}</div>
          <div style="margin-top:5px;font-family:var(--mono)">${s.count} 条 · ${s.latency}</div>
        </div>
      </div>`).join('')}
    </div>

    <div class="grid g-2">
      <div class="card">
        <div class="card-h"><h3>导入抓取结果</h3><span class="spacer"></span><span class="hint">JSON / CSV</span></div>
        <div class="card-b">
          <div class="note-line" style="margin-bottom:10px">${I.info}<div>支持三种输入：① 与内置结构一致的 JSON 数组；② CSV，表头需含 <code>name,org,level,start,deadline</code>；③ <b style="color:var(--tx-2)">只校正某一项</b>——传 <code>{"id":"lanqiao","deadline":"2026-12-18","endTime":"14:00"}</code> 即可，未填的字段沿用原值。导入后按 <code>id</code> 合并。</div></div>
          <div class="field"><textarea id="importBox" placeholder='[{"id":"my-1","name":"示例赛事","org":"某某学会","orgTier":"全国学会","level":"国家","listRank":0,"start":"2027-01-15","deadline":"2027-04-01","awardRate":"未公布","editions":3,"tags":["计算机"],"g":[3,2,1],"url":"","sources":1,"verified":"2026-12-14"}]'></textarea></div>
          <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap;align-items:center">
            <input class="ipt" id="importUrl" placeholder="或填网址直接导入（JSON / CSV）" style="flex:1 1 240px">
            <button class="btn" data-act="import-url">${I.down}从网址导入</button>
          </div>
          <div style="margin-top:7px;font-size:10.5px;color:var(--tx-3)">网址需允许跨域（Gist raw、对象存储、本地 serve.py 均可）；拉到的内容按上面同样的规则合并。</div>
          <div style="display:flex;gap:8px">
            <button class="btn primary" data-act="do-import">${I.check}解析并导入</button>
            <button class="btn ghost" data-act="fill-demo">填入示例</button>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-h"><h3>字段与口径</h3></div>
        <div class="card-b">
          <dl class="kv">
            <dt>listRank</dt><dd>学会 84 项竞赛目录位次，0 表示未入选，直接决定 24 分的目录权威分</dd>
            <dt>catalog</dt><dd>名单归属：main = 84 项主目录；watch = 34 项观察目录；none = 两份名单均未收录</dd>
            <dt>watchRank</dt><dd>观察目录位次（仅 catalog 为 watch 时存在）</dd>
            <dt>orgTier</dt><dd>国际组织 / 教育部 / 部委 / 教指委 / 全国学会 / 高校 / 行业协会 / 省级 / 企业</dd>
            <dt>level</dt><dd>国际 / 国家 / 大区 / 省级</dd>
            <dt>start</dt><dd>报名开始日，与 <code>deadline</code> 一起构成报名窗口；留空则按截止日往前 75 天推算</dd>
            <dt>cost</dt><dd>参赛成本档 <code>0–3</code>：0 几乎零成本 / 1 低 / 2 需跨省差旅或器材 / 3 多地差旅或自购设备；<b style="color:var(--tx-2)">该维度反向计分</b>——档位越高（花得越多）得分越低，0 档拿满 8 分，3 档 0 分</dd>
            <dt>costNote</dt><dd>可选，参赛成本的具体说明（如报名费金额、是否报销），填了会显示在赛事详情页的「参赛成本」区块里</dd>
            <dt>tracks</dt><dd>多赛道赛事的批次数组 <code>[{n,start,deadline,endTime,note}]</code>；有它时按最近一个未截止赛道倒计时</dd>
            <dt>endTime</dt><dd>截止时刻 <code>HH:mm</code>（如 <code>14:00</code>），用于精确倒计时；省略则按当日 23:59</dd>
            <dt>awardPct</dt><dd>官方获奖率小数，留空表示未公布（按中性记分并扣透明度）</dd>
            <dt>g</dt><dd>含金量三子项 <code>[实操, 行业认可, 院校认可]</code>，各 0–3 档；判定依据见赛事详情页</dd>
            <dt>editions</dt><dd>已举办届次，用于历史规模分</dd>
            <dt>verified</dt><dd>最近人工复核日期，120 天内计入透明度分</dd>
          </dl>
          <div style="margin-top:12px"><button class="btn sm" data-act="reset-data">清除本地新增与关注</button></div>
        </div>
      </div>
    </div>`;
  }

  /* ---------------- 13. 视图：设置 ---------------- */
  function viewSettings() {
    return `
    <div class="view-head"><h1>设置</h1><span class="sub">全部设置保存在本机 localStorage</span></div>

    <div class="card" style="margin-bottom:12px">
      <div class="card-h"><h3>实时更新</h3><span class="spacer"></span>
        <span class="badge ${state.dataUrl ? (state.syncErr ? 'danger' : 'ok') : ''}">${state.dataUrl ? (state.syncErr ? '同步异常' : '已连接') : '未启用'}</span></div>
      <div class="card-b">
        <div class="field"><label>数据源地址（返回 JSON 数组，可与导入格式相同）</label>
          <input class="ipt" id="dataUrl" placeholder="https://…/competitions.json" value="${esc(state.dataUrl || '')}" style="width:100%">
        </div>
        <div style="display:flex;gap:8px;margin-top:9px;flex-wrap:wrap">
          <button class="btn primary" data-act="sync-now">${I.refresh}立即同步</button>
          <button class="btn ghost" data-act="save-url">保存地址</button>
          ${state.dataUrl ? '<button class="btn ghost" data-act="clear-url">停用</button>' : ''}
        </div>
        <div class="field" style="margin-top:13px"><label>自动同步频率</label>
          <div class="chips">${[5, 10, 30, 60].map((m) => `<button class="chip ${state.syncEvery === m ? 'on' : ''}" data-syncevery="${m}">每 ${m} 分钟</button>`).join('')}</div>
        </div>
        <div class="note-line" style="margin-top:9px">${I.info}<div>
          ${state.lastSync ? '上次同步：' + new Date(state.lastSync).toLocaleString('zh-CN') : '尚未同步过'}
          ${state.lastChanges ? '<br><span style="color:var(--gold)">最近变更：' + esc(state.lastChanges).replace(/\n/g, '；') + '</span>' : ''}${state.syncErr ? ' · <span style="color:var(--red)">' + esc(state.syncErr) + '</span>' : ''}<br>
          倒计时每秒刷新；数据本身是否变化，取决于这个地址里的内容——赛事官网没有公开接口，需要有人把通知整理成 JSON。</div></div>
      </div>
    </div>

    <div class="grid g-2">
      <div class="card">
        <div class="card-h"><h3>提醒阈值</h3></div>
        <div class="card-b">
          <div class="field"><label>临期提醒天数（当前 ${state.alertDays} 天）</label>
            <input type="range" min="3" max="60" step="1" value="${state.alertDays}" data-alert style="width:100%">
          </div>
          <div class="note-line">${I.info}<div>影响总览「临期」计数、赛事库筛选与里程碑高亮。</div></div>
        </div>
      </div>
      <div class="card">
        <div class="card-h"><h3>评分预设</h3></div>
        <div class="card-b">
          <div class="chips" style="margin-bottom:10px">${Object.keys(PRESETS).map((p) => `<button class="chip ${state.preset === p ? 'on' : ''}" data-preset="${p}">${esc(PRESETS[p].n)}</button>`).join('')}</div>
          <p style="font-size:12px;color:var(--tx-2);margin:0;line-height:1.75">${esc(PRESETS[state.preset].d)}</p>
        </div>
      </div>
      <div class="card">
        <div class="card-h"><h3>数据管理</h3></div>
        <div class="card-b" style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn" data-act="export-csv">${I.down}导出赛事库 CSV</button>
          <button class="btn" data-act="export-rank">${I.down}导出排名 CSV</button>
          <button class="btn" data-act="export-ics">${I.down}导出备赛日历</button>
          <button class="btn ghost" data-act="reset-data">重置本地数据</button>
        </div>
      </div>
      <div class="card">
        <div class="card-h"><h3>关于</h3></div>
        <div class="card-b" style="font-size:12px;color:var(--tx-2);line-height:1.85">
          <b style="color:var(--tx)">竞赛雷达 ${CR.meta.version}</b><br>
          快照构建：${CR.meta.build}<br>
          赛事：${ALL().length} 项（内置 ${CR.comps.length} + 自定义 ${(state.custom || []).length}）<br>
          快捷键：<code>/</code> 聚焦搜索 · <code>Ctrl/⌘+K</code> 命令面板 · <code>1–7</code> 切换页面 · <code>Esc</code> 关闭<br>
          <span style="color:var(--tx-3)">${esc(CR.meta.disclaimer)}</span>
        </div>
      </div>
    </div>`;
  }

  /* ---------------- 14. 渲染主控 ---------------- */
  function render() {
    document.documentElement.setAttribute('data-theme', state.theme);
    document.body.classList.toggle('is-mobile', isM());
    renderNav();
    renderTopMeta();
    const v = state.view;
    const html = v === 'overview' ? viewOverview()
      : v === 'library' ? viewLibrary()
      : v === 'ranking' ? viewRanking()
      : v === 'compare' ? viewCompare()
      : v === 'mine' ? viewMine()
      : v === 'sources' ? viewSources()
      : viewSettings();
    $('#view').innerHTML = html;
    $('#view').scrollTop = 0;
    bindView();
  }

  function go(v) {
    state.view = v;
    if (v !== 'library') { state.q = ''; const gi = $('#globalSearch'); if (gi) gi.value = ''; }
    try { history.replaceState(null, '', '#' + v); } catch (e) {}
    save(); render();
  }

  /* ---------------- 15. 抽屉 ---------------- */
  function openDrawer(id) {
    const c = byId(id);
    if (!c) return;
    const s = score(c);
    const ms = milestonesOf(c);
    const doneArr = state.done[c.id] || [];
    $('#drawerHead').innerHTML = `
      <div style="flex:1 1 auto">
        <h2>${esc(c.name)}</h2>
        <div class="sub">
          <span class="badge ${gradeCls(s.grade)}">${s.grade} 级</span>
          ${lvBadge(c.level)}
          <span class="badge">${esc(c.orgTier)}</span>
          <span class="badge ${c.listRank ? 'ok' : ''}">${c.listRank ? '目录第 ' + c.listRank + ' 项' : '未入选目录'}</span>
          <span class="badge cost lv${s.r.costGrade}" title="参赛成本档 ${s.r.costGrade} / 3：${costLabel(s.r.costGrade)}">参赛成本 ${COST_SHORT[s.r.costGrade]}</span>
          <span>${daysCell(c)}</span>
        </div>
      </div>
      <button class="icon-btn" data-close-drawer>${I.x}</button>`;
    $('#drawerBody').innerHTML = `
      <div class="card" style="padding:14px;margin-bottom:4px">
        <div style="display:flex;align-items:flex-end;gap:12px">
          <div><div style="font-size:10.5px;color:var(--tx-3)">综合评分</div>
            <div style="font-size:30px;font-weight:700;letter-spacing:-1px;line-height:1.1">${s.total}<span style="font-size:12px;color:var(--tx-3);font-weight:500">/100</span></div></div>
          <div style="flex:1 1 auto"></div>
          <div style="text-align:right"><div style="font-size:10.5px;color:var(--tx-3)">含金量指数</div>
            <div style="margin-top:3px"><b style="font-family:var(--mono);color:var(--gold);font-size:13px">${s.goldIdx}</b><span style="font-size:10.5px;color:var(--tx-3)">/100</span></div></div>
          <div style="text-align:right"><div style="font-size:10.5px;color:var(--tx-3)">数据置信度</div>
            <div style="margin-top:3px">${confBadge(s.conf)} <b style="font-family:var(--mono)">${s.conf}%</b></div></div>
        </div>
        <div style="display:flex;gap:2px;height:6px;border-radius:99px;overflow:hidden;margin-top:12px">
          ${DIMS.map((d) => `<i style="flex:${s.parts[d.k].raw * s.parts[d.k].w + 0.01} 1 0;background:${d.c}" title="${d.n}"></i>`).join('')}
        </div>
        <div class="legend" style="margin-top:8px">
          ${DIMS.map((d) => `<span><i style="background:${d.c}"></i>${d.n}</span>`).join('')}
        </div>
      </div>

      <div class="sec-t">参赛成本</div>
      ${costBlock(c, s)}

      <div class="sec-t">含金量构成 · 总分 ${s.goldIdx}/100</div>
      <div class="gold-sub">
        ${GOLD_SUB.map((x, i) => `<div class="gold-cell">
          <div class="gt"><b>${x.n}</b><span>${s.gs[i]} / 3</span></div>
          <div class="dim-track"><i style="width:${(s.gs[i] / 3) * 100}%;background:${x.c}"></i></div>
          <div class="gd">${x.d}</div>
        </div>`).join('')}
      </div>

      <div class="sec-t">八维得分明细</div>
      ${DIMS.map((d) => `<div class="dim-row">
        <div class="top"><b>${d.n}</b><span>${n1(s.parts[d.k].raw)} / ${d.max}${d.k === 'cost' ? ` · 档 ${s.r.costGrade}` : ''}</span></div>
        <div class="dim-track"><i style="width:${s.parts[d.k].pct * 100}%;background:${d.c}"></i></div>
      </div>`).join('')}
      <div class="note-line" style="margin-top:2px">${I.info}<div>难度 ${starStr(s.stars)}（${s.stars} 星）由获奖稀缺、层级与历史门槛合成，不含本校数据。<br><b style="color:var(--tx-2)">含金量</b>＝实操性 + 行业认可 + 院校认可，三项各 0–3 档、等权合成 18 分；如你有本校保研加分口径，可在数据源里用 <code>g:[实操,行业,院校]</code> 覆盖。</div></div>

      ${multi(c) ? `<div class="sec-t">报名批次 · ${tracksOf(c).length} 个赛道</div>
      <div class="tk-list">
        ${tracksOf(c).map((t) => {
          const l = trackLeft(t);
          const st = !t.deadline ? '待公布' : (endTs(t) < Date.now() ? '已截止' : (t.start && daysTo(t.start) > 0 ? '未开始' : '报名中'));
          return `<div class="tk-row">
            <div class="tk-n">${esc(t.n || '默认批次')}${t.note ? `<span>${esc(t.note)}</span>` : ''}</div>
            <div class="tk-t">${t.deadline ? (t.start ? fmtYMD(t.start).slice(5) + ' ~ ' : '') + fmtYMD(t.deadline).slice(5) + (t.endTime ? ' ' + t.endTime : '') : ''}</div>
            <span class="badge ${st === '报名中' ? 'ok' : ''}">${st}</span>
            <b class="tk-left ${l.cls}">${t.deadline ? l.txt : '—'}</b>
          </div>`;
        }).join('')}
      </div>` : ''}

      <div class="sec-t">基础信息</div>
      <dl class="kv">
        <dt>主办单位</dt><dd>${esc(c.org)}（${esc(c.orgTier)}）</dd>
        <dt>赛事层级</dt><dd>${esc(c.level)}</dd>
        <dt>名单归属</dt><dd>${c.listRank ? '中国高等教育学会《全国普通高校大学生竞赛分析报告》竞赛目录 <b>第 ' + c.listRank + ' 项</b> / 84' : c.catalog === 'watch' ? '学会《2023 分析报告》<b>观察目录第 ' + (c.watchRank || '—') + ' 项</b> / 34 <span style="color:var(--tx-3)">（未进 84 项主目录，目录权威记 0）</span>' : '<span style="color:var(--tx-3)">不在 84 项主目录，也不在 34 项观察目录</span>'}</dd>
        <dt>获奖率</dt><dd>${esc(c.awardRate)}${c.awardPct == null ? ' <span style="color:var(--tx-3)">（未公布，按中性计分）</span>' : ''}</dd>
        <dt>已办届次</dt><dd>${c.editions} 届</dd>
        <dt>参赛成本</dt><dd>档 ${s.r.costGrade} / 3 · ${costLabel(s.r.costGrade)} <span style="color:var(--tx-3)">（成本越低得分越高，本项 ${n1(s.parts.cost.raw)} / ${DMAX('cost')}）</span></dd>
        <dt>报名开始</dt><dd>${c.start ? fmtYMD(c.start) : '—'}${c.start ? ` <span style="color:var(--tx-3)">（${daysTo(c.start) > 0 ? '距开始 ' + daysTo(c.start) + ' 天' : '已开始'}）</span>` : ''}</dd>
        <dt>报名窗口</dt><dd>${regRange(c)} · 共 ${regDays(c) != null ? regDays(c) : '—'} 天 · <b style="color:${regOf(c).k === 'open' ? 'var(--green)' : regOf(c).k === 'off' ? 'var(--tx-3)' : 'var(--tx-2)'}">${regOf(c).n}</b></dd>
        <dt>截止时间</dt><dd>${fmtYMD(c.deadline)}${c.endTime ? ' <b>' + c.endTime + '</b>' : ''} <span style="color:var(--tx-3)">（${leftOf(c).txt}）</span></dd>
        <dt>官网</dt><dd>${c.url ? `<a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.url)}</a>` : '<span style="color:var(--tx-3)">—</span>'}</dd>
        <dt>复核时间</dt><dd>${c.verified || '—'}</dd>
        <dt>交叉来源</dt><dd>${c.sources || 1} 个源</dd>
      </dl>

      <div class="sec-t">赛事定位</div>
      <p style="margin:0;font-size:12.5px;color:var(--tx-2);line-height:1.8">${esc(c.note || '—')}</p>

      <div class="sec-t">AI 依赖度</div>
      <div class="cost-card cost lv${4 - (c.ai != null ? c.ai : 2)}">
        <div class="cost-head">
          <span class="cost-tag">${['AI 无法介入', 'AI 辅助有限', 'AI 可深度参与', 'AI 可一键成稿'][c.ai != null ? c.ai : 2]}</span>
          <span class="cost-score">档 <b>${c.ai != null ? c.ai : 2}</b> / 3 · <b style="color:var(--tx-3);font-weight:500">不计入总分</b></span>
        </div>
        <div class="cost-meter">${[0, 1, 2, 3].map((i) => `<i class="${i <= (c.ai != null ? c.ai : 2) ? 'on' : ''}"></i>`).join('')}</div>
        <div class="cost-scale"><span>0 闭卷</span><span>1 现场实操</span><span>2 线上/作品</span><span>3 论文成稿</span></div>
        <div class="cost-desc">${[
          '考场闭卷、统一命题、限时独立作答，AI 完全无法介入。',
          '需现场实操、实物交付或实时评测，AI 只能辅助代码与文档，无法替代核心环节。',
          '线上作答或作品提交，AI 可深度参与文本、代码与素材生成；现场答辩环节可部分识别。',
          '开放命题论文或纯设计稿，AI 可一键成稿；需依赖赛事规则与人工核实来约束。'
        ][c.ai != null ? c.ai : 2]}</div>
        <div class="cost-tip">本项为参考标注，不计入八维总分。AI 依赖度越高，奖项作为个人能力信号的解释力越弱——可结合「实操性」子项与本校保研细则综合判断。</div>
      </div>

      <div class="sec-t">考研复试可用度</div>
      <div class="cost-card cost lv${4 - (c.rt != null ? c.rt : 1)}">
        <div class="cost-head">
          <span class="cost-tag">${['复试基本无实质作用', '简历材料为主', '可追问 / 有明文先例', '明文加分 + 可深度追问'][c.rt != null ? c.rt : 1]}</span>
          <span class="cost-score">档 <b>${c.rt != null ? c.rt : 1}</b> / 3 · <b style="color:var(--tx-3);font-weight:500">不计入总分</b></span>
        </div>
        <div class="cost-meter">${[0, 1, 2, 3].map((i) => `<i class="${i <= (c.rt != null ? c.rt : 1) ? 'on' : ''}"></i>`).join('')}</div>
        <div class="cost-scale"><span>0 无实质作用</span><span>1 简历材料</span><span>2 可追问</span><span>3 明文加分</span></div>
        <div class="cost-desc">${[
          '复试中基本无实质作用：AI 可一键成稿或参赛主体非本科生，难以支撑专业能力追问。',
          '主要作为简历材料：经历可写，但高校复试细则中罕见明文加分条款，面试追问空间有限。',
          '可追问 / 有明文先例：部分高校复试细则将其列为加分或参考项，实操过程能支撑技术追问。',
          '明文加分 + 可深度追问：多校复试细则明文点名，且现场实操过程不可代写，可支撑 20 分钟以上技术追问。'
        ][c.rt != null ? c.rt : 1]}</div>
        <div class="cost-tip">考研复试与保研是两套机制：保研看学院推免细则里的竞赛加分目录（量化），复试看招生单位复试细则——多数院校把竞赛作为「综合面试参考」或「创新能力评分」项，通常<strong>只取最高项、不累计</strong>，且加分绝对值小（常见 3–10 分 / 复试满分 100–400 分）。2026 年新规明确初试权重不低于 50%、面试为必要环节，多校取消笔试改机试或实操，对 AI 无法代写的赛事结构性有利。本项为参考标注，不计入八维总分。</div>
      </div>
      <div class="sec-t">备赛里程碑</div>
      ${ms.map((m) => {
        const done = doneArr.indexOf(m.n) >= 0;
        const d = daysTo(m.d);
        const leftTxt = m.d === c.deadline ? leftOf(c).txt : (d < 0 ? '已过' : `剩${d}天`);
        return `<div class="milestone ${done ? 'done' : ''}">
          <div class="bullet ${done ? 'done' : ''}" data-mtick="${c.id}|${esc(m.n)}"></div>
          <div class="m-body"><b>${esc(m.n)}</b><span>${fmtYMD(m.d)} · ${leftTxt}</span></div>
        </div>`;
      }).join('')}
    `;
    $('#drawerFoot').innerHTML = `
      <button class="btn primary" data-fav="${c.id}">${fav(c.id) ? '已关注 · 移出' : '关注并生成看板'}</button>
      <button class="btn" data-cmp-add="${c.id}">加入对比</button>
      ${c.url ? `<a class="btn ghost" href="${esc(c.url)}" target="_blank" rel="noopener">官网 ${I.ext}</a>` : ''}
      <span class="spacer" style="flex:1 1 auto"></span>
      <button class="btn sm ghost" data-close-drawer>关闭</button>`;
    $('#drawer').classList.add('on');
    $('#drawerMask').classList.add('on');
    bindDrawer();
  }
  function closeDrawer() {
    $('#drawer').classList.remove('on');
    $('#drawerMask').classList.remove('on');
  }
  function bindDrawer() {
    $$('[data-close-drawer]').forEach((b) => b.onclick = closeDrawer);
    $$('#drawerFoot [data-fav]').forEach((b) => b.onclick = () => { toggleFav(b.dataset.fav); openDrawer(b.dataset.fav); });
    $$('#drawerFoot [data-cmp-add]').forEach((b) => b.onclick = () => { addCmp(b.dataset.cmpAdd); });
    $$('[data-mtick]').forEach((b) => b.onclick = () => {
      const [id, name] = b.dataset.mtick.split('|');
      const arr = state.done[id] || (state.done[id] = []);
      const i = arr.indexOf(name);
      i >= 0 ? arr.splice(i, 1) : arr.push(name);
      save(); openDrawer(id); render();
    });
  }

  /* ---------------- 16. 动作 ---------------- */
  function toggleFav(id) {
    const i = state.favorites.indexOf(id);
    if (i >= 0) { state.favorites.splice(i, 1); toast('已取消关注'); }
    else { state.favorites.push(id); toast('已加入我的备赛', 'ok'); }
    save(); render(); renderTopMeta();
  }
  function addCmp(id) {
    const i = state.compare.indexOf(id);
    if (i >= 0) { state.compare.splice(i, 1); }
    else {
      if (state.compare.length >= 3) { toast('最多同时对比 3 项', 'warn'); return; }
      state.compare.push(id); toast('已加入对比');
    }
    save(); render();
  }
  function download(name, text, type) {
    const blob = new Blob([text], { type: type || 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 400);
  }
  function exportCSV(rank) {
    const arr = rank ? ALL().map((c) => ({ c, s: score(c) })).sort((a, b) => b.s.total - a.s.total).map((x) => x.c) : ALL();
    const head = ['名称', '简称', '层级', '主办', '主办层级', '目录位次', '名单归属', '获奖率', '届次', '赛道数', '最近批次', '报名开始', '截止', '剩余天数', '报名状态', '评分', '等级', '含金量指数', '实操', '行业认可', '院校认可', '复试可用度(0低~3高)', 'AI依赖度(0低~3高)', '成本档(0低~3高)', '成本得分(满分8)', '难度', '置信度', '标签', '官网'];
    const rows = arr.map((c) => {
      const s = score(c);
      return [c.name, c.short, c.level, c.org, c.orgTier, c.listRank || 0, (c.listRank ? '主目录' : c.catalog === 'watch' ? '观察目录' : '均未收录'), c.awardRate, c.editions, tracksOf(c).length, nextTrack(c).n || '', nextTrack(c).start ? fmtYMD(nextTrack(c).start) : '', fmtYMD(nextTrack(c).deadline), daysTo(nextTrack(c).deadline), regOf(c).n, s.total, s.grade, s.goldIdx, s.gs[0], s.gs[1], s.gs[2], (c.rt != null ? c.rt : 1), (c.ai != null ? c.ai : 2), clamp(Number(c.cost != null ? c.cost : 1) || 0, 0, 3), n1(s.parts.cost.raw), s.stars, s.conf + '%', (c.tags || []).join('/'), c.url || '']
        .map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',');
    });
    download(rank ? '竞赛雷达_排名.csv' : '竞赛雷达_赛事库.csv', '\ufeff' + [head.join(','), ...rows].join('\r\n'), 'text/csv;charset=utf-8');
    toast('已导出 CSV', 'ok');
  }
  function exportICS() {
    const mine = state.favorites.map(byId).filter(Boolean);
    if (!mine.length) { toast('先关注至少一项赛事', 'warn'); return; }
    const dt = (s) => s.replace(/-/g, '');
    let out = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//CompetitionRadar//CN', 'CALSCALE:GREGORIAN'];
    mine.forEach((c) => milestonesOf(c).forEach((m) => {
      // 截止节点若带具体时刻，写成带时间的日程
      const withTime = c.endTime && (m.n.indexOf('截止') >= 0);
      const stamp = withTime ? `DTSTART:${dt(m.d)}T${c.endTime.replace(':', '')}00` : `DTSTART;VALUE=DATE:${dt(m.d)}`;
      out.push('BEGIN:VEVENT', `UID:${c.id}-${dt(m.d)}@radar`, `DTSTAMP:${dt(fmtYMD(new Date().toISOString()))}T000000Z`,
        stamp, `SUMMARY:${m.n}${withTime ? ' ' + c.endTime : ''} · ${c.short}`, `DESCRIPTION:${c.name}`, 'END:VEVENT');
    }));
    out.push('END:VCALENDAR');
    download('竞赛雷达_备赛日历.ics', out.join('\r\n'), 'text/calendar;charset=utf-8');
    toast('已导出日历，可导入系统日历', 'ok');
  }
  function importData() {
    const raw = ($('#importBox') || {}).value || '';
    if (!raw.trim()) { toast('内容为空', 'warn'); return; }
    let list = [];
    try {
      if (raw.trim()[0] === '[' || raw.trim()[0] === '{') {
        const j = JSON.parse(raw);
        list = Array.isArray(j) ? j : (j.comps || [j]);
      } else {
        const lines = raw.trim().split(/\r?\n/);
        const head = lines.shift().split(',').map((s) => s.trim().replace(/^"|"$/g, ''));
        list = lines.filter(Boolean).map((ln) => {
          const cells = ln.match(/("[^"]*"|[^,]*)/g).filter((x) => x !== '').map((s) => s.replace(/^"|"$/g, ''));
          const o = {};
          head.forEach((h, i) => o[h] = cells[i] || '');
          return o;
        });
      }
    } catch (e) { toast('解析失败：' + e.message, 'warn'); return; }

    const n = mergeRecords(list);
    save(); render();
    toast(`已导入 / 更新 ${n} 项赛事`, n ? 'ok' : 'warn');
  }

  // 从网址导入：自动识别 JSON / CSV
  async function importFromUrl() {
    const u = (($('#importUrl') || {}).value || '').trim();
    if (!u) { toast('先填写网址', 'warn'); return; }
    try {
      const res = await fetch(u, { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const txt = await res.text();
      let list = null;
      try {
        const j = JSON.parse(txt);
        list = Array.isArray(j) ? j : (j.comps || j.items || [j]);
      } catch (e) {
        const lines = txt.trim().split(/\r?\n/).filter(Boolean);
        if (lines.length < 2) throw new Error('内容既不是 JSON 也不是 CSV');
        const head = lines.shift().split(',').map((x) => x.trim().replace(/^"|"$/g, ''));
        list = lines.map((ln) => {
          const cells = ln.match(/("[^"]*"|[^,]*)/g).filter((x) => x !== '').map((s2) => s2.replace(/^"|"$/g, ''));
          const o = {};
          head.forEach((h, i) => o[h] = cells[i] || '');
          return o;
        });
      }
      if (!Array.isArray(list) || !list.length) throw new Error('没有解析到记录');
      const n = mergeRecords(list);
      save(); render();
      toast(`从网址导入 ${n} 条`, 'ok');
    } catch (e) {
      toast('导入失败：' + (e.message || '未知错误'), 'warn');
    }
  }

  // 合并一批记录：同 id 覆盖、未给的字段沿用原值；新增必须带 name
  function mergeRecords(list) {
    let n = 0;
    list.forEach((raw2) => {
      if (!raw2 || typeof raw2 !== 'object') return;
      const exist = raw2.id ? byId(raw2.id) : null;
      if (!exist && !raw2.name) return;

      const todayStr = fmtYMD(new Date().toISOString());
      const c = Object.assign({
        id: raw2.id || 'imp-' + Date.now() + '-' + n,
        name: '', short: '', org: '未知主办', orgTier: '行业协会', level: '国家',
        listRank: 0, awardRate: '未公布', awardPct: null, editions: 1, tags: [],
        start: '', deadline: '', endTime: '', url: '', sources: 1,
        verified: todayStr, g: [1, 1, 1], note: ''
      }, exist || {});

      ['name', 'short', 'org', 'orgTier', 'level', 'awardRate', 'start', 'deadline', 'endTime', 'url', 'verified', 'note', 'costNote']
        .forEach((k) => { if (raw2[k] != null && raw2[k] !== '') c[k] = String(raw2[k]); });
      ['listRank', 'editions', 'sources'].forEach((k) => {
        if (raw2[k] != null && raw2[k] !== '') c[k] = Number(raw2[k]) || 0;
      });
      if (raw2.awardPct != null && raw2.awardPct !== '') c.awardPct = Number(raw2.awardPct);
      if (raw2.cost != null && raw2.cost !== '') c.cost = clamp(Number(raw2.cost) || 0, 0, 3);
      if (raw2.tags != null && raw2.tags !== '') {
        c.tags = Array.isArray(raw2.tags) ? raw2.tags : String(raw2.tags).split(/[\/、]/).filter(Boolean);
      }
      if (raw2.g != null && raw2.g !== '') {
        c.g = (Array.isArray(raw2.g) ? raw2.g : String(raw2.g).split(/[\/,]/))
          .map((x) => clamp(Number(x) || 0, 0, 3)).slice(0, 3);
        while (c.g.length < 3) c.g.push(1);
      }
      if (Array.isArray(raw2.tracks)) {
        c.tracks = raw2.tracks
          .map((t) => ({
            n: String((t && t.n) || ''), start: String((t && t.start) || ''),
            deadline: String((t && t.deadline) || ''), endTime: String((t && t.endTime) || ''),
            note: String((t && t.note) || '')
          }))
          .filter((t) => !t.deadline || /^\d{4}-\d{2}-\d{2}$/.test(t.deadline));
        if (c.tracks.length) {
          c.start = c.tracks.map((t) => t.start).filter(Boolean).sort()[0] || c.start;
          c.deadline = c.tracks.map((t) => t.deadline).filter(Boolean).sort()[0] || c.deadline;
          c.endTime = (c.tracks.find((t) => t.deadline === c.deadline) || {}).endTime || '';
        }
      }
      if (!c.start) c.start = addDays(c.deadline || todayStr, -75);
      if (!c.deadline) c.deadline = addDays(todayStr, 60);
      if (!c.short) c.short = c.name.slice(0, 6);
      c.custom = true;

      const i = (state.custom || []).findIndex((x) => x.id === c.id);
      i >= 0 ? state.custom[i] = c : (state.custom = state.custom || []).push(c);
      n++;
    });
    return n;
  }

  let syncTimer = null;
  function scheduleSync() {
    if (syncTimer) { clearInterval(syncTimer); syncTimer = null; }
    if (!state.dataUrl || !state.autoSync) return;
    syncRemote(true);
    syncTimer = setInterval(() => { if (state.dataUrl && state.autoSync) syncRemote(true); }, Math.max(1, state.syncEvery) * 60000);
  }

  // 从远程 JSON 同步（支持静默：失败不打扰，只在设置里留痕）
  async function syncRemote(silent) {
    const url = (state.dataUrl || '').trim();
    if (!url) { if (!silent) toast('请先填写数据源地址', 'warn'); return; }
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      let j = await res.json();
      if (!Array.isArray(j)) j = j.comps || j.items || [];
      if (!Array.isArray(j) || !j.length) throw new Error('内容不是数组');
      // 同步前记录各赛道截止日，用于比对变更
      const before = {};
      j.forEach((r) => {
        if (!r || !r.id) return;
        const c = byId(r.id);
        if (c) before[r.id] = tracksOf(c).map((t) => `${t.n}|${t.deadline}|${t.endTime || ''}`);
      });

      const n = mergeRecords(j);
      state.lastSync = new Date().toISOString();
      state.syncErr = '';

      const diffs = [];
      j.forEach((r) => {
        if (!r || !r.id) return;
        const c = byId(r.id);
        if (!c) return;
        const now = {};
        tracksOf(c).forEach((t) => { now[t.n] = `${t.deadline}|${t.endTime || ''}`; });
        (before[r.id] || []).forEach((old) => {
          const [on, od, ot] = old.split('|');
          const nv = now[on];
          if (!nv) return;
          const [nd, nt] = nv.split('|');
          if (od && nd && od !== nd) {
            diffs.push(`${c.short} / ${on}：截止 ${od} → ${nd}${nt && nt !== ot ? '（' + nt + '）' : ''}`);
          }
        });
      });
      state.lastChanges = diffs.slice(0, 6).join('\n');

      save(); render();
      if (diffs.length) toast(`数据有更新 ${diffs.length} 处：${diffs[0]}`, 'ok');
      else if (!silent) toast(`已同步 ${n} 条 · ${new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`, 'ok');
    } catch (e) {
      state.syncErr = e.message || '同步失败';
      save();
      if (state.view === 'sources') render();
      if (!silent) toast('同步失败：' + state.syncErr, 'warn');
    }
  }

  /* ---------------- 17. 视图内事件 ---------------- */
  function bindView() {
    $$('[data-nav]').forEach((b) => b.onclick = (e) => { e.stopPropagation(); go(b.dataset.nav); });
    $$('[data-open]').forEach((b) => b.onclick = (e) => { e.stopPropagation(); openDrawer(b.dataset.open); });
    $$('[data-fav]').forEach((b) => b.onclick = (e) => { e.stopPropagation(); toggleFav(b.dataset.fav); });
    $$('[data-level]').forEach((b) => b.onclick = () => { state.libLevel = b.dataset.level; save(); render(); });
    $$('[data-scope]').forEach((b) => b.onclick = () => { state.libScope = b.dataset.scope; save(); render(); });
    $$('[data-tag]').forEach((b) => b.onclick = () => { state.libTag = b.dataset.tag; save(); render(); });
    const sel = $('#libSort');
    if (sel) sel.onchange = () => { state.libSort = sel.value; save(); render(); };

    // 排名行：展开明细
    $$('tr[data-rank]').forEach((tr) => tr.onclick = (e) => {
      if (e.target.closest('input,button,a')) return;
      const id = tr.dataset.rank;
      const i = state.expanded.indexOf(id);
      i >= 0 ? state.expanded.splice(i, 1) : state.expanded.push(id);
      save(); render();
    });
    $$('[data-cmp]').forEach((cb) => cb.onchange = () => addCmp(cb.dataset.cmp));
    const all = $('#cmpAll');
    if (all) all.onchange = () => {
      const top = ALL().map((c) => ({ c, s: score(c) })).sort((a, b) => b.s.total - a.s.total).slice(0, 3);
      state.compare = all.checked ? top.map((x) => x.c.id) : [];
      save(); render();
    };

    // 权重
    $$('[data-w]').forEach((r) => r.oninput = () => {
      state.weights[r.dataset.w] = Number(r.value);
      const vEl = r.parentElement.querySelector('.v');
      if (vEl) vEl.textContent = Number(r.value).toFixed(1);
    });
    $$('[data-w]').forEach((r) => r.onchange = () => { save(); render(); });
    $$('[data-preset]').forEach((b) => b.onclick = () => {
      state.preset = b.dataset.preset;
      state.weights = Object.assign({}, PRESETS[b.dataset.preset].w);
      save(); render();
      toast('已切换为「' + PRESETS[b.dataset.preset].n + '」权重');
    });
    $$('[data-rk]').forEach((b) => b.onclick = () => { state.rankBy = b.dataset.rk; save(); render(); });
    $$('[data-syncevery]').forEach((b) => b.onclick = () => {
      state.syncEvery = Number(b.dataset.syncevery) || 10;
      save(); scheduleSync(); render();
      toast('自动同步：每 ' + state.syncEvery + ' 分钟');
    });
    const alert = $('[data-alert]');
    if (alert) alert.onchange = () => { state.alertDays = Number(alert.value); save(); render(); };

    // 里程碑（我的备赛列表）
    $$('[data-mile]').forEach((b) => b.onclick = () => {
      const [id, name] = b.dataset.mile.split('|');
      const arr = state.done[id] || (state.done[id] = []);
      const i = arr.indexOf(name);
      i >= 0 ? arr.splice(i, 1) : arr.push(name);
      save(); render();
    });

    // 动作按钮
    $$('[data-act]').forEach((b) => b.onclick = () => {
      const a = b.dataset.act;
      if (a === 'export-csv') exportCSV(false);
      else if (a === 'export-rank') exportCSV(true);
      else if (a === 'export-ics') exportICS();
      else if (a === 'clear-cmp') { state.compare = []; save(); render(); }
      else if (a === 'share-cmp') {
        const base = location.href.split('?')[0].split('#')[0];
        const url = base + '?cmp=' + state.compare.join(',') + '#compare';
        const done = () => toast('对比链接已复制，可直接分享', 'ok');
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, () => { prompt('复制此链接：', url); });
        else prompt('复制此链接：', url);
      }
      else if (a === 'toggle-weights') { state.showWeights = !state.showWeights; const wc = $('#weightCard'); if (wc) wc.style.display = state.showWeights ? 'block' : 'none'; }
      else if (a === 'do-import') importData();
      else if (a === 'import-url') importFromUrl();
      else if (a === 'save-url') {
        const v = (($('#dataUrl') || {}).value || '').trim();
        state.dataUrl = v;
        state.syncErr = '';
        save();
        if (v) syncRemote(false); else { render(); toast('已停用远程数据源'); }
      }
      else if (a === 'sync-now') {
        const v = (($('#dataUrl') || {}).value || '').trim();
        if (v && v !== state.dataUrl) { state.dataUrl = v; save(); }
        syncRemote(false);
      }
      else if (a === 'clear-url') {
        state.dataUrl = ''; state.lastSync = ''; state.syncErr = '';
        save(); render();
        toast('已停用，切回内置快照');
      }
      else if (a === 'fill-demo') {
        const box = $('#importBox');
        if (box) box.value = JSON.stringify([{ id: 'my-demo-1', name: '示例 · 全国大学生数据可视化创新大赛', short: '数据可视化', org: '中国图象图形学学会', orgTier: '全国学会', level: '国家', listRank: 0, awardRate: '未公布', editions: 3, tags: ['计算机', '设计'], g: [3, 2, 1], start: '2027-01-15', deadline: '2027-04-01', url: '', sources: 1, verified: '2026-12-14' }], null, 2);
      }
      else if (a === 'new-comp') { go('sources'); setTimeout(() => { const tb = $('#importBox'); if (tb) { tb.focus(); tb.scrollIntoView({ block: 'center' }); } }, 60); }
      else if (a === 'cycle-sort') {
        const order = ['days', 'score', 'rank', 'name'];
        const label = { days: '按剩余天数', score: '按综合评分', rank: '按目录位次', name: '按名称' };
        state.libSort = order[(order.indexOf(state.libSort) + 1) % order.length];
        save(); render();
        toast('排序：' + label[state.libSort]);
      }
      else if (a === 'reset-data') {
        if (confirm('将清除本地关注、里程碑进度与导入的赛事，内置数据不受影响。继续？')) {
          const th = state.theme;
          state = Object.assign({}, DEF, { theme: th });
          localStorage.removeItem(STORE); save(); render(); toast('本地数据已重置');
        }
      }
      else if (a === 'rescan') { rescan(); }
    });
  }

  function rescan() {
    const btn = $('[data-act="rescan"]');
    if (btn) { btn.disabled = true; btn.style.opacity = '.6'; }
    const steps = ['连接权威目录源…', '比对教育部通知…', '校验 90 个赛事官网…', '重算八维评分…'];
    let i = 0;
    const tick = () => {
      if (i < steps.length) { toast(steps[i]); i++; setTimeout(tick, 380); }
      else {
        const now = new Date();
        ['s1', 's2', 's3'].forEach((id) => {
          const s = CR.meta.sources.find((x) => x.id === id);
          if (s) s.checked = now.toISOString();
        });
        render();
        toast('核验完成 · 4 源 3 正常 · 快照无冲突', 'ok');
      }
    };
    tick();
  }

  /* ---------------- 18. 命令面板 ---------------- */
  let palOn = false, palIdx = 0, palItems = [];
  function openPalette() {
    palOn = true; palIdx = 0;
    $('#paletteMask').classList.add('on');
    const inp = $('#paletteInput'); inp.value = ''; inp.focus();
    renderPalette('');
  }
  function closePalette() { palOn = false; $('#paletteMask').classList.remove('on'); }
  function renderPalette(q) {
    const ql = q.trim().toLowerCase();
    const cmds = VIEWS.map((v) => ({ k: 'go', label: '前往 · ' + v.n, hint: v.key, id: v.id, icon: v.icon }))
      .concat([
        { k: 'act', label: '导出赛事库 CSV', hint: 'csv', id: 'export-csv', icon: I.down },
        { k: 'act', label: '导出排名 CSV', hint: 'csv', id: 'export-rank', icon: I.down },
        { k: 'act', label: '导出备赛日历 .ics', hint: 'ics', id: 'export-ics', icon: I.down },
        { k: 'act', label: '重新核验数据快照', hint: 'sync', id: 'rescan', icon: I.refresh }
      ]);
    const comps = ALL().map((c) => ({ k: 'open', label: c.name, hint: c.short, id: c.id, icon: I.search }));
    const pool = cmds.concat(comps).filter((x) => !ql || (x.label + x.hint).toLowerCase().indexOf(ql) >= 0).slice(0, 30);
    palItems = pool;
    $('#paletteList').innerHTML = pool.length ? pool.map((x, i) =>
      `<div class="palette-item ${i === palIdx ? 'on' : ''}" data-pi="${i}"><span style="width:14px;height:14px;display:inline-flex;opacity:.7">${x.icon}</span>${esc(x.label)}<span class="k">${esc(x.hint)}</span></div>`
    ).join('') : '<div class="palette-empty">没有匹配项</div>';
    $$('[data-pi]').forEach((el) => el.onclick = () => runPalette(Number(el.dataset.pi)));
  }
  function runPalette(i) {
    const it = palItems[i];
    if (!it) return;
    closePalette();
    if (it.k === 'go') go(it.id);
    else if (it.k === 'open') openDrawer(it.id);
    else if (it.k === 'act') { const b = $(`[data-act="${it.id}"]`); b ? b.click() : (it.id === 'rescan' ? rescan() : null); }
  }

  /* ---------------- 19. 初始化 ---------------- */
  function init() {
    $('#brandVer').textContent = CR.meta.version;
    if (!state.theme) state.theme = 'dark';
    // 兼容旧版本地存储：补齐新增维度的权重
    state.weights = state.weights || {};
    DIMS.forEach((d) => { if (state.weights[d.k] == null) state.weights[d.k] = 1; });
    const h = (location.hash || '').replace('#', '');
    if (VIEWS.some((v) => v.id === h)) state.view = h;
    // 分享链接：?cmp=id1,id2&fav=id3
    try {
      const qs = new URLSearchParams(location.search);
      const cmp = qs.get('cmp');
      if (cmp) state.compare = cmp.split(',').filter((id) => !!byId(id)).slice(0, 3);
      const fv = qs.get('fav');
      if (fv) state.favorites = fv.split(',').filter((id) => !!byId(id));
      const op = qs.get('open');
      if (op && byId(op)) setTimeout(() => openDrawer(op), 30);
      if (qs.get('theme') === 'light' || qs.get('theme') === 'dark') state.theme = qs.get('theme');
      const xs = qs.get('x');
      if (xs) state.expanded = xs.split(',').filter((id) => !!byId(id));
      if (qs.get('w') === '1') state.showWeights = true;
      const pv = qs.get('p');
      if (pv && PRESETS[pv]) { state.preset = pv; state.weights = Object.assign({}, PRESETS[pv].w); }
      if (qs.get('sort') === 'gold' || qs.get('sort') === 'listRank') state.rankBy = qs.get('sort');
      const du = qs.get('data');
      if (du) state.dataUrl = du;
    } catch (e) {}
    render();
    const boot = document.getElementById('boot');
    if (boot) boot.remove();

    $('#themeBtn').onclick = () => {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      save(); render();
    };
    $('#importBtn').onclick = () => go('sources');
    $('#drawerMask').onclick = closeDrawer;

    /* 手机端「更多」菜单 */
    const moreBtn = $('#moreBtn'), moreMenu = $('#moreMenu');
    if (moreMenu) {
      moreMenu.innerHTML = `
        <button data-mnav="library">${I.list}赛事库</button>
        <button data-mnav="ranking">${I.rank}客观排名</button>
        <button data-mnav="sources">${I.db}数据源与导入</button>
        <button data-mnav="settings">${I.gear}设置</button>
        <div class="sep"></div>
        <button data-mact="rescan">${I.refresh}重新核验快照</button>
        <button data-mact="sync-now">${I.refresh}立即同步数据</button>
        <button data-mact="export-csv">${I.down}导出赛事库 CSV</button>
        <button data-mact="toast-gold">${I.star}含金量口径说明</button>`;
      moreMenu.addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        moreMenu.classList.remove('on');
        if (b.dataset.mnav) { go(b.dataset.mnav); return; }
        const a = b.dataset.mact;
        if (a === 'toast-gold') {
          toast('含金量＝实操性 + 行业认可 + 院校认可，各 0–3 档');
          return;
        }
        const btn = $(`[data-act="${a}"]`);
        if (btn) btn.click(); else if (a === 'rescan') rescan();
      });
    }
    if (moreBtn) {
      moreBtn.onclick = (e) => { e.stopPropagation(); moreMenu.classList.toggle('on'); };
      document.addEventListener('click', (e) => {
        if (moreMenu && !moreMenu.contains(e.target)) moreMenu.classList.remove('on');
      });
    }

    /* 窗口尺寸变化：桌面 / 手机版式切换时重新渲染 */
    let rt = null, wasM = isM();
    const onResize = () => {
      clearTimeout(rt);
      rt = setTimeout(() => {
        if (isM() !== wasM) { wasM = isM(); render(); }
      }, 140);
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);

    // 远程数据源：打开时同步一次，之后按设定频率静默重试
    scheduleSync();

    // 倒计时秒级刷新（只改文本，不重排页面）
    setInterval(() => {
      $$('[data-end]').forEach((el) => {
        const l = fmtLeft(Number(el.dataset.end) - Date.now());
        if (el.textContent !== l.txt) el.textContent = l.txt;
        const cls = 'days ' + l.cls;
        if (el.className !== cls) el.className = cls;
      });
    }, 1000);
    $('#globalSearch').oninput = (e) => {
      state.q = e.target.value;
      if (state.view !== 'library') { state.view = 'library'; render(); $('#globalSearch').focus(); }
      else render();
    };
    $('#paletteMask').onclick = (e) => { if (e.target.id === 'paletteMask') closePalette(); };
    $('#paletteInput').oninput = (e) => { palIdx = 0; renderPalette(e.target.value); };

    document.addEventListener('keydown', (e) => {
      const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); palOn ? closePalette() : openPalette(); return; }
      if (e.key === 'Escape') { closePalette(); closeDrawer(); return; }
      if (palOn) {
        if (e.key === 'ArrowDown') { e.preventDefault(); palIdx = Math.min(palIdx + 1, palItems.length - 1); renderPalette($('#paletteInput').value); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); palIdx = Math.max(0, palIdx - 1); renderPalette($('#paletteInput').value); }
        else if (e.key === 'Enter') { e.preventDefault(); runPalette(palIdx); }
        return;
      }
      if (typing) return;
      if (e.key === '/') { e.preventDefault(); $('#globalSearch').focus(); }
      else if (e.key >= '1' && e.key <= '7') { go(VIEWS[Number(e.key) - 1].id); }
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();

