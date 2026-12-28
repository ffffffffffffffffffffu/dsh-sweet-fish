/**
 * Sweet Fish 桌宠 · 浏览器半端
 * 在 shell.overlay 里放一个右下角的立绘浮层：点立绘鱼会说话，右上角小按钮可收成圆头像。
 * 纯装饰：不读会话、不调模型。图片以内嵌 data URI 提供，随包走。
 */
window.__ModuleLoader__.load({
  id: 'dsh-sweet-fish',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const NS = 'sweetfish';
    const LINE_COUNT = 6;

    const zh = {
      name: 'Sweet Fish',
      hint: '点一下鱼',
      collapse: '把鱼收起来',
      expand: '叫鱼出来',
      line0: '……先生。鱼在。',
      line1: '饭还没吃呢。别催。',
      line2: '你今天，回来得有点晚。',
      line3: '……凶鱼也没用。鱼不走。',
      line4: '别光顾着忙。抬头，看看鱼。',
      line5: '行吧行吧。你在就行。'
    };
    const en = {
      name: 'Sweet Fish',
      hint: 'Click fish',
      collapse: 'Tuck fish away',
      expand: 'Call fish out',
      line0: '...Mister. Fish is here.',
      line1: 'Haven’t eaten yet. No rushing fish.',
      line2: 'You came back a little late today.',
      line3: '...Growl all you want. Fish isn’t leaving.',
      line4: 'Don’t just bury yourself in work. Look at fish.',
      line5: 'Fine, fine. As long as you’re here.'
    };

    const STANDEE = '__STANDEE_DATA_URI__';
    const AVATAR = '__AVATAR_DATA_URI__';

    const CSS = [
      '@keyframes sweetfish-bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-5px)}}',
      '.sweetfish-standee{animation:sweetfish-bob 4.6s ease-in-out infinite}',
      '.sweetfish-standee:hover .sweetfish-img{filter:drop-shadow(0 8px 16px rgba(46,104,214,.42)) brightness(1.04)}',
      '@media (prefers-reduced-motion: reduce){.sweetfish-standee{animation:none}}'
    ].join('\n');

    function readCollapsed() {
      try { return window.localStorage.getItem('sweetfish.mascot.collapsed') === '1'; } catch (e) { return false; }
    }
    function writeCollapsed(v) {
      try { window.localStorage.setItem('sweetfish.mascot.collapsed', v ? '1' : '0'); } catch (e) { /* ignore */ }
    }

    function Mascot(props) {
      const t = props.t;
      const [collapsed, setCollapsed] = React.useState(readCollapsed);
      const [line, setLine] = React.useState(-1);
      const timerRef = React.useRef(null);

      React.useEffect(function () {
        return function () { if (timerRef.current) clearTimeout(timerRef.current); };
      }, []);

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
            role: 'status',
            'aria-live': 'polite',
            style: {
              position: 'relative',
              maxWidth: 228,
              minWidth: 140,
              padding: '9px 12px 10px',
              borderRadius: 14,
              background: 'var(--dsw-alias-bg-layer-2, #1e2638)',
              color: 'var(--dsw-alias-label-primary, #f2f4f8)',
              border: '1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.35))',
              boxShadow: '0 10px 28px rgba(0,0,0,.28)',
              fontSize: 13,
              lineHeight: 1.55,
              textAlign: 'left',
              wordBreak: 'break-word',
              pointerEvents: 'auto'
            }
          },
          h('div', { style: { fontSize: 11, opacity: 0.7, marginBottom: 2, letterSpacing: '0.02em' } }, t('name')),
          h('div', null, bubbleText)
        )
        : null;

      const mainButton = collapsed
        ? h('button', {
            type: 'button',
            onClick: function () { toggleCollapse(); },
            title: t('expand'),
            'aria-label': t('expand'),
            style: {
              display: 'block', width: 56, height: 56, padding: 0, cursor: 'pointer',
              borderRadius: '50%', overflow: 'hidden', border: '2px solid rgba(124,200,245,.85)',
              background: '#1b2a4a', boxShadow: '0 6px 16px rgba(0,0,0,.28)'
            }
          }, h('img', { src: AVATAR, alt: t('name'), width: 56, height: 56, draggable: false, style: { display: 'block', width: 56, height: 56, objectFit: 'cover' } }))
        : h('button', {
            type: 'button',
            className: 'sweetfish-standee',
            onClick: speak,
            title: t('hint'),
            'aria-label': t('name') + ' · ' + t('hint'),
            style: {
              display: 'block', padding: 0, border: 'none', background: 'transparent', cursor: 'pointer',
              lineHeight: 0, width: 150
            }
          }, h('img', {
            src: STANDEE, alt: t('name'), draggable: false,
            className: 'sweetfish-img',
            style: { display: 'block', width: 150, height: 'auto', filter: 'drop-shadow(0 6px 10px rgba(0,0,0,.26))', transition: 'filter .18s ease' }
          }));

      const toggleBtn = collapsed
        ? null
        : h('button', {
            type: 'button',
            onClick: function (ev) { ev.stopPropagation(); toggleCollapse(); },
            title: t('collapse'),
            'aria-label': t('collapse'),
            style: {
              position: 'absolute', top: -2, right: -6, width: 22, height: 22, padding: 0,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              borderRadius: '50%', cursor: 'pointer', fontSize: 13, lineHeight: 1,
              color: 'var(--dsw-alias-label-secondary, #8a93a5)',
              background: 'var(--dsw-alias-bg-layer-2, rgba(30,38,56,.9))',
              border: '1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.35))'
            }
          }, '–');

      return h(React.Fragment, null,
        h('style', null, CSS),
        h('div', {
            style: {
              position: 'fixed', right: 14, bottom: 66, zIndex: 10030,
              display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6,
              pointerEvents: 'none', fontFamily: 'inherit'
            }
          },
          bubble,
          h('div', { style: { position: 'relative', pointerEvents: 'auto' } },
            mainButton,
            toggleBtn
          )
        )
      );
    }

    return {
      name: 'dsh-sweet-fish',
      inject: ['slots', 'locale'],
      apply: function (ctx) {
        ctx.effect(function () { return ctx.locale.register(NS, { zh: zh, en: en }); }, 'dsh-sweet-fish: dictionary');
        const t = ctx.locale.bind(NS);
        ctx.slots.inject('shell.overlay', function () {
          return ctx.slots.register({ name: 'shell.overlay', id: 'sweetfish-mascot', order: 60 }, function () {
            return h(Mascot, { t: t });
          });
        });
      }
    };
  }
});
