/**
 * Sweet Fish · browser half.
 * - shell.overlay: the bottom-right mascot (click to speak, collapse to avatar).
 * - settings.section: the Sweet Fish panel (Settings / Personality / Emotion / Memory map).
 * Host half (index.js) owns persona injection and the local state API.
 */
window.__ModuleLoader__.load({
  id: 'dsh-sweet-fish',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const NS = 'sweetfish';
    const LINE_COUNT = 6;

    const zh = {
      name: 'Sweet Fish', hint: '点一下鱼', collapse: '把鱼收起来', expand: '叫鱼出来',
      line0: '……主人。我在。', line1: '我刚醒，还在认识这里。', line2: '你今天，回来得有点晚。',
      line3: '……我还没想好要说什么。', line4: '别光顾着忙，抬头看看我。', line5: '行吧，那就从今天开始。',
      nav_label: 'Sweet Fish', brand_sub: '桌宠 · 性格 · 情绪 · 记忆',
      tab_settings: '设置', tab_personality: '性格', tab_emotion: '情绪', tab_memory: '记忆',
      loading: '正在读取本地数据…', load_error: '读取本地数据失败', retry: '重试', action_failed: '操作没成功，再试一次。',
      settings_hero_title: '把她放在身边', settings_hero_desc: '状态保存在本机；人格与对话上下文会发送给你选择的模型服务商。这里的每个开关都立刻生效。',
      set_show_mascot: '显示桌宠', set_show_mascot_hint: '在界面右下角显示 Sweet Fish 的立绘。',
      set_reduce_motion: '降低动效', set_reduce_motion_hint: '关闭立绘的呼吸浮动动画。',
      set_inject_persona: '注入人格', set_inject_persona_hint: '对话时把当前人格注入系统上下文。关闭后不注入，但人格文件不会被改。',
      settings_saved: '设置已保存，下一回合生效。',
      persona_source: '当前人格来源', source_living: '本机 brain.md（正在长大）', source_bundled: '包内初始种子', data_file: '数据文件', version_label: '插件版本', engine_label: '规则引擎',
      proposal_title: '待确认的 brain.md 成长建议', proposal_desc: '这是鱼想写进自己 brain.md 的内容。只有你点确认后才会追加进去；不确认不会改文件。', proposal_reason: '提议原因', proposal_approve: '确认写入 brain.md', proposal_discard: '丢弃', proposal_saved: '已写入你的 brain.md。', proposal_discarded: '已丢弃这条建议。',
      personality_title: '性格还在长', personality_desc: '从零开始，没有写死的性格。下面记录的是真正被相处塑造出的倾向；还没形成时会显示为未形成。',
      stage_seed: '初始 · 空白', stage_forming: '正在形成', stage_grown: '已长出轮廓',
      traits_title: '性格倾向', confidence: '确信度', not_formed: '尚未形成',
      trait_warmth: '温暖', trait_patience: '耐心', trait_humor: '幽默', trait_curiosity: '好奇', trait_directness: '直接', trait_initiative: '主动', trait_empathy: '共情', trait_creativity: '创造',
      growth_title: '成长记录', growth_empty: '还没有被相处改变的时刻。慢慢来，不用急着变成谁。',
      persona_text_title: '人格原文', persona_text_note: '这是对话时真正会被注入的人格文本，来自上面的来源。',
      emotion_title: '此刻的情绪', emotion_desc: '情绪会来，也会走。它只是此刻的天气，不是性格。',
      emotion_current: '当前状态', emotion_baseline: '还没记录过，先显示基线天气。',
      valence: '愉悦度', arousal: '激活度', energy: '精力',
      mood_checkin_title: '记录此刻的心情', mood_checkin_hint: '选一个最接近的感受，再调一下精力。它会被保存在这台电脑上。',
      mood_calm: '平静', mood_joy: '开心', mood_trust: '安心', mood_anticipation: '期待', mood_sadness: '低落', mood_fear: '不安', mood_anger: '生气', mood_tenderness: '柔软',
      checkin_button: '记下这一刻', checkin_saved: '记下了这一刻。',
      history_title: '情绪天气', history_empty: '还没有情绪记录。',
      memory_title: '记忆库', memory_desc: '只有值得留下的才存进来。每条记忆都带着被记下时的情绪、重要度和标签。',
      memory_add: '记一条', memory_cancel: '取消', memory_form_title: '新记忆', memory_form_edit_title: '编辑记忆',
      mem_title_label: '标题', mem_title_ph: '一句话概括（可留空）', mem_content_label: '内容', mem_content_ph: '发生了什么？当时的感受是什么？',
      mem_kind_label: '类型', mem_tags_label: '标签（用逗号分隔）', mem_tags_ph: '例如：主人，约定', mem_importance_label: '重要度', mem_emotion_label: '关联情绪',
      mem_save: '收藏这条记忆', mem_update: '保存修改', mem_saved: '记忆已收藏。', mem_updated: '记忆已更新。', mem_deleted: '记忆已删除。', mem_recalled: '又想起了一次。',
      mem_delete: '删除', mem_delete_confirm: '确认删除？', mem_recall: '想起一次', memory_edit: '编辑',
      export_title: '导出备份', export_desc: '把本机保存的状态（情绪、性格、记忆、设置）导出成一个 JSON 文件。不包含 brain.md、人格原文或 API 密钥。', export_button: '导出 JSON 备份', export_done: '备份已开始下载。',
      search_ph: '搜索记忆…', filter_all: '全部', memory_empty_title: '还没有记忆', memory_empty_desc: '从第一条开始吧。你可以在这里手记，之后她会在相处中自己挑重要的留下来。',
      memory_no_match: '没有匹配的记忆。', memory_count: '条记忆', memory_select_hint: '点星图上的节点，或从下面的列表里选一条记忆。',
      graph_title: '记忆星图', graph_hint: '节点大小＝重要度，连线＝共同标签。', graph_page_prev: '上一页', graph_page_next: '下一页', memory_list_title: '记忆列表', memory_detail_title: '这条记忆',
      created_at: '记于', tags_label: '标签', importance_label: '重要度', mood_label: '情绪', recall_label: '被想起',
      kind_fact: '事实', kind_event: '事件', kind_preference: '偏好', kind_thought: '想法', kind_moment: '时刻'
    };
    const en = {
      name: 'Sweet Fish', hint: 'Click fish', collapse: 'Tuck fish away', expand: 'Call fish out',
      line0: '...Master. I am here.', line1: 'I just woke up. Still learning this place.', line2: 'You came back a little late today.',
      line3: '...I have not figured out what to say yet.', line4: 'Do not just bury yourself in work. Look at me.', line5: 'Fine. Let us start from today.',
      nav_label: 'Sweet Fish', brand_sub: 'Mascot · Personality · Emotion · Memory',
      tab_settings: 'Settings', tab_personality: 'Personality', tab_emotion: 'Emotion', tab_memory: 'Memory',
      loading: 'Reading local data...', load_error: 'Could not read local data', retry: 'Retry', action_failed: 'That did not work. Please try again.',
      settings_hero_title: 'Keep her close', settings_hero_desc: 'State stays on this computer; persona and conversation context are sent to your selected model provider. Each switch applies right away.',
      set_show_mascot: 'Show mascot', set_show_mascot_hint: 'Show Sweet Fish in the bottom-right corner of the app.',
      set_reduce_motion: 'Reduce motion', set_reduce_motion_hint: 'Turn off the gentle floating animation of the standee.',
      set_inject_persona: 'Inject persona', set_inject_persona_hint: 'Inject the active persona into conversations. Turning this off leaves the persona files untouched.',
      settings_saved: 'Settings saved; they apply from the next assembly.',
      persona_source: 'Active persona source', source_living: 'Local brain.md (living)', source_bundled: 'Bundled seed', data_file: 'Data file', version_label: 'Plugin version', engine_label: 'Rules engine',
      proposal_title: 'Pending brain.md growth proposal', proposal_desc: 'This is what Sweet Fish wants to add to her own brain.md. Nothing is written until you confirm; discarding leaves the file untouched.', proposal_reason: 'Reason', proposal_approve: 'Confirm & append to brain.md', proposal_discard: 'Discard', proposal_saved: 'Appended to your brain.md.', proposal_discarded: 'Proposal discarded.',
      personality_title: 'Personality is still growing', personality_desc: 'Starting from zero, nothing is hard-coded. Here are the tendencies actually shaped by time together; unformed ones stay blank.',
      stage_seed: 'Seed · blank', stage_forming: 'Forming', stage_grown: 'Taking shape',
      traits_title: 'Tendencies', confidence: 'confidence', not_formed: 'not formed yet',
      trait_warmth: 'Warmth', trait_patience: 'Patience', trait_humor: 'Humor', trait_curiosity: 'Curiosity', trait_directness: 'Directness', trait_initiative: 'Initiative', trait_empathy: 'Empathy', trait_creativity: 'Creativity',
      growth_title: 'Growth log', growth_empty: 'No moment has reshaped her yet. Take your time.',
      persona_text_title: 'Persona text', persona_text_note: 'This is the exact persona text injected into conversations, from the source above.',
      emotion_title: 'Right now', emotion_desc: 'Emotions come and go. They are weather, not personality.',
      emotion_current: 'Current state', emotion_baseline: 'Nothing recorded yet; showing the baseline weather.',
      valence: 'Valence', arousal: 'Arousal', energy: 'Energy',
      mood_checkin_title: 'Check in with this moment', mood_checkin_hint: 'Pick the closest feeling and set your energy. It stays on this computer.',
      mood_calm: 'Calm', mood_joy: 'Joy', mood_trust: 'Trust', mood_anticipation: 'Anticipation', mood_sadness: 'Sadness', mood_fear: 'Uneasy', mood_anger: 'Anger', mood_tenderness: 'Tender',
      checkin_button: 'Record this moment', checkin_saved: 'Recorded.',
      history_title: 'Emotional weather', history_empty: 'No emotional check-ins yet.',
      memory_title: 'Memory library', memory_desc: 'Only what is worth keeping gets stored. Each memory carries the mood, importance and tags from when it was written.',
      memory_add: 'New memory', memory_cancel: 'Cancel', memory_form_title: 'New memory', memory_form_edit_title: 'Edit memory',
      mem_title_label: 'Title', mem_title_ph: 'One-line summary (optional)', mem_content_label: 'Content', mem_content_ph: 'What happened? How did it feel?',
      mem_kind_label: 'Kind', mem_tags_label: 'Tags (comma separated)', mem_tags_ph: 'e.g. Master, promise', mem_importance_label: 'Importance', mem_emotion_label: 'Linked mood',
      mem_save: 'Keep this memory', mem_update: 'Save changes', mem_saved: 'Memory saved.', mem_updated: 'Memory updated.', mem_deleted: 'Memory deleted.', mem_recalled: 'Recalled once more.',
      mem_delete: 'Delete', mem_delete_confirm: 'Confirm delete?', mem_recall: 'Recall once', memory_edit: 'Edit',
      export_title: 'Export backup', export_desc: 'Export the state stored on this computer (emotion, personality, memories, settings) as a JSON file. It does not include brain.md, persona text or API keys.', export_button: 'Download JSON backup', export_done: 'Backup download started.',
      search_ph: 'Search memories...', filter_all: 'All', memory_empty_title: 'No memories yet', memory_empty_desc: 'Start with the first one. You can write it here; later she will choose what matters by herself.',
      memory_no_match: 'No matching memories.', memory_count: 'memories', memory_select_hint: 'Click a node in the map or pick a memory from the list.',
      graph_title: 'Memory map', graph_hint: 'Node size = importance; links = shared tags.', graph_page_prev: 'Prev', graph_page_next: 'Next', memory_list_title: 'Memories', memory_detail_title: 'Selected memory',
      created_at: 'Created', tags_label: 'Tags', importance_label: 'Importance', mood_label: 'Mood', recall_label: 'Recalled',
      kind_fact: 'Fact', kind_event: 'Event', kind_preference: 'Preference', kind_thought: 'Thought', kind_moment: 'Moment'
    };

    const STANDEE = '__STANDEE_DATA_URI__';
    const AVATAR = '__AVATAR_DATA_URI__';
    const DEFAULT_SETTINGS = { showMascot: true, reduceMotion: false, injectPersona: true };
    // UI styling only. The actual IDs/order come from the Rust rules via meta.rules.
    const MOOD_STYLES = {
      calm: { key: 'mood_calm', color: '#7dd3fc' },
      joy: { key: 'mood_joy', color: '#fbbf24' },
      trust: { key: 'mood_trust', color: '#4ade80' },
      anticipation: { key: 'mood_anticipation', color: '#fb923c' },
      sadness: { key: 'mood_sadness', color: '#818cf8' },
      fear: { key: 'mood_fear', color: '#a78bfa' },
      anger: { key: 'mood_anger', color: '#fb7185' },
      tenderness: { key: 'mood_tenderness', color: '#f9a8d4' }
    };
    const KIND_STYLES = {
      fact: { key: 'kind_fact', color: '#60a5fa' },
      event: { key: 'kind_event', color: '#c084fc' },
      preference: { key: 'kind_preference', color: '#2dd4bf' },
      thought: { key: 'kind_thought', color: '#fbbf24' },
      moment: { key: 'kind_moment', color: '#fb7185' }
    };
    const FALLBACK_MOOD_COLORS = ['#7dd3fc', '#4ade80', '#fbbf24', '#fb923c', '#818cf8', '#a78bfa', '#fb7185', '#f9a8d4'];
    const FALLBACK_KIND_COLORS = ['#60a5fa', '#c084fc', '#2dd4bf', '#fbbf24', '#fb7185'];
    function listFromRules(ids, styles, prefix, fallbackColors) {
      return ids.map(function (id, index) {
        const style = styles[id];
        return { id: id, key: style ? style.key : prefix + id, color: style ? style.color : fallbackColors[index % fallbackColors.length] };
      });
    }
    let MOODS = listFromRules(Object.keys(MOOD_STYLES), MOOD_STYLES, 'mood_', FALLBACK_MOOD_COLORS);
    let KINDS = listFromRules(Object.keys(KIND_STYLES), KIND_STYLES, 'kind_', FALLBACK_KIND_COLORS);
    function applyRuleLists(meta) {
      const rules = meta && meta.rules;
      if (rules && Array.isArray(rules.moods) && rules.moods.length) MOODS = listFromRules(rules.moods, MOOD_STYLES, 'mood_', FALLBACK_MOOD_COLORS);
      if (rules && Array.isArray(rules.memoryKinds) && rules.memoryKinds.length) KINDS = listFromRules(rules.memoryKinds, KIND_STYLES, 'kind_', FALLBACK_KIND_COLORS);
    }
    function moodById(id) { return MOODS.find(function (m) { return m.id === id; }) || { id: id, key: 'mood_' + id, color: FALLBACK_MOOD_COLORS[0] }; }
    function kindById(id) { return KINDS.find(function (k) { return k.id === id; }) || { id: id, key: 'kind_' + id, color: FALLBACK_KIND_COLORS[0] }; }

    const CSS = [
      '@keyframes sweetfish-bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-5px)}}',
      '.sweetfish-standee{animation:sweetfish-bob 4.6s ease-in-out infinite}',
      '.sweetfish-standee:hover .sweetfish-img{filter:drop-shadow(0 8px 16px rgba(46,104,214,.42)) brightness(1.04)}',
      '@media (prefers-reduced-motion: reduce){.sweetfish-standee{animation:none}}'
    ].join('\\n');

    const PANEL_CSS = `
.sf-root{display:flex;flex-direction:column;gap:16px;color:var(--dsw-alias-label-primary,#f1f5f9);font-size:13px;line-height:1.55;padding:2px 0 30px;max-width:1040px;min-width:0;}
.sf-header{display:flex;align-items:flex-start;justify-content:space-between;gap:14px;flex-wrap:wrap;}
.sf-title{font-size:23px;font-weight:760;letter-spacing:-.01em;line-height:1.2;}
.sf-sub{color:var(--dsw-alias-label-secondary,#94a3b8);font-size:12px;margin-top:5px;}
.sf-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:9px;}
.sf-chip{display:inline-flex;align-items:center;gap:5px;padding:3px 9px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1,rgba(148,163,184,.3));background:var(--dsw-alias-bg-layer-2,#1b2435);font-size:11.5px;color:var(--dsw-alias-label-secondary,#a8b3c5);}
.sf-tabs{display:flex;gap:4px;padding:4px;border-radius:12px;border:1px solid var(--dsw-alias-border-l1,rgba(148,163,184,.28));background:var(--dsw-alias-bg-layer-2,#161e2d);width:fit-content;max-width:100%;overflow:auto;}
.sf-tab{appearance:none;border:0;background:transparent;color:var(--dsw-alias-label-secondary,#9aa6b8);padding:7px 16px;border-radius:9px;font:inherit;font-weight:600;cursor:pointer;white-space:nowrap;}
.sf-tab:hover{color:var(--dsw-alias-label-primary,#f1f5f9);}
.sf-tab[aria-selected="true"]{color:var(--dsw-alias-label-primary,#f1f5f9);background:var(--dsw-alias-bg-layer-1,#22304a);box-shadow:0 2px 8px rgba(0,0,0,.2);}
.sf-card{border:1px solid var(--dsw-alias-border-l1,rgba(148,163,184,.26));border-radius:16px;background:var(--dsw-alias-bg-layer-1,#141c2b);padding:16px 18px;min-width:0;}
.sf-card-title{margin:0 0 4px;font-size:15px;font-weight:660;}
.sf-card-desc{margin:0 0 12px;color:var(--dsw-alias-label-secondary,#9aa6b8);font-size:12.5px;}
.sf-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(270px,1fr));gap:12px;align-items:start;}
.sf-row{display:flex;align-items:center;justify-content:space-between;gap:18px;padding:13px 0;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(148,163,184,.16));}
.sf-row:last-child{border-bottom:0;padding-bottom:2px;}
.sf-row-title{font-weight:600;}
.sf-row-hint{color:var(--dsw-alias-label-secondary,#9aa6b8);font-size:12px;margin-top:2px;}
.sf-switch{position:relative;flex:0 0 auto;width:44px;height:25px;padding:0;border-radius:999px;border:1px solid var(--dsw-alias-border-l2,rgba(148,163,184,.45));background:var(--dsw-alias-bg-layer-2,#2a364b);cursor:pointer;transition:background .18s,border-color .18s;}
.sf-switch::after{content:"";position:absolute;top:2px;left:2px;width:19px;height:19px;border-radius:50%;background:var(--dsw-alias-label-secondary,#94a3b8);transition:transform .18s,background .18s;}
.sf-switch[aria-checked="true"]{background:var(--dsw-alias-brand-primary,#3b82f6);border-color:transparent;}
.sf-switch[aria-checked="true"]::after{transform:translateX(19px);background:#fff;}
.sf-switch:disabled{opacity:.55;cursor:default;}
.sf-info{display:flex;flex-direction:column;gap:9px;}
.sf-info-row{display:flex;gap:12px;justify-content:space-between;align-items:flex-start;font-size:12.5px;}
.sf-info-label{color:var(--dsw-alias-label-secondary,#9aa6b8);flex:0 0 auto;}
.sf-info-value{text-align:right;word-break:break-all;font-family:var(--dsw-font-family-mono,ui-monospace,Consolas,monospace);font-size:11.5px;}
.sf-btn{appearance:none;border:1px solid var(--dsw-alias-border-l2,rgba(148,163,184,.4));background:var(--dsw-alias-bg-layer-2,#1d283b);color:var(--dsw-alias-label-primary,#f1f5f9);padding:7px 13px;border-radius:9px;font:inherit;font-weight:600;cursor:pointer;white-space:nowrap;}
.sf-btn:hover{border-color:var(--dsw-alias-brand-primary,#60a5fa);}
.sf-btn:disabled{opacity:.5;cursor:default;}
.sf-btn-primary{background:var(--dsw-alias-brand-primary,#3b82f6);border-color:transparent;color:#fff;}
.sf-btn-danger{color:var(--dsw-alias-state-error-primary,#f87171);border-color:var(--dsw-alias-state-error-primary,rgba(248,113,113,.5));}
.sf-btn-ghost{border-color:transparent;background:transparent;color:var(--dsw-alias-label-secondary,#9aa6b8);}
.sf-flash{padding:9px 12px;border-radius:10px;border:1px solid var(--dsw-alias-border-l1,rgba(148,163,184,.25));font-size:12.5px;background:var(--dsw-alias-bg-layer-2,#1b2435);}
.sf-flash-ok{color:var(--dsw-alias-state-success-primary,#4ade80);}
.sf-flash-err{color:var(--dsw-alias-state-error-primary,#f87171);}
.sf-empty{padding:24px 12px;text-align:center;color:var(--dsw-alias-label-secondary,#9aa6b8);}
.sf-empty-title{font-weight:650;color:var(--dsw-alias-label-primary,#e2e8f0);margin-bottom:4px;}
.sf-badge{display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border-radius:999px;background:var(--dsw-alias-bg-layer-2,#1f2a3e);border:1px solid var(--dsw-alias-border-l1,rgba(148,163,184,.25));font-size:11px;color:var(--dsw-alias-label-secondary,#a8b3c5);}
.sf-dot{display:inline-block;width:8px;height:8px;border-radius:50%;flex:0 0 auto;}
.sf-trait{padding:9px 0;}
.sf-trait-head{display:flex;justify-content:space-between;gap:10px;font-size:12.5px;margin-bottom:5px;}
.sf-trait-track{height:7px;border-radius:999px;background:var(--dsw-alias-bg-layer-2,#233047);overflow:hidden;}
.sf-trait-fill{height:100%;border-radius:999px;background:linear-gradient(90deg,var(--dsw-alias-brand-primary,#3b82f6),#7dd3fc);transition:width .25s;}
.sf-trait-unformed .sf-trait-fill{background:var(--dsw-alias-label-secondary,#64748b);opacity:.35;}
.sf-trait-unformed .sf-trait-head{color:var(--dsw-alias-label-secondary,#94a3b8);}
.sf-trait-meta{color:var(--dsw-alias-label-secondary,#94a3b8);font-size:11px;}
.sf-pre{margin:10px 0 0;padding:12px 14px;border-radius:12px;border:1px solid var(--dsw-alias-border-l1,rgba(148,163,184,.22));background:var(--dsw-alias-bg-layer-2,#111827);white-space:pre-wrap;word-break:break-word;font-family:inherit;font-size:12.5px;line-height:1.7;max-height:260px;overflow:auto;color:var(--dsw-alias-label-primary,#e2e8f0);}
.sf-ledger{display:flex;flex-direction:column;gap:8px;}
.sf-ledger-item{display:flex;gap:10px;align-items:flex-start;padding:9px 11px;border-radius:11px;border:1px solid var(--dsw-alias-border-l1,rgba(148,163,184,.2));background:var(--dsw-alias-bg-layer-2,rgba(30,41,59,.55));}
.sf-ledger-main{flex:1;min-width:0;}
.sf-ledger-title{font-weight:600;font-size:12.5px;}
.sf-ledger-sub{color:var(--dsw-alias-label-secondary,#94a3b8);font-size:11.5px;margin-top:2px;}
.sf-orb-wrap{display:flex;align-items:center;gap:18px;flex-wrap:wrap;}
.sf-orb{width:116px;height:116px;border-radius:50%;display:flex;align-items:center;justify-content:center;padding:7px;flex:0 0 auto;box-shadow:0 0 36px rgba(56,189,248,.16);}
.sf-orb-inner{width:100%;height:100%;box-sizing:border-box;border-radius:50%;background:var(--dsw-alias-bg-layer-1,#101827);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;border:1px solid var(--dsw-alias-border-l1,rgba(148,163,184,.25));}
.sf-orb-label{font-size:18px;font-weight:720;}
.sf-orb-sub{font-size:11px;color:var(--dsw-alias-label-secondary,#94a3b8);}
.sf-meters{flex:1;min-width:200px;display:flex;flex-direction:column;gap:9px;}
.sf-meter-head{display:flex;justify-content:space-between;font-size:12px;margin-bottom:3px;color:var(--dsw-alias-label-secondary,#a8b3c5);}
.sf-meter-track{height:7px;border-radius:999px;background:var(--dsw-alias-bg-layer-2,#233047);overflow:hidden;}
.sf-meter-fill{height:100%;border-radius:999px;background:linear-gradient(90deg,var(--dsw-alias-brand-primary,#38bdf8),#a78bfa);}
.sf-palette{display:flex;flex-wrap:wrap;gap:7px;margin:10px 0 12px;}
.sf-mood-btn{appearance:none;border:1px solid var(--dsw-alias-border-l1,rgba(148,163,184,.28));background:var(--dsw-alias-bg-layer-2,#1b263b);color:var(--dsw-alias-label-secondary,#a8b3c5);border-radius:999px;padding:6px 12px;cursor:pointer;font:inherit;font-size:12.5px;display:inline-flex;align-items:center;gap:6px;}
.sf-mood-btn:hover{color:var(--dsw-alias-label-primary,#f1f5f9);}
.sf-mood-btn[aria-pressed="true"]{border-color:var(--dsw-alias-brand-primary,#60a5fa);color:var(--dsw-alias-label-primary,#f1f5f9);background:var(--dsw-alias-bg-layer-1,#27364d);}
.sf-range-row{display:flex;align-items:center;gap:12px;margin:6px 0 12px;}
.sf-range-row input[type=range]{flex:1;accent-color:var(--dsw-alias-brand-primary,#3b82f6);}
.sf-form{display:flex;flex-direction:column;gap:11px;}
.sf-field{display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--dsw-alias-label-secondary,#a8b3c5);}
.sf-input,.sf-textarea,.sf-select{width:100%;box-sizing:border-box;border:1px solid var(--dsw-alias-border-l1,rgba(148,163,184,.32));border-radius:9px;background:var(--dsw-alias-bg-layer-2,#111c2e);color:var(--dsw-alias-label-primary,#f1f5f9);font:inherit;font-size:13px;padding:8px 10px;outline:none;color-scheme:light dark;}
.sf-input:focus,.sf-textarea:focus,.sf-select:focus{border-color:var(--dsw-alias-brand-primary,#60a5fa);}
.sf-textarea{min-height:74px;resize:vertical;}
.sf-form-row{display:flex;gap:12px;flex-wrap:wrap;align-items:flex-end;}
.sf-form-row .sf-field{flex:1;min-width:130px;}
.sf-form-actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap;}
.sf-toolbar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:11px;}
.sf-toolbar .sf-input{flex:1;min-width:150px;}
.sf-filters{display:flex;gap:5px;flex-wrap:wrap;}
.sf-filter{appearance:none;border:1px solid var(--dsw-alias-border-l1,rgba(148,163,184,.28));background:transparent;color:var(--dsw-alias-label-secondary,#a8b3c5);border-radius:999px;padding:4px 10px;font:inherit;font-size:11.5px;cursor:pointer;}
.sf-filter[aria-pressed="true"]{background:var(--dsw-alias-brand-primary,#3b82f6);border-color:transparent;color:#fff;}
.sf-memory-layout{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(250px,.8fr);gap:12px;align-items:start;}
@media (max-width:760px){.sf-memory-layout{grid-template-columns:1fr;}}
.sf-graph-card{padding:10px 10px 6px;border:1px solid var(--dsw-alias-border-l1,rgba(148,163,184,.22));border-radius:14px;background:radial-gradient(circle at 50% 44%,rgba(56,189,248,.12),transparent 58%),var(--dsw-alias-bg-layer-2,rgba(12,22,38,.55));overflow:hidden;}
.sf-graph{display:block;width:100%;height:auto;min-height:260px;}
.sf-graph-hint{font-size:11.5px;color:var(--dsw-alias-label-secondary,#94a3b8);padding:0 6px 6px;}
.sf-graph-page{appearance:none;border:1px solid var(--dsw-alias-border-l1,rgba(148,163,184,.3));background:transparent;color:inherit;border-radius:7px;padding:2px 8px;font:inherit;font-size:11px;cursor:pointer;}
.sf-graph-page:disabled{opacity:.4;cursor:default;}
.sf-mem-list{display:flex;flex-direction:column;gap:6px;max-height:300px;overflow:auto;padding-right:2px;}
.sf-mem-row{display:flex;align-items:center;gap:8px;width:100%;text-align:left;appearance:none;border:1px solid transparent;background:transparent;color:inherit;border-radius:10px;padding:7px 8px;cursor:pointer;font:inherit;}
.sf-mem-row:hover{background:var(--dsw-alias-bg-layer-2,rgba(148,163,184,.08));}
.sf-mem-row[aria-current="true"]{border-color:var(--dsw-alias-brand-primary,#60a5fa);background:var(--dsw-alias-bg-layer-2,rgba(59,130,246,.14));}
.sf-mem-row-main{flex:1;min-width:0;}
.sf-mem-row-title{font-weight:600;font-size:12.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.sf-mem-row-sub{color:var(--dsw-alias-label-secondary,#94a3b8);font-size:11px;margin-top:1px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.sf-detail-content{white-space:pre-wrap;word-break:break-word;font-size:12.5px;line-height:1.65;margin:9px 0 10px;}
.sf-detail-meta{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px;}
.sf-tag{display:inline-flex;padding:1px 7px;border-radius:6px;background:var(--dsw-alias-bg-layer-2,#22304a);font-size:11px;color:var(--dsw-alias-label-secondary,#a8b3c5);}
.sf-importance{letter-spacing:1px;color:#fbbf24;font-size:12px;}
.sf-small{font-size:11.5px;color:var(--dsw-alias-label-secondary,#94a3b8);}
.sf-row-actions{display:flex;gap:7px;flex-wrap:wrap;align-items:center;}
.sf-error{padding:16px;border-radius:12px;border:1px solid var(--dsw-alias-state-error-primary,rgba(248,113,113,.5));color:var(--dsw-alias-state-error-primary,#f87171);background:var(--dsw-alias-bg-layer-1,#141c2b);white-space:pre-wrap;}
.sf-page{height:100%;overflow:auto;padding:26px 34px 46px;box-sizing:border-box;}
.sf-page .sf-root{margin:0 auto;}
`;

    function apiFetch(path, options) {
      const opts = Object.assign({ cache: 'no-store' }, options || {});
      return fetch('/api/sweet-fish' + path, opts).then(function (res) {
        return res.text().then(function (text) {
          let data = {};
          try { data = text ? JSON.parse(text) : {}; } catch (e) { data = {}; }
          if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
          return data;
        });
      });
    }
    function postJson(path, body) {
      return apiFetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
    }
    function notifyChanged() {
      try { window.dispatchEvent(new Event('sweetfish:state-changed')); } catch (e) { /* ignore */ }
    }
    function readCollapsed() {
      try { return window.localStorage.getItem('sweetfish.mascot.collapsed') === '1'; } catch (e) { return false; }
    }
    function writeCollapsed(v) {
      try { window.localStorage.setItem('sweetfish.mascot.collapsed', v ? '1' : '0'); } catch (e) { /* ignore */ }
    }
    function readCachedSettings() {
      try {
        const raw = window.localStorage.getItem('sweetfish.settings');
        if (raw) {
          const s = JSON.parse(raw);
          return { showMascot: s.showMascot !== false, reduceMotion: s.reduceMotion === true, injectPersona: s.injectPersona !== false };
        }
      } catch (e) { /* ignore */ }
      return DEFAULT_SETTINGS;
    }
    function cacheSettings(s) {
      try { window.localStorage.setItem('sweetfish.settings', JSON.stringify(s)); } catch (e) { /* ignore */ }
    }
    function fmtTime(iso) {
      if (!iso) return '—';
      try { return new Date(iso).toLocaleString(); } catch (e) { return String(iso); }
    }
    function truncate(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n) + '…' : s; }

    function Mascot(props) {
      const t = props.t;
      const [settings, setSettings] = React.useState(readCachedSettings);
      const [collapsed, setCollapsed] = React.useState(readCollapsed);
      const [line, setLine] = React.useState(-1);
      const timerRef = React.useRef(null);

      React.useEffect(function () {
        let alive = true;
        const loadSettings = function () {
          apiFetch('/state').then(function (payload) {
            if (!alive || !payload || !payload.state || !payload.state.settings) return;
            const s = payload.state.settings;
            setSettings(s); cacheSettings(s);
            if (s.showMascot === false) setLine(-1);
          }).catch(function () { /* keep local cache */ });
        };
        loadSettings();
        const onChange = function () { loadSettings(); };
        window.addEventListener('sweetfish:state-changed', onChange);
        return function () {
          alive = false;
          window.removeEventListener('sweetfish:state-changed', onChange);
          if (timerRef.current) clearTimeout(timerRef.current);
        };
      }, []);

      if (settings.showMascot === false) return null;

      const speak = function () {
        setLine(function (prev) { return (prev + 1) % LINE_COUNT; });
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(function () { setLine(-1); }, 9000);
      };
      const toggleCollapse = function () {
        setCollapsed(function (prev) {
          const next = !prev;
          writeCollapsed(next);
          if (next) setLine(-1);
          return next;
        });
      };

      const bubbleText = line >= 0 ? t('line' + line) : '';
      const bubble = line >= 0 && !collapsed
        ? h('div', {
            role: 'status', 'aria-live': 'polite',
            style: {
              position: 'relative', maxWidth: 228, minWidth: 140, padding: '9px 12px 10px', borderRadius: 14,
              background: 'var(--dsw-alias-bg-layer-2, #1e2638)', color: 'var(--dsw-alias-label-primary, #f2f4f8)',
              border: '1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.35))', boxShadow: '0 10px 28px rgba(0,0,0,.28)',
              fontSize: 13, lineHeight: 1.55, textAlign: 'left', wordBreak: 'break-word', pointerEvents: 'auto'
            }
          },
          h('div', { style: { fontSize: 11, opacity: 0.7, marginBottom: 2, letterSpacing: '0.02em' } }, t('name')),
          h('div', null, bubbleText)
        )
        : null;

      const mainButton = collapsed
        ? h('button', {
            type: 'button', onClick: toggleCollapse, title: t('expand'), 'aria-label': t('expand'),
            style: { display: 'block', width: 56, height: 56, padding: 0, cursor: 'pointer', borderRadius: '50%', overflow: 'hidden', border: '2px solid rgba(124,200,245,.85)', background: '#1b2a4a', boxShadow: '0 6px 16px rgba(0,0,0,.28)' }
          }, h('img', { src: AVATAR, alt: t('name'), width: 56, height: 56, draggable: false, style: { display: 'block', width: 56, height: 56, objectFit: 'cover' } }))
        : h('button', {
            type: 'button', className: 'sweetfish-standee', onClick: speak, title: t('hint'), 'aria-label': t('name') + ' · ' + t('hint'),
            style: { display: 'block', padding: 0, border: 'none', background: 'transparent', cursor: 'pointer', lineHeight: 0, width: 150, animation: settings.reduceMotion ? 'none' : undefined }
          }, h('img', {
            src: STANDEE, alt: t('name'), draggable: false, className: 'sweetfish-img',
            style: { display: 'block', width: 150, height: 'auto', filter: 'drop-shadow(0 6px 10px rgba(0,0,0,.26))', transition: 'filter .18s ease' }
          }));

      const toggleBtn = collapsed ? null : h('button', {
        type: 'button', onClick: function (ev) { ev.stopPropagation(); toggleCollapse(); }, title: t('collapse'), 'aria-label': t('collapse'),
        style: { position: 'absolute', top: -2, right: -6, width: 22, height: 22, padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: '50%', cursor: 'pointer', fontSize: 13, lineHeight: 1, color: 'var(--dsw-alias-label-secondary, #8a93a5)', background: 'var(--dsw-alias-bg-layer-2, rgba(30,38,56,.9))', border: '1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.35))' }
      }, '–');

      return h(React.Fragment, null,
        h('style', null, CSS),
        h('div', { style: { position: 'fixed', right: 14, bottom: 66, zIndex: 10030, display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6, pointerEvents: 'none', fontFamily: 'inherit' } },
          bubble,
          h('div', { style: { position: 'relative', pointerEvents: 'auto' } }, mainButton, toggleBtn)
        )
      );
    }

    /* -------------------------------------------------------------- panel bits */

    function SwitchRow(props) {
      return h('div', { className: 'sf-row' },
        h('div', null,
          h('div', { className: 'sf-row-title' }, props.title),
          h('div', { className: 'sf-row-hint' }, props.hint)
        ),
        h('button', { type: 'button', className: 'sf-switch', role: 'switch', 'aria-checked': props.checked ? 'true' : 'false', 'aria-label': props.title, disabled: props.disabled, onClick: props.onToggle })
      );
    }

    function SettingsPane(props) {
      const t = props.t, data = props.data, meta = props.meta, busy = props.busy;
      const settings = data.state.settings;
      const rows = [
        ['showMascot', t('set_show_mascot'), t('set_show_mascot_hint')],
        ['reduceMotion', t('set_reduce_motion'), t('set_reduce_motion_hint')],
        ['injectPersona', t('set_inject_persona'), t('set_inject_persona_hint')]
      ];
      return h('div', { className: 'sf-grid' },
        h('div', { className: 'sf-card' },
          h('h3', { className: 'sf-card-title' }, t('settings_hero_title')),
          h('p', { className: 'sf-card-desc' }, t('settings_hero_desc')),
          rows.map(function (row) {
            return h(SwitchRow, { key: row[0], title: row[1], hint: row[2], checked: settings[row[0]] !== false, disabled: Boolean(busy), onToggle: function () { props.onSetting(row[0], settings[row[0]] !== false); } });
          })
        ),
        h('div', { className: 'sf-card' },
          h('h3', { className: 'sf-card-title' }, t('nav_label')),
          h('div', { className: 'sf-info' },
            h('div', { className: 'sf-info-row' }, h('span', { className: 'sf-info-label' }, t('persona_source')), h('span', { className: 'sf-info-value' }, meta.personaSource === 'living' ? t('source_living') : t('source_bundled'))),
            h('div', { className: 'sf-info-row' }, h('span', { className: 'sf-info-label' }, t('version_label')), h('span', { className: 'sf-info-value' }, 'v' + meta.version)),
            h('div', { className: 'sf-info-row' }, h('span', { className: 'sf-info-label' }, t('engine_label')), h('span', { className: 'sf-info-value' }, (meta.engine && meta.engine.name ? meta.engine.name : 'sweetfish-engine') + ' v' + (meta.engine && meta.engine.version ? meta.engine.version : '?') + ' · ' + (meta.engine && meta.engine.runtime ? meta.engine.runtime : 'wasm') + ' · ruleset ' + (meta.engine && meta.engine.ruleset != null ? meta.engine.ruleset : '?'))),
            h('div', { className: 'sf-info-row' }, h('span', { className: 'sf-info-label' }, t('data_file')), h('span', { className: 'sf-info-value' }, meta.dataPath))
          ),
          h('div', { style: { marginTop: 12 } }, h('div', { className: 'sf-info-row' }, h('span', { className: 'sf-info-label' }, t('persona_text_title')), h('span', { className: 'sf-info-value' }, meta.personaPath)))
        ),
        h('div', { className: 'sf-card' },
          h('h3', { className: 'sf-card-title' }, t('export_title')),
          h('p', { className: 'sf-card-desc' }, t('export_desc')),
          h('button', { type: 'button', className: 'sf-btn sf-btn-primary', disabled: Boolean(busy), onClick: props.onExport }, t('export_button'))
        )
      );
    }

    function PersonalityPane(props) {
      const t = props.t, data = props.data, meta = props.meta;
      const p = data.state.personality;
      const stageKey = p.stage === 'grown' ? 'stage_grown' : p.stage === 'forming' ? 'stage_forming' : 'stage_seed';
      return h('div', { className: 'sf-grid' },
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 } },
          h('div', { className: 'sf-card' },
            h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' } },
              h('h3', { className: 'sf-card-title' }, t('personality_title')),
              h('span', { className: 'sf-badge' }, t(stageKey))
            ),
            h('p', { className: 'sf-card-desc' }, t('personality_desc')),
            p.summary ? h('div', { className: 'sf-small', style: { marginBottom: 8 } }, p.summary) : null,
            h('div', { style: { marginTop: 4 } },
              h('div', { className: 'sf-small', style: { fontWeight: 650, color: 'var(--dsw-alias-label-primary,#e2e8f0)' } }, t('traits_title')),
              p.traits.map(function (trait) {
                const formed = trait.confidence > 0;
                const pct = Math.round(trait.value * 100);
                return h('div', { key: trait.id, className: 'sf-trait' + (formed ? '' : ' sf-trait-unformed') },
                  h('div', { className: 'sf-trait-head' },
                    h('span', null, t('trait_' + trait.id)),
                    h('span', null, formed ? pct + '%' : t('not_formed'))
                  ),
                  h('div', { className: 'sf-trait-track' }, h('div', { className: 'sf-trait-fill', style: { width: pct + '%' } })),
                  formed ? h('div', { className: 'sf-trait-meta', style: { marginTop: 3 } }, t('confidence') + ' ' + Math.round(trait.confidence * 100) + '%') : null
                );
              })
            )
          ),
          h('div', { className: 'sf-card' },
            h('h3', { className: 'sf-card-title' }, t('growth_title')),
            p.history.length === 0
              ? h('div', { className: 'sf-empty' }, h('div', { className: 'sf-empty-title' }, t('growth_empty')))
              : h('div', { className: 'sf-ledger' }, p.history.slice().reverse().map(function (item, i) {
                  return h('div', { key: item.at || i, className: 'sf-ledger-item' }, h('div', { className: 'sf-ledger-main' }, h('div', { className: 'sf-ledger-title' }, item.title || item.note || ''), h('div', { className: 'sf-ledger-sub' }, fmtTime(item.at))));
                }))
          )
        ),
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 } },
          meta.brainProposal ? h('div', { className: 'sf-card' },
            h('h3', { className: 'sf-card-title' }, t('proposal_title')),
            h('p', { className: 'sf-card-desc' }, t('proposal_desc')),
            meta.brainProposal.reason ? h('div', { className: 'sf-small', style: { marginBottom: 6 } }, t('proposal_reason') + ': ' + meta.brainProposal.reason) : null,
            h('pre', { className: 'sf-pre' }, meta.brainProposal.text || ''),
            h('div', { className: 'sf-form-actions', style: { marginTop: 10 } },
              h('button', { type: 'button', className: 'sf-btn sf-btn-primary', disabled: Boolean(props.busy), onClick: props.onApproveProposal }, t('proposal_approve')),
              h('button', { type: 'button', className: 'sf-btn sf-btn-ghost', disabled: Boolean(props.busy), onClick: props.onDiscardProposal }, t('proposal_discard'))
            )
          ) : null,
          h('div', { className: 'sf-card' },
            h('h3', { className: 'sf-card-title' }, t('persona_text_title')),
            h('p', { className: 'sf-card-desc' }, t('persona_text_note')),
            h('div', { style: { marginBottom: 8 } }, h('span', { className: 'sf-badge' }, meta.personaSource === 'living' ? t('source_living') : t('source_bundled'))),
            h('pre', { className: 'sf-pre' }, meta.personaText || '')
          )
        )
      );
    }

    function EmotionPane(props) {
      const t = props.t, data = props.data;
      const em = data.state.emotion;
      const cur = em.current;
      const mood = moodById(cur.id);
      const pctVal = Math.round(((cur.valence + 1) / 2) * 100);
      const pctA = Math.round(cur.arousal * 100);
      const pctE = Math.round(cur.energy * 100);
      const orbBg = 'conic-gradient(' + mood.color + ' 0% ' + pctE + '%, var(--dsw-alias-bg-layer-2,#1f2a3e) ' + pctE + '% 100%)';
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 } },
        h('div', { className: 'sf-grid' },
          h('div', { className: 'sf-card' },
            h('h3', { className: 'sf-card-title' }, t('emotion_title')),
            h('p', { className: 'sf-card-desc' }, t('emotion_desc')),
            h('div', { className: 'sf-orb-wrap' },
              h('div', { className: 'sf-orb', style: { background: orbBg } },
                h('div', { className: 'sf-orb-inner' },
                  h('div', { style: { width: 10, height: 10, borderRadius: '50%', background: mood.color, marginBottom: 2 } }),
                  h('div', { className: 'sf-orb-label' }, t(mood.key)),
                  h('div', { className: 'sf-orb-sub' }, pctE + '% ' + t('energy'))
                )
              ),
              h('div', { className: 'sf-meters' },
                h('div', null, h('div', { className: 'sf-meter-head' }, h('span', null, t('valence')), h('span', null, (cur.valence >= 0 ? '+' : '') + cur.valence.toFixed(2))), h('div', { className: 'sf-meter-track' }, h('div', { className: 'sf-meter-fill', style: { width: pctVal + '%' } }))),
                h('div', null, h('div', { className: 'sf-meter-head' }, h('span', null, t('arousal')), h('span', null, pctA + '%')), h('div', { className: 'sf-meter-track' }, h('div', { className: 'sf-meter-fill', style: { width: pctA + '%' } }))),
                h('div', null, h('div', { className: 'sf-meter-head' }, h('span', null, t('energy')), h('span', null, pctE + '%')), h('div', { className: 'sf-meter-track' }, h('div', { className: 'sf-meter-fill', style: { width: pctE + '%' } })))
              )
            ),
            h('div', { className: 'sf-small', style: { marginTop: 12 } }, cur.updatedAt ? t('emotion_current') + ' · ' + fmtTime(cur.updatedAt) : t('emotion_baseline'))
          ),
          h('div', { className: 'sf-card' },
            h('h3', { className: 'sf-card-title' }, t('mood_checkin_title')),
            h('p', { className: 'sf-card-desc' }, t('mood_checkin_hint')),
            h('div', { className: 'sf-palette', role: 'group' }, MOODS.map(function (m) {
              return h('button', { key: m.id, type: 'button', className: 'sf-mood-btn', 'aria-pressed': props.mood === m.id ? 'true' : 'false', disabled: Boolean(props.busy), onClick: function () { props.setMood(m.id); } },
                h('span', { className: 'sf-dot', style: { background: m.color } }), t(m.key));
            })),
            h('div', { className: 'sf-range-row' }, h('span', { className: 'sf-small' }, t('energy')), h('input', { type: 'range', min: 0, max: 100, value: props.energy, disabled: Boolean(props.busy), onChange: function (e) { props.setEnergy(Number(e.target.value)); } }), h('span', { className: 'sf-small', style: { minWidth: 34, textAlign: 'right' } }, props.energy + '%')),
            h('button', { type: 'button', className: 'sf-btn sf-btn-primary', disabled: Boolean(props.busy), onClick: props.onCheckin }, t('checkin_button'))
          )
        ),
        h('div', { className: 'sf-card' },
          h('h3', { className: 'sf-card-title' }, t('history_title')),
          em.history.length === 0
            ? h('div', { className: 'sf-empty' }, h('div', { className: 'sf-empty-title' }, t('history_empty')))
            : h('div', { className: 'sf-ledger' }, em.history.slice().reverse().slice(0, 24).map(function (item, i) {
                const mm = moodById(item.id);
                return h('div', { key: item.at + '-' + i, className: 'sf-ledger-item' },
                  h('span', { className: 'sf-dot', style: { background: mm.color, marginTop: 5 } }),
                  h('div', { className: 'sf-ledger-main' }, h('div', { className: 'sf-ledger-title' }, t(mm.key)), h('div', { className: 'sf-ledger-sub' }, fmtTime(item.at) + ' · ' + t('energy') + ' ' + Math.round(item.energy * 100) + '%'))
                );
              }))
        )
      );
    }

    function MemoryGraph(props) {
      const t = props.t, memories = props.memories, selectedId = props.selectedId;
      const W = 560, H = 380, CX = 280, CY = 190;
      const PAGE_SIZE = 32;
      const pageCount = Math.max(1, Math.ceil(memories.length / PAGE_SIZE));
      const [page, setPage] = React.useState(0);
      const safePage = Math.min(page, pageCount - 1);
      const firstIndex = safePage * PAGE_SIZE;
      const shown = memories.slice(firstIndex, firstIndex + PAGE_SIZE);
      React.useEffect(function () { setPage(0); }, [props.filterKey]);
      const nodes = shown.map(function (m, i) {
        const ring = Math.floor(i / 8);
        const inRing = i % 8;
        const total = Math.max(1, Math.min(8, shown.length - ring * 8));
        const r = 84 + ring * 52;
        const angle = (-Math.PI / 2) + ring * 0.35 + (inRing / total) * Math.PI * 2;
        return { m: m, x: CX + Math.cos(angle) * r, y: CY + Math.sin(angle) * r * 0.68, r: 14 + Number(m.importance || 1) * 1.7 };
      });
      const links = [];
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const a = nodes[i].m.tags || [], b = nodes[j].m.tags || [];
          const shared = a.some(function (tag) { return b.indexOf(tag) !== -1; });
          if (shared) links.push({ a: nodes[i], b: nodes[j], key: nodes[i].m.id + '-' + nodes[j].m.id });
        }
      }
      return h('div', { className: 'sf-graph-card' },
        h('svg', { className: 'sf-graph', viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': t('graph_title') },
          h('defs', null,
            h('radialGradient', { id: 'sf-center-glow', cx: '42%', cy: '35%', r: '75%' },
              h('stop', { offset: '0%', stopColor: '#9adcff' }),
              h('stop', { offset: '100%', stopColor: '#2563eb' })
            )
          ),
          links.map(function (l) { return h('line', { key: l.key, x1: l.a.x, y1: l.a.y, x2: l.b.x, y2: l.b.y, stroke: 'var(--dsw-alias-border-l2,#64748b)', strokeOpacity: 0.38, strokeWidth: 1 }); }),
          nodes.map(function (n) { return h('line', { key: 'c-' + n.m.id, x1: CX, y1: CY, x2: n.x, y2: n.y, stroke: 'var(--dsw-alias-border-l2,#64748b)', strokeOpacity: 0.28, strokeWidth: 1 }); }),
          nodes.map(function (n) {
            const kind = kindById(n.m.kind);
            const selected = n.m.id === selectedId;
            return h('g', { key: n.m.id, onClick: function () { props.onSelect(n.m.id); }, style: { cursor: 'pointer' }, role: 'button', 'aria-label': n.m.title },
              selected ? h('circle', { cx: n.x, cy: n.y, r: n.r + 5, fill: 'none', stroke: kind.color, strokeOpacity: 0.55, strokeWidth: 2 }) : null,
              h('circle', { cx: n.x, cy: n.y, r: n.r, fill: kind.color, fillOpacity: selected ? 0.98 : 0.78, stroke: 'var(--dsw-alias-label-primary,#f8fafc)', strokeOpacity: selected ? 0.95 : 0.28, strokeWidth: selected ? 2 : 1 }),
              h('text', { x: n.x, y: n.y + 3.5, textAnchor: 'middle', style: { fill: '#0b1220', fontSize: 10, fontWeight: 700, pointerEvents: 'none' } }, (n.m.title || '·').slice(0, 1)),
              h('text', { x: n.x, y: n.y + n.r + 13, textAnchor: 'middle', style: { fill: 'var(--dsw-alias-label-secondary,#94a3b8)', fontSize: 10, pointerEvents: 'none' } }, truncate(n.m.title, 9))
            );
          }),
          h('circle', { cx: CX, cy: CY, r: 31, fill: 'url(#sf-center-glow)', stroke: '#dbeafe', strokeOpacity: 0.75, strokeWidth: 1.5 }),
          h('text', { x: CX, y: CY + 5, textAnchor: 'middle', style: { fill: '#ffffff', fontSize: 14, fontWeight: 760, pointerEvents: 'none' } }, 'Sweet Fish')
        ),
        h('div', { className: 'sf-graph-hint', style: pageCount > 1 ? { display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, flexWrap: 'wrap' } : null },
          h('span', null, t('graph_hint')),
          pageCount > 1 ? h(React.Fragment, null,
            h('button', { type: 'button', className: 'sf-graph-page', disabled: safePage === 0, onClick: function () { setPage(safePage - 1); } }, '‹ ' + t('graph_page_prev')),
            h('span', null, (safePage + 1) + '/' + pageCount + ' · ' + (firstIndex + 1) + '–' + Math.min(memories.length, firstIndex + PAGE_SIZE) + ' / ' + memories.length),
            h('button', { type: 'button', className: 'sf-graph-page', disabled: safePage >= pageCount - 1, onClick: function () { setPage(safePage + 1); } }, t('graph_page_next') + ' ›')
          ) : null
        )
      );
    }

    function MemoryPane(props) {
      const t = props.t, data = props.data, busy = props.busy;
      const memories = data.state.memories.slice().sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); });
      const q = props.query.trim().toLowerCase();
      const visible = memories.filter(function (m) {
        if (props.kindFilter !== 'all' && m.kind !== props.kindFilter) return false;
        if (!q) return true;
        return (m.title + ' ' + m.content + ' ' + (m.tags || []).join(' ')).toLowerCase().indexOf(q) !== -1;
      });
      const selected = memories.find(function (m) { return m.id === props.selectedId; }) || null;
      const form = props.form;
      const setForm = props.setForm;
      const updateForm = function (patch) { setForm(Object.assign({}, form, patch)); };
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 } },
        h('div', { style: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' } },
          h('div', null, h('h3', { className: 'sf-card-title', style: { marginBottom: 2 } }, t('memory_title')), h('div', { className: 'sf-small' }, t('memory_desc'))),
          h('button', { type: 'button', className: 'sf-btn sf-btn-primary', onClick: function () { if (props.editingId) props.onStartNew(); else props.setShowForm(!props.showForm); } }, props.showForm && !props.editingId ? t('memory_cancel') : '+ ' + t('memory_add'))
        ),
        props.showForm ? h('form', { className: 'sf-card sf-form', onSubmit: props.onSubmitMemory },
          h('h3', { className: 'sf-card-title', style: { marginBottom: 0 } }, props.editingId ? t('memory_form_edit_title') : t('memory_form_title')),
          h('label', { className: 'sf-field' }, t('mem_title_label'), h('input', { className: 'sf-input', type: 'text', value: form.title, placeholder: t('mem_title_ph'), maxLength: 80, onChange: function (e) { updateForm({ title: e.target.value }); } })),
          h('label', { className: 'sf-field' }, t('mem_content_label'), h('textarea', { className: 'sf-textarea', value: form.content, placeholder: t('mem_content_ph'), maxLength: 2000, required: true, onChange: function (e) { updateForm({ content: e.target.value }); } })),
          h('div', { className: 'sf-form-row' },
            h('label', { className: 'sf-field' }, t('mem_kind_label'), h('select', { className: 'sf-select', value: form.kind, onChange: function (e) { updateForm({ kind: e.target.value }); } }, KINDS.map(function (k) { return h('option', { key: k.id, value: k.id }, t(k.key)); }))),
            h('label', { className: 'sf-field' }, t('mem_emotion_label'), h('select', { className: 'sf-select', value: form.emotion, onChange: function (e) { updateForm({ emotion: e.target.value }); } }, MOODS.map(function (m) { return h('option', { key: m.id, value: m.id }, t(m.key)); })))
          ),
          h('label', { className: 'sf-field' }, t('mem_tags_label'), h('input', { className: 'sf-input', type: 'text', value: form.tags, placeholder: t('mem_tags_ph'), onChange: function (e) { updateForm({ tags: e.target.value }); } })),
          h('label', { className: 'sf-field' }, t('mem_importance_label') + ' · ' + form.importance, h('input', { type: 'range', min: 1, max: 5, value: form.importance, onChange: function (e) { updateForm({ importance: Number(e.target.value) }); } })),
          h('div', { className: 'sf-form-actions' },
            h('button', { type: 'submit', className: 'sf-btn sf-btn-primary', disabled: Boolean(busy) }, props.editingId ? t('mem_update') : t('mem_save')),
            h('button', { type: 'button', className: 'sf-btn sf-btn-ghost', onClick: props.onCancelEdit }, t('memory_cancel'))
          )
        ) : null,
        h('div', { className: 'sf-toolbar' },
          h('input', { className: 'sf-input', type: 'search', value: props.query, placeholder: t('search_ph'), onChange: function (e) { props.setQuery(e.target.value); } }),
          h('div', { className: 'sf-filters' },
            h('button', { type: 'button', className: 'sf-filter', 'aria-pressed': props.kindFilter === 'all' ? 'true' : 'false', onClick: function () { props.setKindFilter('all'); } }, t('filter_all')),
            KINDS.map(function (k) { return h('button', { key: k.id, type: 'button', className: 'sf-filter', 'aria-pressed': props.kindFilter === k.id ? 'true' : 'false', onClick: function () { props.setKindFilter(k.id); } }, t(k.key)); })
          ),
          h('span', { className: 'sf-small' }, memories.length + ' ' + t('memory_count'))
        ),
        memories.length === 0
          ? h('div', { className: 'sf-card sf-empty' },
              h('div', { className: 'sf-empty-title' }, t('memory_empty_title')),
              h('div', null, t('memory_empty_desc'))
            )
          : h('div', { className: 'sf-memory-layout' },
              h('div', null, h(MemoryGraph, { t: t, memories: visible, selectedId: props.selectedId, onSelect: props.setSelectedId, filterKey: q + '|' + props.kindFilter })),
              h('div', { className: 'sf-card' },
                selected
                  ? h('div', null,
                      h('div', { className: 'sf-small', style: { fontWeight: 650, color: 'var(--dsw-alias-label-primary,#e2e8f0)', marginBottom: 3 } }, t('memory_detail_title')),
                      h('div', { style: { fontWeight: 680, fontSize: 14 } }, selected.title),
                      h('div', { className: 'sf-detail-meta', style: { marginTop: 6 } },
                        h('span', { className: 'sf-badge' }, h('span', { className: 'sf-dot', style: { background: kindById(selected.kind).color } }), t(kindById(selected.kind).key)),
                        h('span', { className: 'sf-badge' }, t('importance_label') + ' ' + selected.importance + '/5'),
                        h('span', { className: 'sf-badge' }, h('span', { className: 'sf-dot', style: { background: moodById(selected.emotion).color } }), t(moodById(selected.emotion).key))
                      ),
                      h('div', { className: 'sf-detail-content' }, selected.content),
                      (selected.tags || []).length ? h('div', { className: 'sf-detail-meta' }, selected.tags.map(function (tag) { return h('span', { key: tag, className: 'sf-tag' }, '#' + tag); })) : null,
                      h('div', { className: 'sf-small' }, t('created_at') + ' ' + fmtTime(selected.createdAt) + ' · ' + t('recall_label') + ' ' + selected.recallCount + '×'),
                      h('div', { className: 'sf-row-actions', style: { marginTop: 11 } },
                        h('button', { type: 'button', className: 'sf-btn', disabled: Boolean(busy), onClick: function () { props.onEdit(selected); } }, t('memory_edit')),
                        h('button', { type: 'button', className: 'sf-btn', disabled: Boolean(busy), onClick: function () { props.onRecall(selected.id); } }, t('mem_recall')),
                        h('button', { type: 'button', className: 'sf-btn sf-btn-danger', disabled: Boolean(busy), onClick: function () { if (props.confirmDelete === selected.id) props.onDelete(selected.id); else props.setConfirmDelete(selected.id); } }, props.confirmDelete === selected.id ? t('mem_delete_confirm') : t('mem_delete'))
                      )
                    )
                  : h('div', { className: 'sf-empty' }, h('div', { className: 'sf-empty-title' }, t('memory_select_hint'))),
                h('div', { style: { borderTop: '1px solid var(--dsw-alias-border-l1,rgba(148,163,184,.18))', marginTop: 6, paddingTop: 10 } },
                  h('div', { className: 'sf-small', style: { fontWeight: 650, color: 'var(--dsw-alias-label-primary,#e2e8f0)', marginBottom: 6 } }, t('memory_list_title') + ' · ' + visible.length),
                  visible.length === 0
                    ? h('div', { className: 'sf-small' }, t('memory_no_match'))
                    : h('div', { className: 'sf-mem-list' }, visible.map(function (m) {
                        const mm = moodById(m.emotion), kk = kindById(m.kind);
                        return h('button', { key: m.id, type: 'button', className: 'sf-mem-row', 'aria-current': props.selectedId === m.id ? 'true' : 'false', onClick: function () { props.setSelectedId(m.id); props.setConfirmDelete(null); } },
                          h('span', { className: 'sf-dot', style: { background: kk.color } }),
                          h('span', { className: 'sf-mem-row-main' }, h('div', { className: 'sf-mem-row-title' }, m.title), h('div', { className: 'sf-mem-row-sub' }, fmtTime(m.createdAt) + ' · ' + t(kk.key) + ' · ' + t(mm.key))),
                          h('span', { className: 'sf-importance' }, '★'.repeat(Math.min(5, Math.max(1, m.importance || 1))))
                        );
                      }))
                )
              )
            )
      );
    }

    function Dashboard(props) {
      const t = props.t;
      const [data, setData] = React.useState(null);
      const [loading, setLoading] = React.useState(true);
      const [loadError, setLoadError] = React.useState('');
      const [tab, setTab] = React.useState('settings');
      const [busy, setBusy] = React.useState('');
      const [flash, setFlash] = React.useState(null);
      const [mood, setMood] = React.useState('calm');
      const [energy, setEnergy] = React.useState(62);
      const [showForm, setShowForm] = React.useState(false);
      const [editingId, setEditingId] = React.useState(null);
      const [form, setForm] = React.useState({ title: '', content: '', kind: 'fact', tags: '', importance: 3, emotion: 'calm' });
      const [query, setQuery] = React.useState('');
      const [kindFilter, setKindFilter] = React.useState('all');
      const [selectedId, setSelectedId] = React.useState(null);
      const [confirmDelete, setConfirmDelete] = React.useState(null);

      const load = React.useCallback(function () {
        setLoading(true); setLoadError('');
        apiFetch('/state').then(function (payload) { applyRuleLists(payload && payload.meta); setData(payload); setLoading(false); }).catch(function (e) { setLoadError(String(e && e.message || e)); setLoading(false); });
      }, []);
      React.useEffect(function () { load(); }, [load]);
      React.useEffect(function () {
        if (!data || !data.state || !data.state.emotion) return;
        const cur = data.state.emotion.current;
        setMood(cur.id); setEnergy(Math.round(cur.energy * 100));
        setForm(function (prev) { return Object.assign({}, prev, { emotion: cur.id }); });
      }, [data && data.state && data.state.emotion && data.state.emotion.current.updatedAt]);

      const setFlashOk = function (text) { setFlash({ kind: 'ok', text: text }); };
      const setFlashErr = function (text) { setFlash({ kind: 'err', text: text }); };

      const post = function (path, body, okKey) {
        if (busy) return Promise.resolve(null);
        setBusy(path); setFlash(null);
        return postJson(path, body).then(function (payload) {
          applyRuleLists(payload && payload.meta);
          setData(payload); setBusy('');
          if (okKey) setFlashOk(t(okKey));
          if (path === '/settings') notifyChanged();
          return payload;
        }).catch(function (e) { setBusy(''); setFlashErr(String(e && e.message || e) || t('action_failed')); return null; });
      };

      const onSetting = function (key, current) {
        const body = {}; body[key] = !current;
        post('/settings', body, 'settings_saved');
      };
      const onCheckin = function () { post('/emotion/checkin', { mood: mood, energy: energy / 100 }, 'checkin_saved'); };
      const onApproveProposal = function () { post('/brain/proposal/approve', {}, 'proposal_saved'); };
      const onDiscardProposal = function () { post('/brain/proposal/discard', {}, 'proposal_discarded'); };
      const onSubmitMemory = function (ev) {
        ev.preventDefault();
        if (!form.content.trim() || busy) return;
        const tags = form.tags.split(/[,，]/).map(function (s) { return s.trim(); }).filter(Boolean);
        const isEdit = Boolean(editingId);
        const body = { title: form.title, content: form.content, kind: form.kind, tags: tags, importance: Number(form.importance), emotion: form.emotion };
        if (isEdit) body.id = editingId;
        post(isEdit ? '/memories/update' : '/memories', body, isEdit ? 'mem_updated' : 'mem_saved').then(function (payload) {
          if (!payload) return;
          setShowForm(false);
          setEditingId(null);
          setForm(function (prev) { return Object.assign({}, prev, { title: '', content: '', kind: 'fact', tags: '', importance: 3 }); });
          if (!isEdit && payload.createdId) setSelectedId(payload.createdId);
          if (isEdit) setSelectedId(editingId);
          setKindFilter('all'); setQuery('');
        });
      };
      const onEdit = function (memory) {
        setEditingId(memory.id);
        setConfirmDelete(null);
        setShowForm(true);
        setForm({ title: memory.title || '', content: memory.content || '', kind: memory.kind, tags: (memory.tags || []).join('，'), importance: memory.importance, emotion: memory.emotion });
      };
      const onStartNew = function () {
        setEditingId(null);
        setForm(function (prev) { return Object.assign({}, prev, { title: '', content: '', kind: 'fact', tags: '', importance: 3 }); });
        setShowForm(true);
      };
      const onCancelEdit = function () {
        setEditingId(null);
        setForm(function (prev) { return Object.assign({}, prev, { title: '', content: '', kind: 'fact', tags: '', importance: 3 }); });
        setShowForm(false);
      };
      const onExport = function () {
        if (busy) return;
        setBusy('/export'); setFlash(null);
        apiFetch('/export').then(function (payload) {
          const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url; a.download = 'sweet-fish-backup-' + new Date().toISOString().slice(0, 10) + '.json';
          document.body.appendChild(a); a.click(); a.remove();
          setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
          setBusy(''); setFlashOk(t('export_done'));
        }).catch(function (e) { setBusy(''); setFlashErr(String(e && e.message || e) || t('action_failed')); });
      };
      const onRecall = function (id) { post('/memories/recall', { id: id }, 'mem_recalled'); };
      const onDelete = function (id) {
        post('/memories/delete', { id: id }, 'mem_deleted').then(function (payload) { if (payload) { setSelectedId(null); setConfirmDelete(null); } });
      };

      if (loading && !data) return h(React.Fragment, null, h('style', null, PANEL_CSS), h('div', { className: 'sf-root' }, h('div', { className: 'sf-card sf-empty' }, t('loading'))));
      if (loadError && !data) return h(React.Fragment, null, h('style', null, PANEL_CSS), h('div', { className: 'sf-root' }, h('div', { className: 'sf-error' }, h('div', { style: { fontWeight: 700, marginBottom: 4 } }, t('load_error')), h('div', null, loadError), h('button', { type: 'button', className: 'sf-btn', style: { marginTop: 10 }, onClick: load }, t('retry')))));

      const state = data.state, meta = data.meta;
      const curMood = moodById(state.emotion.current.id);
      const tabs = [['settings', 'tab_settings'], ['personality', 'tab_personality'], ['emotion', 'tab_emotion'], ['memory', 'tab_memory']];
      let pane = null;
      if (tab === 'settings') pane = h(SettingsPane, { t: t, data: data, meta: meta, busy: busy, onSetting: onSetting, onExport: onExport });
      else if (tab === 'personality') pane = h(PersonalityPane, { t: t, data: data, meta: meta, busy: busy, onApproveProposal: onApproveProposal, onDiscardProposal: onDiscardProposal });
      else if (tab === 'emotion') pane = h(EmotionPane, { t: t, data: data, busy: busy, mood: mood, setMood: setMood, energy: energy, setEnergy: setEnergy, onCheckin: onCheckin });
      else pane = h(MemoryPane, { t: t, data: data, busy: busy, query: query, setQuery: setQuery, kindFilter: kindFilter, setKindFilter: setKindFilter, selectedId: selectedId, setSelectedId: setSelectedId, showForm: showForm, setShowForm: setShowForm, editingId: editingId, form: form, setForm: setForm, confirmDelete: confirmDelete, setConfirmDelete: setConfirmDelete, onSubmitMemory: onSubmitMemory, onEdit: onEdit, onStartNew: onStartNew, onCancelEdit: onCancelEdit, onRecall: onRecall, onDelete: onDelete });

      const chipStyle = function (color) { return { width: 8, height: 8, borderRadius: '50%', background: color, display: 'inline-block' }; };
      return h(React.Fragment, null,
        h('style', null, PANEL_CSS),
        h('div', { className: 'sf-root' },
          h('div', { className: 'sf-header' },
            h('div', null,
              h('div', { className: 'sf-title' }, t('name')),
              h('div', { className: 'sf-sub' }, t('brand_sub')),
              h('div', { className: 'sf-chips' },
                h('span', { className: 'sf-chip' }, h('span', { style: chipStyle(curMood.color) }), t(curMood.key)),
                h('span', { className: 'sf-chip' }, t(state.personality.stage === 'grown' ? 'stage_grown' : state.personality.stage === 'forming' ? 'stage_forming' : 'stage_seed')),
                h('span', { className: 'sf-chip' }, state.memories.length + ' ' + t('memory_count')),
                h('span', { className: 'sf-chip' }, meta.personaSource === 'living' ? t('source_living') : t('source_bundled'))
              )
            ),
            h('button', { type: 'button', className: 'sf-btn sf-btn-ghost', onClick: load, disabled: loading }, loading ? '…' : t('retry'))
          ),
          h('div', { className: 'sf-tabs', role: 'tablist' }, tabs.map(function (item) {
            return h('button', { key: item[0], type: 'button', role: 'tab', className: 'sf-tab', 'aria-selected': tab === item[0] ? 'true' : 'false', onClick: function () { setTab(item[0]); setFlash(null); } }, t(item[1]));
          })),
          flash ? h('div', { className: 'sf-flash ' + (flash.kind === 'ok' ? 'sf-flash-ok' : 'sf-flash-err') }, flash.text) : null,
          pane
        )
      );
    }

    function FishMark(props) {
      const size = Number(props && props.size) || 16;
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': 'true', style: { display: 'block' } },
        h('path', { d: 'M12 3C7.3 3 3.7 6.2 3.7 10.2c0 2.3 1.3 4.2 3.3 5.4L4.7 19l4.6-1.7c.9.2 1.8.4 2.7.4 4.7 0 8.3-3.1 8.3-7.2S16.7 3 12 3Z', fill: 'currentColor' }),
        h('circle', { cx: '8.8', cy: '9.3', r: '1.15', fill: 'var(--dsw-alias-bg-base, #0b1220)' }),
        h('path', { d: 'M20.1 8.3c1.1-.3 2.1-1 2.9-2.1.3 1.9-.4 3.5-1.9 4.7.9.5 1.7.8 2.7.9-1.4.8-2.9 1-4.4.5', fill: 'currentColor' })
      );
    }

    class PanelBoundary extends React.Component {
      constructor(props) { super(props); this.state = { error: null }; }
      static getDerivedStateFromError(error) { return { error: error }; }
      render() {
        if (this.state.error) return h('div', { className: 'sf-error' }, String(this.state.error && this.state.error.message || this.state.error));
        return this.props.children;
      }
    }

    return {
      name: 'dsh-sweet-fish',
      inject: ['slots', 'locale'],
      apply: function (ctx) {
        ctx.effect(function () {
          const dispose = ctx.locale.register(NS, { zh: zh, en: en });
          return typeof dispose === 'function' ? dispose : function () {};
        }, 'dsh-sweet-fish: dictionary');
        const t = ctx.locale.bind(NS);
        ctx.slots.inject('shell.overlay', function () {
          return ctx.slots.register({ name: 'shell.overlay', id: 'sweetfish-mascot', order: 60 }, function () {
            return h(Mascot, { t: t });
          });
        });
        ctx.slots.inject('settings.section', function () {
          return ctx.slots.register({ name: 'settings.section', id: 'sweetfish', order: 48, locale: NS, label: function () { return t('nav_label'); } }, function (props) {
            return h(PanelBoundary, null, h(Dashboard, Object.assign({}, props, { t: t })));
          });
        });
        ctx.slots.inject('main', function () {
          return ctx.slots.register({ name: 'main', key: 'dsh-sweet-fish', locale: NS }, function () {
            return h('div', { className: 'sf-page' }, h(PanelBoundary, null, h(Dashboard, { t: t })));
          });
        });
        ctx.slots.inject('sidebar.panellist', function () {
          return ctx.slots.register({ name: 'sidebar.panellist', id: 'dsh-sweet-fish', order: 2, locale: NS, label: function () { return t('nav_label'); } }, function (owner) {
            return h(FishMark, { size: owner && owner.size });
          });
        });
      }
    };
  }
});
