(function () {
  'use strict';

  var currentScript = document.currentScript;
  if (!currentScript) return;

  var publicKey = (currentScript.getAttribute('data-key') || '').trim();
  if (!/^gw_[a-f0-9]{32}$/.test(publicKey)) {
    return;
  }

  // Prevent duplicate widget initialization if embedded twice
  var hostId = 'graxion-web-widget-' + publicKey.slice(3, 11);
  if (document.getElementById(hostId)) return;

  function resolveBaseUrl() {
    var override = currentScript.getAttribute('data-api');
    if (override) {
      try {
        var parsedOverride = new URL(override);
        if (parsedOverride.protocol === 'https:' || parsedOverride.protocol === 'http:') {
          return parsedOverride.origin;
        }
      } catch (e) {}
    }
    try {
      return new URL(currentScript.src).origin;
    } catch (e) {
      return '';
    }
  }

  var apiBase = resolveBaseUrl();
  if (!apiBase) return;

  function safeHttpUrl(raw) {
    if (!raw || typeof raw !== 'string') return '';
    try {
      var u = new URL(raw);
      return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : '';
    } catch (e) {
      return '';
    }
  }

  function safeHex(raw) {
    return typeof raw === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw) ? raw : '#FF6A00';
  }

  function clampInt(raw, min, max, fallback) {
    var num = Number(raw);
    if (!isFinite(num)) return fallback;
    return Math.max(min, Math.min(max, Math.round(num)));
  }

  function getVisitorId() {
    var storageKey = 'gx_widget_vid_' + publicKey;
    try {
      var existing = localStorage.getItem(storageKey);
      if (existing && /^wv_[a-zA-Z0-9_-]{12,64}$/.test(existing)) {
        return existing;
      }
    } catch (e) {}

    var randBytes = new Uint8Array(12);
    if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
      window.crypto.getRandomValues(randBytes);
    } else {
      for (var i = 0; i < randBytes.length; i += 1) {
        randBytes[i] = Math.floor(Math.random() * 256);
      }
    }
    var hex = '';
    for (var j = 0; j < randBytes.length; j += 1) {
      hex += ('0' + randBytes[j].toString(16)).slice(-2);
    }
    var id = 'wv_' + hex;
    try {
      localStorage.setItem(storageKey, id);
    } catch (e) {}
    return id;
  }

  function createChatSvg(size) {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    var path = document.createElementNS(ns, 'path');
    path.setAttribute('d', 'M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z');
    svg.appendChild(path);
    return svg;
  }

  function createCloseSvg(size) {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2.2');
    svg.setAttribute('stroke-linecap', 'round');
    var l1 = document.createElementNS(ns, 'line');
    l1.setAttribute('x1', '18'); l1.setAttribute('y1', '6');
    l1.setAttribute('x2', '6'); l1.setAttribute('y2', '18');
    var l2 = document.createElementNS(ns, 'line');
    l2.setAttribute('x1', '6'); l2.setAttribute('y1', '6');
    l2.setAttribute('x2', '18'); l2.setAttribute('y2', '18');
    svg.appendChild(l1);
    svg.appendChild(l2);
    return svg;
  }

  function createSendSvg() {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('width', '18');
    svg.setAttribute('height', '18');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    var line = document.createElementNS(ns, 'line');
    line.setAttribute('x1', '22'); line.setAttribute('y1', '2');
    line.setAttribute('x2', '11'); line.setAttribute('y2', '13');
    var poly = document.createElementNS(ns, 'polygon');
    poly.setAttribute('points', '22 2 15 22 11 13 2 9 22 2');
    svg.appendChild(line);
    svg.appendChild(poly);
    return svg;
  }

  function mountWidget(config) {
    var visitorId = getVisitorId();
    var color = safeHex(config.brandColor);
    var iconUrl = safeHttpUrl(config.iconUrl);
    var pos = ['bottom-right', 'bottom-left', 'top-right', 'top-left'].indexOf(config.position) !== -1
      ? config.position
      : 'bottom-right';
    var isLeft = pos === 'bottom-left' || pos === 'top-left';
    var isTop = pos === 'top-left' || pos === 'top-right';
    var offsetX = clampInt(config.offsetX, 0, 200, 20);
    var offsetY = clampInt(config.offsetY, 0, 200, 20);
    var btnSizePx = config.buttonSize === 'custom'
      ? clampInt(config.customButtonSize, 36, 96, 56)
      : config.buttonSize === 'lg'
        ? 64
        : config.buttonSize === 'sm'
          ? 48
          : 56;
    var iconSvgPx = Math.max(18, Math.round(btnSizePx * 0.43));
    var closeSvgPx = Math.max(16, Math.round(btnSizePx * 0.4));
    var panelW = clampInt(config.panelWidth, 280, 520, 360);
    var panelH = clampInt(config.panelHeight, 340, 760, 520);
    var showPoweredBy = config.showPoweredBy !== false;
    var poweredLogoUrl = safeHttpUrl(config.brandingLogoUrl) || (apiBase + '/graxion-logo.png');
    var isOpen = false;
    var historyLoaded = false;
    var isSending = false;

    var host = document.createElement('div');
    host.id = hostId;
    host.style.position = 'fixed';
    host.style[isTop ? 'top' : 'bottom'] = offsetY + 'px';
    host.style[isLeft ? 'left' : 'right'] = offsetX + 'px';
    host.style.zIndex = '2147483000';
    host.style.fontFamily = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    document.body.appendChild(host);

    var shadow = host.attachShadow({ mode: 'open' });

    var maxPanelWCalc = 'calc(100vw - ' + Math.max(16, offsetX + 12) + 'px)';
    var maxPanelHCalc = 'calc(100vh - ' + Math.max(96, offsetY + btnSizePx + 24) + 'px)';

    var style = document.createElement('style');
    style.textContent =
      '*{box-sizing:border-box;margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}' +
      '.gx-wrap{position:relative;display:flex;flex-direction:column;align-items:' + (isLeft ? 'flex-start' : 'flex-end') + ';gap:12px}' +
      '.gx-btn-wrap{position:relative;width:' + btnSizePx + 'px;height:' + btnSizePx + 'px;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0}' +
      '.gx-wave-ring{position:absolute;inset:0;border-radius:9999px;border:1.5px solid ' + color + ';background:transparent;opacity:0;pointer-events:none;z-index:0;transform:scale(1);will-change:transform,opacity}' +
      '.gx-btn-wrap:not(.open) .gx-wave-ring.r1{animation:gx-pebble-ring 3.3s cubic-bezier(.15,.75,.4,1) 0s infinite}' +
      '.gx-btn-wrap:not(.open) .gx-wave-ring.r2{animation:gx-pebble-ring 3.3s cubic-bezier(.15,.75,.4,1) 1.1s infinite}' +
      '.gx-btn-wrap:not(.open) .gx-wave-ring.r3{animation:gx-pebble-ring 3.3s cubic-bezier(.15,.75,.4,1) 2.2s infinite}' +
      '.gx-touch-wave{position:absolute;inset:0;border-radius:9999px;border:1.5px solid ' + color + ';background:transparent;pointer-events:none;z-index:0;transform:scale(1);opacity:.72;animation:gx-touch-ring 1.15s cubic-bezier(.12,.72,.32,1) forwards;will-change:transform,opacity}' +
      '.gx-touch-wave.d2{animation-delay:.18s;opacity:0}' +
      '@keyframes gx-pebble-ring{0%{transform:scale(1);opacity:.62;border-width:2px}50%{opacity:.28;border-width:1.5px}100%{transform:scale(2.15);opacity:0;border-width:1px}}' +
      '@keyframes gx-touch-ring{0%{transform:scale(1);opacity:.75;border-width:2px}60%{opacity:.26;border-width:1.2px}100%{transform:scale(2.4);opacity:0;border-width:.8px}}' +
      '@media (prefers-reduced-motion:reduce){.gx-wave-ring,.gx-touch-wave{animation:none!important;opacity:0!important}}' +
      '.gx-btn{position:relative;z-index:1;width:' + btnSizePx + 'px;height:' + btnSizePx + 'px;border-radius:9999px;border:none;background:' + color + ';color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;box-shadow:0 8px 24px rgba(15,23,42,.2);overflow:hidden;padding:0;flex-shrink:0;transform:none!important;transition:box-shadow .25s ease;-webkit-tap-highlight-color:transparent;touch-action:manipulation}' +
      '.gx-btn:hover,.gx-btn:active{transform:none!important;box-shadow:0 10px 28px rgba(15,23,42,.26)}' +
      '.gx-btn:focus-visible{outline:3px solid #111827;outline-offset:2px}' +
      '.gx-btn img{width:100%;height:100%;object-fit:cover;display:block;pointer-events:none}' +
      '.gx-panel{width:' + panelW + 'px;max-width:' + maxPanelWCalc + ';height:' + panelH + 'px;max-height:' + maxPanelHCalc + ';background:#fff;border:1px solid #e5e7eb;border-radius:16px;box-shadow:0 20px 50px rgba(15,23,42,.22);display:none;flex-direction:column;overflow:hidden}' +
      '.gx-panel.open{display:flex}' +
      '.gx-head{background:' + color + ';color:#fff;padding:13px 15px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-shrink:0}' +
      '.gx-head-info{display:flex;align-items:center;gap:10px;min-width:0}' +
      '.gx-avatar{width:34px;height:34px;border-radius:9999px;background:rgba(255,255,255,.22);display:flex;align-items:center;justify-content:center;overflow:hidden;flex-shrink:0}' +
      '.gx-avatar img{width:100%;height:100%;object-fit:cover;display:block}' +
      '.gx-title{font-size:15px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
      '.gx-close{background:rgba(255,255,255,.18);border:none;color:#fff;width:30px;height:30px;border-radius:8px;cursor:pointer;display:flex;align-items:center;justify-content:center;flex-shrink:0}' +
      '.gx-close:hover{background:rgba(255,255,255,.3)}' +
      '.gx-msgs{flex:1;min-height:120px;overflow-y:auto;padding:14px;background:#f9fafb;display:flex;flex-direction:column;gap:10px}' +
      '.gx-msg{max-width:82%;padding:9px 12px;border-radius:12px;font-size:13.5px;line-height:1.45;white-space:pre-wrap;word-break:break-word}' +
      '.gx-msg.assistant{align-self:flex-start;background:#fff;color:#111827;border:1px solid #e5e7eb;border-bottom-left-radius:4px}' +
      '.gx-msg.user{align-self:flex-end;background:' + color + ';color:#fff;border-bottom-right-radius:4px}' +
      '.gx-msg.typing{color:#6b7280;font-style:italic}' +
      '.gx-prompts{display:flex;flex-wrap:wrap;gap:6px;padding:8px 14px 4px;background:#f9fafb;border-top:1px solid #f1f5f9;flex-shrink:0}' +
      '.gx-prompt{background:#fff;border:1px solid #d1d5db;color:#1f2937;border-radius:8px;padding:6px 10px;font-size:12px;cursor:pointer;transition:border-color .15s ease,color .15s ease}' +
      '.gx-prompt:hover{border-color:' + color + ';color:' + color + '}' +
      '.gx-form{display:flex;gap:8px;padding:10px 12px;background:#fff;border-top:1px solid #e5e7eb;align-items:center;flex-shrink:0}' +
      '.gx-input{flex:1;min-width:0;border:1px solid #d1d5db;border-radius:10px;padding:9px 12px;font-size:13.5px;color:#111827;outline:none}' +
      '.gx-input:focus{border-color:' + color + '}' +
      '.gx-send{width:38px;height:38px;border-radius:10px;border:none;background:' + color + ';color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;flex-shrink:0}' +
      '.gx-send:disabled{opacity:.5;cursor:not-allowed}' +
      '.gx-powered{display:flex;align-items:center;justify-content:center;padding:6px 10px;background:#f8fafc;border-top:1px solid #f1f5f9;flex-shrink:0}' +
      '.gx-powered a{display:inline-flex;align-items:center;gap:5px;font-size:11px;line-height:1;color:#64748b;text-decoration:none;font-weight:500}' +
      '.gx-powered a:hover{color:#0f172a}' +
      '.gx-powered img{width:14px;height:14px;object-fit:contain;border-radius:3px;display:block}' +
      '.gx-powered strong{font-weight:700;color:#0f172a}';
    shadow.appendChild(style);

    var wrap = document.createElement('div');
    wrap.className = 'gx-wrap';

    // Panel
    var panel = document.createElement('div');
    panel.className = 'gx-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', config.botName || 'Store Assistant');

    var head = document.createElement('div');
    head.className = 'gx-head';

    var headInfo = document.createElement('div');
    headInfo.className = 'gx-head-info';

    var avatar = document.createElement('div');
    avatar.className = 'gx-avatar';
    if (iconUrl) {
      var headImg = document.createElement('img');
      headImg.src = iconUrl;
      headImg.alt = config.botName || 'Bot';
      headImg.referrerPolicy = 'no-referrer';
      headImg.onerror = function () {
        avatar.textContent = '';
        avatar.appendChild(createChatSvg(18));
      };
      avatar.appendChild(headImg);
    } else {
      avatar.appendChild(createChatSvg(18));
    }

    var title = document.createElement('div');
    title.className = 'gx-title';
    title.textContent = config.botName || 'Store Assistant';

    headInfo.appendChild(avatar);
    headInfo.appendChild(title);

    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'gx-close';
    closeBtn.setAttribute('aria-label', 'Close chat');
    closeBtn.appendChild(createCloseSvg(16));

    head.appendChild(headInfo);
    head.appendChild(closeBtn);

    var msgs = document.createElement('div');
    msgs.className = 'gx-msgs';

    var promptsBar = document.createElement('div');
    promptsBar.className = 'gx-prompts';

    var form = document.createElement('form');
    form.className = 'gx-form';

    var input = document.createElement('input');
    input.type = 'text';
    input.className = 'gx-input';
    input.maxLength = 1000;
    input.placeholder = config.placeholder || 'Type your message...';

    var sendBtn = document.createElement('button');
    sendBtn.type = 'submit';
    sendBtn.className = 'gx-send';
    sendBtn.setAttribute('aria-label', 'Send message');
    sendBtn.appendChild(createSendSvg());

    form.appendChild(input);
    form.appendChild(sendBtn);

    panel.appendChild(head);
    panel.appendChild(msgs);
    panel.appendChild(promptsBar);
    panel.appendChild(form);

    if (showPoweredBy) {
      var powered = document.createElement('div');
      powered.className = 'gx-powered';
      var poweredLink = document.createElement('a');
      poweredLink.href = 'https://graxion.in';
      poweredLink.target = '_blank';
      poweredLink.rel = 'noopener noreferrer';
      var poweredLabel = document.createElement('span');
      poweredLabel.textContent = 'Powered by';
      var poweredLogo = document.createElement('img');
      poweredLogo.src = poweredLogoUrl;
      poweredLogo.alt = 'Graxion';
      poweredLogo.referrerPolicy = 'no-referrer';
      poweredLogo.onerror = function () {
        if (poweredLogo.parentNode) poweredLogo.parentNode.removeChild(poweredLogo);
      };
      var poweredBrand = document.createElement('strong');
      poweredBrand.textContent = 'Graxion';
      poweredLink.appendChild(poweredLabel);
      poweredLink.appendChild(poweredLogo);
      poweredLink.appendChild(poweredBrand);
      powered.appendChild(poweredLink);
      panel.appendChild(powered);
    }

    // Launcher button wrapper with 3 concentric pebble-on-water rings
    var launcherWrap = document.createElement('div');
    launcherWrap.className = 'gx-btn-wrap';

    ['r1', 'r2', 'r3'].forEach(function (cls) {
      var ring = document.createElement('span');
      ring.className = 'gx-wave-ring ' + cls;
      ring.setAttribute('aria-hidden', 'true');
      launcherWrap.appendChild(ring);
    });

    var launcher = document.createElement('button');
    launcher.type = 'button';
    launcher.className = 'gx-btn';
    launcher.setAttribute('aria-label', 'Open chat');
    launcherWrap.appendChild(launcher);

    function spawnTouchWave() {
      var w1 = document.createElement('span');
      w1.className = 'gx-touch-wave';
      w1.setAttribute('aria-hidden', 'true');
      var w2 = document.createElement('span');
      w2.className = 'gx-touch-wave d2';
      w2.setAttribute('aria-hidden', 'true');
      launcherWrap.insertBefore(w1, launcher);
      launcherWrap.insertBefore(w2, launcher);
      setTimeout(function () {
        if (w1.parentNode) w1.parentNode.removeChild(w1);
        if (w2.parentNode) w2.parentNode.removeChild(w2);
      }, 1450);
    }

    function renderLauncherIcon() {
      launcher.textContent = '';
      if (isOpen) {
        launcher.appendChild(createCloseSvg(closeSvgPx));
        return;
      }
      if (iconUrl) {
        var img = document.createElement('img');
        img.src = iconUrl;
        img.alt = config.botName || 'Chat';
        img.referrerPolicy = 'no-referrer';
        img.onerror = function () {
          launcher.textContent = '';
          launcher.appendChild(createChatSvg(iconSvgPx));
        };
        launcher.appendChild(img);
      } else {
        launcher.appendChild(createChatSvg(iconSvgPx));
      }
    }
    renderLauncherIcon();

    function appendMessage(role, text, extraClass) {
      var bubble = document.createElement('div');
      bubble.className = 'gx-msg ' + (role === 'user' ? 'user' : 'assistant') + (extraClass ? ' ' + extraClass : '');
      bubble.textContent = String(text || '');
      msgs.appendChild(bubble);
      msgs.scrollTop = msgs.scrollHeight;
      return bubble;
    }

    function renderWelcomeAndPrompts() {
      if (msgs.children.length === 0 && config.welcomeMessage) {
        appendMessage('assistant', config.welcomeMessage);
      }
      promptsBar.textContent = '';
      var prompts = Array.isArray(config.quickPrompts) ? config.quickPrompts.slice(0, 5) : [];
      if (prompts.length === 0) {
        promptsBar.style.display = 'none';
        return;
      }
      promptsBar.style.display = 'flex';
      prompts.forEach(function (label) {
        var clean = String(label || '').trim();
        if (!clean) return;
        var chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'gx-prompt';
        chip.textContent = clean;
        chip.addEventListener('click', function () {
          sendMessage(clean);
        });
        promptsBar.appendChild(chip);
      });
    }

    function loadHistory() {
      if (historyLoaded) return;
      historyLoaded = true;
      fetch(apiBase + '/api/widget/history/' + encodeURIComponent(publicKey) + '?visitorId=' + encodeURIComponent(visitorId), {
        method: 'GET',
        credentials: 'omit',
      })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (json) {
          var list = json && json.data && Array.isArray(json.data.messages) ? json.data.messages : [];
          if (list.length > 0) {
            msgs.textContent = '';
            list.forEach(function (m) {
              appendMessage(m.role, m.content);
            });
            promptsBar.style.display = 'none';
          } else {
            renderWelcomeAndPrompts();
          }
        })
        .catch(function () {
          renderWelcomeAndPrompts();
        });
    }

    function sendMessage(rawText, existingBubble) {
      var text = String(rawText || '').trim();
      if (!text || isSending) return;
      isSending = true;
      sendBtn.disabled = true;
      input.value = '';
      promptsBar.style.display = 'none';

      var userBubble = existingBubble || appendMessage('user', text);
      userBubble.style.opacity = '0.78';
      userBubble.title = 'Sending...';
      userBubble.style.cursor = 'default';
      var typingEl = appendMessage('assistant', 'Typing...', 'typing');

      function markFailed(msg) {
        userBubble.style.opacity = '0.85';
        userBubble.style.cursor = 'pointer';
        userBubble.style.outline = '1px solid rgba(239,68,68,0.65)';
        userBubble.title = (msg || 'Failed to send') + ' — click to retry';
        userBubble.onclick = function () {
          userBubble.onclick = null;
          userBubble.style.outline = '';
          sendMessage(text, userBubble);
        };
      }

      fetch(apiBase + '/api/widget/message/' + encodeURIComponent(publicKey), {
        method: 'POST',
        credentials: 'omit',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ visitorId: visitorId, message: text }),
      })
        .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, data: d }; }); })
        .then(function (res) {
          if (typingEl.parentNode) typingEl.parentNode.removeChild(typingEl);
          if (!res.ok) {
            markFailed(res.data && res.data.message);
            appendMessage('assistant', (res.data && res.data.message) || 'Could not send message right now.');
            return;
          }
          userBubble.style.opacity = '1';
          userBubble.title = '';
          userBubble.onclick = null;
          if (res.data && res.data.data && res.data.data.reply) {
            appendMessage('assistant', res.data.data.reply);
          } else if (res.data && res.data.data && res.data.data.handoff) {
            appendMessage('assistant', 'Our team has received your message and will reply shortly.');
          }
        })
        .catch(function () {
          if (typingEl.parentNode) typingEl.parentNode.removeChild(typingEl);
          markFailed('Connection issue');
          appendMessage('assistant', 'Connection issue. Tap your message to retry.');
        })
        .finally(function () {
          isSending = false;
          sendBtn.disabled = false;
          input.focus();
        });
    }

    function toggleOpen(nextState) {
      isOpen = typeof nextState === 'boolean' ? nextState : !isOpen;
      if (isOpen) {
        panel.classList.add('open');
        launcherWrap.classList.add('open');
        loadHistory();
        setTimeout(function () { input.focus(); }, 60);
      } else {
        panel.classList.remove('open');
        launcherWrap.classList.remove('open');
      }
      renderLauncherIcon();
    }

    launcher.addEventListener('pointerdown', spawnTouchWave);
    launcher.addEventListener('click', function () { toggleOpen(); });
    closeBtn.addEventListener('click', function () { toggleOpen(false); });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      sendMessage(input.value);
    });
    panel.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') toggleOpen(false);
    });

    if (isTop) {
      wrap.appendChild(launcherWrap);
      wrap.appendChild(panel);
    } else {
      wrap.appendChild(panel);
      wrap.appendChild(launcherWrap);
    }
    shadow.appendChild(wrap);
  }

  fetch(apiBase + '/api/widget/config/' + encodeURIComponent(publicKey), {
    method: 'GET',
    credentials: 'omit',
  })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (json) {
      if (json && json.status === 'success' && json.data) {
        mountWidget(json.data);
      }
    })
    .catch(function () {});
})();
