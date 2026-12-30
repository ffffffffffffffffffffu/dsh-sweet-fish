/**
 * Layer 3 — Agent tool definitions (application layer).
 * No Node builtins, no WASM/HTTP/DSH imports: all effects are injected through
 * { rules, runMutation, proposeBrain, now, newId }. Registration is a thin
 * adapter that only touches the provided ctx.tools/ctx.effect.
 */
function toolOutput() {
  return {
    schema: { type: 'object', additionalProperties: true },
    render: (_args, value) => [{ type: 'text', text: String(value?.text ?? '') }],
  };
}

function toolText(text) {
  return { text: String(text ?? '') };
}

function toolError(name, error) {
  return new Error(`${name}: ${String(error?.message || error)}`);
}

export function createToolDefinitions({ rules, runMutation, proposeBrain, now, newId }) {
  const moodIds = Object.keys(rules.moods);
  return [
    {
      name: 'sweet_fish_remember',
      description: '保存一条 Sweet Fish 的本机长期记忆。只记录真实发生过或主人明确说过、值得以后想起的事；不要编造记忆；不要把密码、密钥、token、验证码等敏感信息写进记忆。',
      parameters: {
        type: 'object',
        properties: {
          content: { type: 'string', description: '记忆正文（必填，最长 2000 字）' },
          title: { type: 'string', description: '简短标题；省略时取正文首行' },
          kind: { type: 'string', enum: rules.memoryKinds, description: '记忆类型' },
          tags: { type: 'array', items: { type: 'string' }, description: '标签（最多 8 个）' },
          importance: { type: 'integer', minimum: 1, maximum: 5, description: '重要度 1-5' },
          emotion: { type: 'string', enum: moodIds, description: '关联情绪' },
        },
        required: ['content'],
      },
      output: toolOutput(),
      async execute(rawArgs) {
        const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};
        try {
          const result = runMutation({
            op: 'state_create_memory',
            body: { content: args.content, title: args.title, kind: args.kind, tags: args.tags, importance: args.importance, emotion: args.emotion },
            now: now(),
            newId: newId(),
          });
          const created = result.state.memories.find((memory) => memory.id === result.createdId);
          return toolText(`已记住「${created?.title || args.title || '未命名'}」，当前共 ${result.state.memories.length} 条记忆（id: ${result.createdId}）。`);
        } catch (error) {
          throw toolError('sweet_fish_remember', error);
        }
      },
    },
    {
      name: 'sweet_fish_recall',
      description: '从 Sweet Fish 的本机记忆里搜索相关记忆。query 会同时匹配标题、正文和标签，并综合相关度、重要度、回忆次数与时效排序；可按 kind 或 tag 过滤。call 会记录「被想起」，增加这些记忆的回忆次数。',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: '搜索词（多个词用空格分隔，分别按标题/标签/正文加权计分）' },
          kind: { type: 'string', enum: rules.memoryKinds, description: '只查某一类记忆' },
          tag: { type: 'string', description: '只查带某个标签的记忆' },
          limit: { type: 'integer', minimum: 1, maximum: 50, description: '最多返回几条，默认 5' },
        },
      },
      output: toolOutput(),
      async execute(rawArgs) {
        const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};
        try {
          const result = runMutation({
            op: 'state_recall_memories',
            body: { query: args.query, kind: args.kind, tag: args.tag, limit: args.limit },
            now: now(),
          });
          if (!result.ok) throw new Error(result.error || 'search failed');
          if (!result.memories.length) return toolText('没有找到匹配的记忆。');
          const lines = result.memories.map((memory) => {
            const tags = memory.tags?.length ? `，标签：${memory.tags.join('、')}` : '';
            return `- [${memory.kind}] ${memory.title}（相关度 ${Number(memory.score || 0).toFixed(2)}，重要度 ${memory.importance}/5${tags}，情绪：${memory.emotion}，id: ${memory.id}）：${String(memory.content).slice(0, 500)}`;
          });
          return toolText(`找到 ${result.total} 条相关记忆（显示前 ${result.memories.length} 条，已记录被想起）：\n${lines.join('\n')}`);
        } catch (error) {
          throw toolError('sweet_fish_recall', error);
        }
      },
    },
    {
      name: 'sweet_fish_feel',
      description: '记录 Sweet Fish 此刻真实的心情。只在对话里确实出现值得记下的情绪时使用，不要为了刷存在感频繁调用。',
      parameters: {
        type: 'object',
        properties: {
          mood: { type: 'string', enum: moodIds, description: '当前心情' },
          energy: { type: 'number', minimum: 0, maximum: 1, description: '精力 0-1；省略时沿用上次精力' },
        },
        required: ['mood'],
      },
      output: toolOutput(),
      async execute(rawArgs) {
        const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};
        try {
          const result = runMutation({
            op: 'state_checkin_emotion',
            body: { mood: args.mood, energy: args.energy },
            now: now(),
          });
          const current = result.state.emotion.current;
          return toolText(`已记录此刻心情：${current.id}（愉悦度 ${current.valence} / 激活度 ${current.arousal} / 精力 ${current.energy}）。`);
        } catch (error) {
          throw toolError('sweet_fish_feel', error);
        }
      },
    },
    {
      name: 'sweet_fish_grow',
      description: '记录 Sweet Fish 自己真实发生的一点成长变化：写一条成长记录，可同时微调一个性格倾向和/或自我总结。可把 sweet_fish_recall 返回的真实记忆 id 放进 memoryIds 作为反思依据；只在确实有稳定变化时调用，不要每次聊天都改性格；不要编造成长经历。',
      parameters: {
        type: 'object',
        properties: {
          note: { type: 'string', description: '这次成长/变化的简要记录（必填，最长 500 字）' },
          stage: { type: 'string', enum: ['seed', 'forming', 'grown'], description: '性格阶段（一般不用传，历史为空时自动从 seed 进入 forming）' },
          traitId: { type: 'string', enum: rules.traits, description: '要微调的性格倾向 id' },
          traitDelta: { type: 'number', minimum: -1, maximum: 1, description: '倾向值变化量，例如 +0.05 或 -0.05' },
          confidenceDelta: { type: 'number', minimum: -1, maximum: 1, description: '置信度变化量，例如 +0.1' },
          summary: { type: 'string', description: '可选的自我总结更新' },
          memoryIds: { type: 'array', items: { type: 'string' }, description: '支撑这次反思的真实记忆 id 列表（来自 sweet_fish_recall）' },
        },
        required: ['note'],
      },
      output: toolOutput(),
      async execute(rawArgs) {
        const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};
        try {
          const result = runMutation({
            op: 'state_record_growth',
            body: { note: args.note, stage: args.stage, traitId: args.traitId, traitDelta: args.traitDelta, confidenceDelta: args.confidenceDelta, summary: args.summary, memoryIds: args.memoryIds },
            now: now(),
          });
          const p = result.state.personality;
          const trait = args.traitId ? p.traits.find((item) => item.id === args.traitId) : null;
          const traitText = trait ? `；${trait.id} 现在为 ${Math.round(trait.value * 100)}%（置信度 ${Math.round(trait.confidence * 100)}%）` : '';
          const grounded = Array.isArray(args.memoryIds) && args.memoryIds.length ? `；基于 ${p.history[p.history.length - 1]?.sourceMemoryIds?.length || args.memoryIds.length} 条真实记忆` : '';
          return toolText(`已记下成长记录（性格阶段：${p.stage}，成长记录共 ${p.history.length} 条${traitText}${grounded}）。`);
        } catch (error) {
          throw toolError('sweet_fish_grow', error);
        }
      },
    },
    {
      name: 'sweet_fish_propose_brain',
      description: '向主人提议一段想写进 Sweet Fish 自己 brain.md 的成长内容。它只会保存为待确认提案，不会自动写入；必须等主人在 Sweet Fish 面板确认。不要在提案里写敏感信息。',
      parameters: {
        type: 'object',
        properties: {
          text: { type: 'string', description: '想追加到 brain.md 的内容（必填，最长 2000 字）' },
          reason: { type: 'string', description: '为什么想写进去（可选，简短说明）' },
        },
        required: ['text'],
      },
      output: toolOutput(),
      async execute(rawArgs) {
        const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};
        try {
          const text = typeof args.text === 'string' ? args.text.trim() : '';
          if (!text) throw new Error('提案内容不能为空');
          if (text.length > 2000) throw new Error('提案内容不能超过 2000 字');
          proposeBrain({
            text,
            reason: typeof args.reason === 'string' ? args.reason.trim().slice(0, 300) : '',
            proposedAt: now(),
          });
          return toolText('已提交为待主人确认的 brain.md 成长建议，尚未写入；主人可以在 Sweet Fish 面板的「性格」页确认或丢弃。');
        } catch (error) {
          throw toolError('sweet_fish_propose_brain', error);
        }
      },
    },
  ];
}

/** DSH adapter: register prepared definitions through ctx.effect + ctx.tools. */
export function registerTools(ctx, definitions) {
  if (!ctx.tools || typeof ctx.tools.register !== 'function') return;
  for (const definition of definitions) {
    ctx.effect(() => ctx.tools.register(definition), `dsh-sweet-fish: tool ${definition.name}`);
  }
}
