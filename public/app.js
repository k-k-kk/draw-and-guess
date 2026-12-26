(() => {
  const AVATARS = ['🐶', '🐱', '🦊', '🐼', '🐨', '🐯', '🦁', '🐸', '🐙', '🦄', '🐧', '🐹'];
  const PALETTE = [
    '#111827', '#64748b', '#ef4444', '#f97316', '#f59e0b',
    '#eab308', '#22c55e', '#10b981', '#06b6d4', '#3b82f6',
    '#6366f1', '#a855f7', '#ec4899', '#78350f'
  ];
  const WORD_BANK = Array.isArray(window.INSPIRATION_BANK) ? window.INSPIRATION_BANK : [];

  // 生成或读取单标签页独立的会话 token（刷新不断线，同电脑多开标签页也能测试多人！）
  function getOrCreatePlayerToken() {
    let tok = sessionStorage.getItem('dg_player_token');
    if (!tok) {
      tok = 'p_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
      sessionStorage.setItem('dg_player_token', tok);
    }
    return tok;
  }

  const myToken = getOrCreatePlayerToken();
  let selectedAvatar = localStorage.getItem('dg_avatar') || AVATARS[0];
  let currentRoom = null;
  let soundEnabled = true;

  // 轻量合成音效（无需加载外部 mp3）
  let audioCtx = null;
  function playTone(type) {
    if (!soundEnabled) return;
    try {
      if (!audioCtx) {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) return;
        audioCtx = new AudioContextClass();
      }
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const now = audioCtx.currentTime;

      const beep = (freq, start, dur, vol = 0.08, wave = 'sine') => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = wave;
        osc.frequency.setValueAtTime(freq, now + start);
        gain.gain.setValueAtTime(vol, now + start);
        gain.gain.exponentialRampToValueAtTime(0.001, now + start + dur);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now + start);
        osc.stop(now + start + dur);
      };

      if (type === 'correct') {
        beep(523.25, 0, 0.11, 0.1, 'triangle');
        beep(659.25, 0.09, 0.11, 0.1, 'triangle');
        beep(783.99, 0.18, 0.22, 0.12, 'triangle');
      } else if (type === 'turnStart') {
        beep(440, 0, 0.1, 0.08);
        beep(587.33, 0.1, 0.18, 0.09);
      } else if (type === 'tick') {
        beep(880, 0, 0.05, 0.04);
      } else if (type === 'turnEnd') {
        beep(587.33, 0, 0.12, 0.08);
        beep(440, 0.12, 0.22, 0.08);
      }
    } catch (_e) {
      // Ignore audio errors on restricted browsers
    }
  }

  function showToast(text) {
    const container = document.getElementById('toast-container');
    const div = document.createElement('div');
    div.className = 'toast';
    div.textContent = text;
    container.appendChild(div);
    setTimeout(() => div.remove(), 2600);
  }

  // DOM 引用
  const joinScreen = document.getElementById('join-screen');
  const gameScreen = document.getElementById('game-screen');
  const joinForm = document.getElementById('join-form');
  const avatarGrid = document.getElementById('avatar-grid');
  const nicknameInput = document.getElementById('nickname-input');
  const roomInput = document.getElementById('room-input');
  const joinError = document.getElementById('join-error');

  const uiRoomCode = document.getElementById('ui-room-code');
  const copyLinkBtn = document.getElementById('copy-link-btn');
  const uiRoundBadge = document.getElementById('ui-round-badge');
  const uiWordBanner = document.getElementById('ui-word-banner');
  const uiDrawerActions = document.getElementById('ui-drawer-actions');
  const revealHintBtn = document.getElementById('reveal-hint-btn');
  const endTurnBtn = document.getElementById('end-turn-btn');
  const soundToggleBtn = document.getElementById('sound-toggle-btn');
  const uiTimer = document.getElementById('ui-timer');

  const uiPlayerCount = document.getElementById('ui-player-count');
  const playersList = document.getElementById('players-list');

  const overlayLobby = document.getElementById('overlay-lobby');
  const settingRounds = document.getElementById('setting-rounds');
  const settingTime = document.getElementById('setting-time');
  const lobbyHostControls = document.getElementById('lobby-host-controls');
  const lobbyGuestTip = document.getElementById('lobby-guest-tip');
  const startGameBtn = document.getElementById('start-game-btn');

  const overlayChoose = document.getElementById('overlay-choose');
  const chooseDrawerBox = document.getElementById('choose-drawer-box');
  const chooseWaitBox = document.getElementById('choose-wait-box');
  const chooseWaitTitle = document.getElementById('choose-wait-title');
  const wordForm = document.getElementById('word-form');
  const secretWordInput = document.getElementById('secret-word-input');
  const categoryInput = document.getElementById('category-input');
  const ideaCategoryTabs = document.getElementById('idea-category-tabs');
  const refreshIdeasBtn = document.getElementById('refresh-ideas-btn');
  const ideaGrid = document.getElementById('idea-grid');
  const skipChooseBtn = document.getElementById('skip-choose-btn');

  const overlayTurnEnd = document.getElementById('overlay-turn-end');
  const turnEndReason = document.getElementById('turn-end-reason');
  const turnEndAnswer = document.getElementById('turn-end-answer');
  const turnEndScores = document.getElementById('turn-end-scores');

  const overlayGameOver = document.getElementById('overlay-game-over');
  const gameOverReason = document.getElementById('game-over-reason');
  const finalLeaderboard = document.getElementById('final-leaderboard');
  const gameoverHostControls = document.getElementById('gameover-host-controls');
  const gameoverGuestTip = document.getElementById('gameover-guest-tip');
  const playAgainBtn = document.getElementById('play-again-btn');
  const backLobbyBtn = document.getElementById('back-lobby-btn');

  const toolbar = document.getElementById('toolbar');
  const colorPalette = document.getElementById('color-palette');
  const customColorPicker = document.getElementById('custom-color-picker');
  const sizeGroup = document.getElementById('size-group');
  const toolBrushBtn = document.getElementById('tool-brush');
  const toolFillBtn = document.getElementById('tool-fill');
  const toolEraserBtn = document.getElementById('tool-eraser');
  const actionUndoBtn = document.getElementById('action-undo');
  const actionClearBtn = document.getElementById('action-clear');

  const chatChannelBadge = document.getElementById('chat-channel-badge');
  const chatMessages = document.getElementById('chat-messages');
  const chatForm = document.getElementById('chat-form');
  const chatInput = document.getElementById('chat-input');

  // 初始化头像与 URL 房间参数
  function initJoinForm() {
    const params = new URLSearchParams(window.location.search);
    const urlRoom = params.get('room');
    if (urlRoom) {
      roomInput.value = urlRoom.trim().slice(0, 12);
    }
    const savedName = localStorage.getItem('dg_nickname');
    if (savedName) nicknameInput.value = savedName;

    AVATARS.forEach((av) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'avatar-option' + (av === selectedAvatar ? ' selected' : '');
      btn.textContent = av;
      btn.addEventListener('click', () => {
        selectedAvatar = av;
        localStorage.setItem('dg_avatar', av);
        document.querySelectorAll('.avatar-option').forEach((el) => el.classList.remove('selected'));
        btn.classList.add('selected');
      });
      avatarGrid.appendChild(btn);
    });
  }
  initJoinForm();

  // ================= Canvas 绘图引擎 =================
  const canvas = document.getElementById('draw-canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  let currentTool = 'brush'; // 'brush' | 'fill' | 'eraser'
  let currentColor = PALETTE[0];
  let currentSize = 9;
  let isDrawing = false;
  let activeStrokeId = null;
  let lastPoint = null;
  let pendingPoints = [];
  let flushTimer = null;

  // 远端进行中的笔迹缓存: strokeId -> { color, size, lastPoint }
  const remoteStrokes = new Map();

  function resetCanvasWhite() {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  resetCanvasWhite();

  function initToolbar() {
    PALETTE.forEach((hex, i) => {
      const sw = document.createElement('button');
      sw.type = 'button';
      sw.className = 'color-swatch' + (i === 0 ? ' active' : '');
      sw.style.backgroundColor = hex;
      sw.addEventListener('click', () => {
        currentColor = hex;
        if (currentTool === 'eraser') setTool('brush');
        document.querySelectorAll('.color-swatch').forEach((el) => el.classList.remove('active'));
        sw.classList.add('active');
      });
      colorPalette.appendChild(sw);
    });

    customColorPicker.addEventListener('input', (e) => {
      currentColor = e.target.value;
      if (currentTool === 'eraser') setTool('brush');
      document.querySelectorAll('.color-swatch').forEach((el) => el.classList.remove('active'));
    });

    sizeGroup.querySelectorAll('.size-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        currentSize = Number(btn.dataset.size) || 9;
        sizeGroup.querySelectorAll('.size-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });

    toolBrushBtn.addEventListener('click', () => setTool('brush'));
    toolFillBtn.addEventListener('click', () => setTool('fill'));
    toolEraserBtn.addEventListener('click', () => setTool('eraser'));

    actionUndoBtn.addEventListener('click', () => {
      if (!canIDraw()) return;
      socket.emit('canvas:op', { type: 'undo' });
    });

    actionClearBtn.addEventListener('click', () => {
      if (!canIDraw()) return;
      resetCanvasWhite();
      socket.emit('canvas:op', { type: 'clear' });
    });
  }

  function setTool(tool) {
    currentTool = tool;
    [toolBrushBtn, toolFillBtn, toolEraserBtn].forEach((b) => b.classList.remove('active'));
    if (tool === 'brush') toolBrushBtn.classList.add('active');
    if (tool === 'fill') toolFillBtn.classList.add('active');
    if (tool === 'eraser') toolEraserBtn.classList.add('active');
  }
  initToolbar();

  function canIDraw() {
    return (
      currentRoom &&
      currentRoom.phase === 'DRAWING' &&
      currentRoom.currentDrawerToken === myToken
    );
  }

  function getNormalizedCoords(e) {
    const rect = canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) / Math.max(1, rect.width);
    const y = (e.clientY - rect.top) / Math.max(1, rect.height);
    return [
      Math.max(0, Math.min(1, Number(x.toFixed(4)))),
      Math.max(0, Math.min(1, Number(y.toFixed(4))))
    ];
  }

  function drawDot(nx, ny, color, size) {
    const x = nx * canvas.width;
    const y = ny * canvas.height;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, size / 2, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawSegment(p1, p2, color, size) {
    ctx.strokeStyle = color;
    ctx.lineWidth = size;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(p1[0] * canvas.width, p1[1] * canvas.height);
    ctx.lineTo(p2[0] * canvas.width, p2[1] * canvas.height);
    ctx.stroke();
  }

  function hexToRgb(hex) {
    const clean = hex.replace('#', '');
    const full = clean.length === 3
      ? clean.split('').map((c) => c + c).join('')
      : clean.padEnd(6, '0');
    const num = parseInt(full, 16);
    return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
  }

  // 高性能 Flood Fill 油漆桶算法（基于类型化数组队列，消除抗锯齿白边）
  function floodFillCanvas(nx, ny, fillHex) {
    const w = canvas.width;
    const h = canvas.height;
    const sx = Math.max(0, Math.min(w - 1, Math.floor(nx * w)));
    const sy = Math.max(0, Math.min(h - 1, Math.floor(ny * h)));

    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;
    const [fr, fg, fb] = hexToRgb(fillHex);

    const startIdx = (sy * w + sx) * 4;
    const sr = data[startIdx];
    const sg = data[startIdx + 1];
    const sb = data[startIdx + 2];

    if (Math.abs(sr - fr) < 5 && Math.abs(sg - fg) < 5 && Math.abs(sb - fb) < 5) {
      return;
    }

    const visited = new Uint8Array(w * h);
    const queue = new Int32Array(w * h);
    let head = 0;
    let tail = 0;

    const startPos = sy * w + sx;
    queue[tail++] = startPos;
    visited[startPos] = 1;

    const tolerance = 32;
    const matchStart = (pos) => {
      const i = pos * 4;
      return (
        Math.abs(data[i] - sr) <= tolerance &&
        Math.abs(data[i + 1] - sg) <= tolerance &&
        Math.abs(data[i + 2] - sb) <= tolerance
      );
    };

    while (head < tail) {
      const pos = queue[head++];
      const i = pos * 4;
      data[i] = fr;
      data[i + 1] = fg;
      data[i + 2] = fb;
      data[i + 3] = 255;

      const x = pos % w;
      const y = (pos - x) / w;

      if (x > 0) {
        const left = pos - 1;
        if (!visited[left] && matchStart(left)) {
          visited[left] = 1;
          queue[tail++] = left;
        }
      }
      if (x < w - 1) {
        const right = pos + 1;
        if (!visited[right] && matchStart(right)) {
          visited[right] = 1;
          queue[tail++] = right;
        }
      }
      if (y > 0) {
        const up = pos - w;
        if (!visited[up] && matchStart(up)) {
          visited[up] = 1;
          queue[tail++] = up;
        }
      }
      if (y < h - 1) {
        const down = pos + w;
        if (!visited[down] && matchStart(down)) {
          visited[down] = 1;
          queue[tail++] = down;
        }
      }
    }

    ctx.putImageData(imgData, 0, 0);
  }

  function replayAllOps(ops) {
    remoteStrokes.clear();
    resetCanvasWhite();
    if (!Array.isArray(ops)) return;
    for (const op of ops) {
      if (op.type === 'fill') {
        floodFillCanvas(op.x, op.y, op.color);
      } else if (op.type === 'stroke' && Array.isArray(op.points) && op.points.length > 0) {
        const col = op.eraser ? '#FFFFFF' : op.color;
        drawDot(op.points[0][0], op.points[0][1], col, op.size);
        for (let i = 1; i < op.points.length; i++) {
          drawSegment(op.points[i - 1], op.points[i], col, op.size);
        }
      }
    }
  }

  function flushPendingPoints() {
    if (!activeStrokeId || pendingPoints.length === 0) return;
    const batch = pendingPoints.splice(0, pendingPoints.length);
    socket.emit('canvas:op', {
      id: activeStrokeId,
      type: 'stroke-points',
      points: batch
    });
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (!canIDraw()) return;
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);

    const [nx, ny] = getNormalizedCoords(e);

    if (currentTool === 'fill') {
      const id = 'f_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      floodFillCanvas(nx, ny, currentColor);
      socket.emit('canvas:op', {
        id,
        type: 'fill',
        x: nx,
        y: ny,
        color: currentColor
      });
      return;
    }

    isDrawing = true;
    activeStrokeId = 's_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    lastPoint = [nx, ny];
    pendingPoints = [];

    const isEraser = currentTool === 'eraser';
    const drawColor = isEraser ? '#FFFFFF' : currentColor;
    drawDot(nx, ny, drawColor, currentSize);

    socket.emit('canvas:op', {
      id: activeStrokeId,
      type: 'stroke-start',
      color: drawColor,
      size: currentSize,
      eraser: isEraser,
      x: nx,
      y: ny
    });

    if (!flushTimer) {
      flushTimer = setInterval(flushPendingPoints, 28);
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!isDrawing || !canIDraw()) return;
    e.preventDefault();
    const [nx, ny] = getNormalizedCoords(e);
    if (lastPoint && nx === lastPoint[0] && ny === lastPoint[1]) return;

    const drawColor = currentTool === 'eraser' ? '#FFFFFF' : currentColor;
    drawSegment(lastPoint, [nx, ny], drawColor, currentSize);
    lastPoint = [nx, ny];
    pendingPoints.push([nx, ny]);
    if (pendingPoints.length >= 24) {
      flushPendingPoints();
    }
  });

  function stopDrawingPointer(e) {
    if (!isDrawing) return;
    if (e && e.pointerId !== undefined) {
      try {
        canvas.releasePointerCapture(e.pointerId);
      } catch (_err) {}
    }
    flushPendingPoints();
    isDrawing = false;
    activeStrokeId = null;
    lastPoint = null;
    if (flushTimer) {
      clearInterval(flushTimer);
      flushTimer = null;
    }
  }

  canvas.addEventListener('pointerup', stopDrawingPointer);
  canvas.addEventListener('pointercancel', stopDrawingPointer);

  // ================= Socket.IO 联机通信 =================
  const socket = io({
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 800
  });

  let joinedCredentials = null;
  let lastPhase = null;

  function joinRoomRequest(name, roomCode) {
    socket.emit(
      'room:join',
      {
        name,
        roomCode,
        avatar: selectedAvatar,
        token: myToken
      },
      (res) => {
        if (!res || !res.ok) {
          joinError.textContent = (res && res.error) || '加入房间失败，请重试';
          joinError.classList.remove('hidden');
          return;
        }
        joinError.classList.add('hidden');
        joinedCredentials = { name, roomCode: res.roomCode };
        localStorage.setItem('dg_nickname', name);

        // 更新地址栏方便直接复制分享
        const newUrl = `${window.location.pathname}?room=${encodeURIComponent(res.roomCode)}`;
        window.history.replaceState({}, '', newUrl);

        joinScreen.classList.add('hidden');
        gameScreen.classList.remove('hidden');
      }
    );
  }

  joinForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = nicknameInput.value.trim();
    const roomCode = roomInput.value.trim() || '8888';
    joinRoomRequest(name, roomCode);
  });

  // 断线自动重回原房间
  socket.on('connect', () => {
    if (joinedCredentials) {
      joinRoomRequest(joinedCredentials.name, joinedCredentials.roomCode);
    }
  });

  socket.on('room:kicked', (data) => {
    joinedCredentials = null;
    currentRoom = null;
    gameScreen.classList.add('hidden');
    joinScreen.classList.remove('hidden');
    joinError.textContent = (data && data.reason) || '你已被移出房间';
    joinError.classList.remove('hidden');
  });

  socket.on('canvas:sync', (ops) => {
    replayAllOps(ops);
  });

  socket.on('canvas:op', (op) => {
    if (!op) return;
    if (op.type === 'fill') {
      floodFillCanvas(op.x, op.y, op.color);
    } else if (op.type === 'stroke-start') {
      const col = op.eraser ? '#FFFFFF' : op.color;
      drawDot(op.x, op.y, col, op.size);
      remoteStrokes.set(op.id, {
        color: col,
        size: op.size,
        lastPoint: [op.x, op.y]
      });
    } else if (op.type === 'stroke-points') {
      const st = remoteStrokes.get(op.id);
      if (!st || !Array.isArray(op.points)) return;
      for (const pt of op.points) {
        drawSegment(st.lastPoint, pt, st.color, st.size);
        st.lastPoint = pt;
      }
    }
  });

  socket.on('room:tick', ({ timeLeft, phase }) => {
    updateTimerUI(timeLeft, phase);
    if (phase === 'DRAWING' && timeLeft > 0 && timeLeft <= 10) {
      playTone('tick');
    }
  });

  socket.on('game:guessed', () => {
    playTone('correct');
  });

  socket.on('chat:message', (msg) => {
    appendChatMessage(msg);
  });

  socket.on('room:state', (state) => {
    const prevPhase = lastPhase;
    lastPhase = state.phase;
    currentRoom = state;

    if (prevPhase !== state.phase) {
      if (state.phase === 'DRAWING') playTone('turnStart');
      if (state.phase === 'TURN_END' || state.phase === 'GAME_OVER') playTone('turnEnd');
      if (state.phase === 'CHOOSING_WORD' && state.currentDrawerToken === myToken) {
        secretWordInput.value = '';
        categoryInput.value = '';
        renderIdeaBatch();
        setTimeout(() => secretWordInput.focus(), 80);
      }
    }

    renderRoomState(state);
  });

  // ================= UI 渲染（纯 textContent 杜绝 XSS） =================
  function updateTimerUI(timeLeft, phase) {
    if (phase === 'LOBBY' || phase === 'GAME_OVER') {
      uiTimer.textContent = '--';
      uiTimer.classList.remove('urgent');
      return;
    }
    uiTimer.textContent = `${timeLeft}s`;
    if (phase === 'DRAWING' && timeLeft <= 15) {
      uiTimer.classList.add('urgent');
    } else {
      uiTimer.classList.remove('urgent');
    }
  }

  function renderRoomState(state) {
    const isHost = state.hostToken === myToken;
    const isDrawer = state.currentDrawerToken === myToken;
    const me = state.players.find((p) => p.token === myToken);
    const drawer = state.players.find((p) => p.token === state.currentDrawerToken);

    uiRoomCode.textContent = state.code;
    updateTimerUI(state.timeLeft, state.phase);

    if (state.phase === 'LOBBY') {
      uiRoundBadge.classList.add('hidden');
    } else {
      uiRoundBadge.classList.remove('hidden');
      uiRoundBadge.textContent = `第 ${state.currentRound}/${state.settings.totalRounds} 轮`;
    }

    // 顶部题目提示条
    uiDrawerActions.classList.add('hidden');
    if (state.phase === 'LOBBY') {
      uiWordBanner.textContent = '等待开始游戏...';
    } else if (state.phase === 'CHOOSING_WORD') {
      uiWordBanner.textContent = isDrawer
        ? '✏️ 请在下方输入你本轮想画的题目'
        : `🤔 ${drawer ? drawer.name : '画手'} 正在自由出题中...`;
    } else if (state.phase === 'DRAWING') {
      const catSuffix = state.category ? ` · 提示：${state.category}` : '';
      if (isDrawer) {
        uiWordBanner.textContent = `🎨 你的题目：【${state.answer || ''}】（${state.wordLength} 字${catSuffix}）`;
        uiDrawerActions.classList.remove('hidden');
        revealHintBtn.disabled = !state.canRevealHint;
        revealHintBtn.style.opacity = state.canRevealHint ? '1' : '0.45';
      } else if (me && me.guessed) {
        uiWordBanner.textContent = `✅ 你已猜中：【${state.answer || ''}】`;
      } else {
        uiWordBanner.textContent = `${state.maskedWord}  （${state.wordLength} 个字${catSuffix}）`;
      }
    } else if (state.phase === 'TURN_END') {
      uiWordBanner.textContent = `本轮答案：【${state.answer || ''}】`;
    } else if (state.phase === 'GAME_OVER') {
      uiWordBanner.textContent = '🏆 本局已结束';
    }

    // 画笔工具栏：仅当前画手作画时展开，猜词视角与非作画阶段自动收起，把空间留给画板与聊天框
    if (state.phase === 'DRAWING' && isDrawer) {
      toolbar.classList.remove('disabled-toolbar', 'hidden');
    } else {
      toolbar.classList.add('disabled-toolbar', 'hidden');
      if (isDrawing) stopDrawingPointer();
    }

    // 聊天频道提示（防剧透模式）
    const inSecretMode = state.phase === 'DRAWING' && (isDrawer || (me && me.guessed));
    if (inSecretMode) {
      chatChannelBadge.textContent = '🔒 防剧透频道';
      chatChannelBadge.classList.add('secret-mode');
      chatInput.classList.add('secret-input');
      chatInput.placeholder = '当前发言仅画手与已猜中玩家可见，放心吐槽...';
    } else {
      chatChannelBadge.textContent = state.phase === 'DRAWING' ? '公屏猜词' : '房间聊天';
      chatChannelBadge.classList.remove('secret-mode');
      chatInput.classList.remove('secret-input');
      chatInput.placeholder = state.phase === 'DRAWING'
        ? '直接输入答案猜词，或发弹幕聊天...'
        : '发消息和大家聊聊天...';
    }

    // 左侧玩家积分榜
    const onlineCount = state.players.filter((p) => p.online).length;
    uiPlayerCount.textContent = `${onlineCount} / 10`;
    playersList.textContent = '';

    const sortedPlayers = [...state.players].sort((a, b) => b.score - a.score);
    sortedPlayers.forEach((p) => {
      const item = document.createElement('div');
      item.className = 'player-item';
      if (p.token === state.currentDrawerToken && (state.phase === 'DRAWING' || state.phase === 'CHOOSING_WORD')) {
        item.classList.add('is-drawer');
      }
      if (p.guessed && state.phase === 'DRAWING') {
        item.classList.add('has-guessed');
      }
      if (!p.online) {
        item.classList.add('is-offline');
      }

      const info = document.createElement('div');
      info.className = 'player-info';

      const av = document.createElement('span');
      av.className = 'player-avatar';
      av.textContent = p.avatar;

      const meta = document.createElement('div');
      meta.className = 'player-meta';

      const nameRow = document.createElement('div');
      nameRow.className = 'player-name-row';
      const crown = p.token === state.hostToken ? '👑 ' : '';
      const selfTag = p.token === myToken ? ' (我)' : '';
      const offTag = !p.online ? ' [离线]' : '';
      nameRow.textContent = `${crown}${p.name}${selfTag}${offTag}`;

      const scoreRow = document.createElement('div');
      scoreRow.className = 'player-score';
      scoreRow.textContent = `${p.score} 分`;

      meta.appendChild(nameRow);
      meta.appendChild(scoreRow);
      info.appendChild(av);
      info.appendChild(meta);

      const badges = document.createElement('div');
      badges.className = 'player-badges';

      if (p.token === state.currentDrawerToken && (state.phase === 'DRAWING' || state.phase === 'CHOOSING_WORD')) {
        const tag = document.createElement('span');
        tag.className = 'status-tag tag-drawer';
        tag.textContent = '画手';
        badges.appendChild(tag);
      } else if (p.guessed && state.phase === 'DRAWING') {
        const tag = document.createElement('span');
        tag.className = 'status-tag tag-guessed';
        tag.textContent = `#${p.guessRank} 猜中`;
        badges.appendChild(tag);
      }

      if (isHost && p.token !== myToken) {
        const kickBtn = document.createElement('button');
        kickBtn.type = 'button';
        kickBtn.className = 'kick-btn';
        kickBtn.title = `将 ${p.name} 移出房间`;
        kickBtn.textContent = '✕';
        kickBtn.addEventListener('click', () => {
          if (confirm(`确定要将「${p.name}」移出房间吗？`)) {
            socket.emit('room:kick', { targetToken: p.token });
          }
        });
        badges.appendChild(kickBtn);
      }

      item.appendChild(info);
      item.appendChild(badges);
      playersList.appendChild(item);
    });

    // 4 个阶段浮层显隐控制
    overlayLobby.classList.toggle('hidden', state.phase !== 'LOBBY');
    overlayChoose.classList.toggle('hidden', state.phase !== 'CHOOSING_WORD');
    overlayTurnEnd.classList.toggle('hidden', state.phase !== 'TURN_END');
    overlayGameOver.classList.toggle('hidden', state.phase !== 'GAME_OVER');

    if (state.phase === 'LOBBY') {
      settingRounds.value = String(state.settings.totalRounds);
      settingTime.value = String(state.settings.drawTime);
      settingRounds.disabled = !isHost;
      settingTime.disabled = !isHost;
      lobbyHostControls.classList.toggle('hidden', !isHost);
      lobbyGuestTip.classList.toggle('hidden', isHost);
    }

    if (state.phase === 'CHOOSING_WORD') {
      chooseDrawerBox.classList.toggle('hidden', !isDrawer);
      chooseWaitBox.classList.toggle('hidden', isDrawer);
      if (!isDrawer) {
        chooseWaitTitle.textContent = `${drawer ? drawer.avatar + ' ' + drawer.name : '画手'} 正在现场自由出题...`;
      }
    }

    if (state.phase === 'TURN_END') {
      turnEndReason.textContent = state.lastResultReason || '本回合结束';
      turnEndAnswer.textContent = state.answer || '';
      turnEndScores.textContent = '';
      const turnSorted = [...state.players].sort((a, b) => b.turnScore - a.turnScore);
      turnSorted.forEach((p) => {
        const row = document.createElement('div');
        row.className = 'score-row';
        const left = document.createElement('span');
        left.textContent = `${p.avatar} ${p.name}`;
        const right = document.createElement('span');
        right.className = p.turnScore > 0 ? 'score-gain' : '';
        right.textContent = p.turnScore > 0 ? `+${p.turnScore} 分` : '+0 分';
        row.appendChild(left);
        row.appendChild(right);
        turnEndScores.appendChild(row);
      });
    }

    if (state.phase === 'GAME_OVER') {
      gameOverReason.textContent = state.lastResultReason || '';
      finalLeaderboard.textContent = '';
      const medals = ['🥇', '🥈', '🥉'];
      sortedPlayers.forEach((p, idx) => {
        const row = document.createElement('div');
        row.className = 'score-row' + (idx < 3 ? ` top-${idx + 1}` : '');
        const left = document.createElement('span');
        const rankStr = medals[idx] || `#${idx + 1}`;
        left.textContent = `${rankStr} ${p.avatar} ${p.name}`;
        const right = document.createElement('span');
        right.textContent = `${p.score} 分`;
        row.appendChild(left);
        row.appendChild(right);
        finalLeaderboard.appendChild(row);
      });
      gameoverHostControls.classList.toggle('hidden', !isHost);
      gameoverGuestTip.classList.toggle('hidden', isHost);
    }
  }

  function appendChatMessage(msg) {
    if (!msg) return;
    const div = document.createElement('div');

    if (msg.type === 'system') {
      div.className = `chat-item system-msg tone-${msg.tone || 'info'}`;
      div.textContent = msg.text;
    } else if (msg.type === 'secret-chat') {
      div.className = 'chat-item secret-msg';
      const tag = document.createElement('span');
      tag.className = 'secret-tag';
      tag.textContent = msg.roleLabel || '防剧透';
      const sender = document.createElement('span');
      sender.className = 'sender';
      sender.textContent = `${msg.senderAvatar || ''} ${msg.senderName}:`;
      const content = document.createElement('span');
      content.textContent = msg.text;
      div.appendChild(tag);
      div.appendChild(sender);
      div.appendChild(content);
    } else {
      div.className = 'chat-item';
      const sender = document.createElement('span');
      sender.className = 'sender';
      sender.textContent = `${msg.senderAvatar || ''} ${msg.senderName}:`;
      const content = document.createElement('span');
      content.textContent = msg.text;
      div.appendChild(sender);
      div.appendChild(content);
    }

    chatMessages.appendChild(div);
    while (chatMessages.children.length > 150) {
      chatMessages.removeChild(chatMessages.firstChild);
    }
    chatMessages.scrollTop = chatMessages.scrollHeight;
  }

  // ================= 按钮交互事件绑定 =================
  copyLinkBtn.addEventListener('click', async () => {
    const url = window.location.href;
    try {
      await navigator.clipboard.writeText(url);
      showToast('✅ 房间邀请链接已复制，快发给朋友吧！');
    } catch (_e) {
      prompt('复制下方链接发给朋友即可进房：', url);
    }
  });

  soundToggleBtn.addEventListener('click', () => {
    soundEnabled = !soundEnabled;
    soundToggleBtn.textContent = soundEnabled ? '🔊' : '🔇';
    showToast(soundEnabled ? '🔊 音效已开启' : '🔇 音效已静音');
  });

  settingRounds.addEventListener('change', () => {
    socket.emit('room:settings', {
      totalRounds: Number(settingRounds.value),
      drawTime: Number(settingTime.value)
    });
  });

  settingTime.addEventListener('change', () => {
    socket.emit('room:settings', {
      totalRounds: Number(settingRounds.value),
      drawTime: Number(settingTime.value)
    });
  });

  startGameBtn.addEventListener('click', () => {
    socket.emit('game:start', {}, (res) => {
      if (res && !res.ok) {
        showToast(`⚠️ ${res.error}`);
      }
    });
  });

  playAgainBtn.addEventListener('click', () => {
    socket.emit('game:start', {}, (res) => {
      if (res && !res.ok) {
        showToast(`⚠️ ${res.error}`);
      }
    });
  });

  backLobbyBtn.addEventListener('click', () => {
    socket.emit('game:backToLobby');
  });

  // ================= 520+ 分类热梗灵感池（无重复洗牌抽词） =================
  let currentIdeaCat = 'all';
  const shuffledPools = new Map();

  function shuffleArray(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function getSourceList(catId) {
    if (catId === 'all') {
      const all = [];
      for (const group of WORD_BANK) {
        if (Array.isArray(group.items)) {
          for (const pair of group.items) all.push(pair);
        }
      }
      return all;
    }
    const found = WORD_BANK.find((g) => g.id === catId);
    return found && Array.isArray(found.items) ? found.items : [];
  }

  function drawBatchFromPool(catId, count = 8) {
    const source = getSourceList(catId);
    if (source.length === 0) return [];
    let pool = shuffledPools.get(catId) || [];
    const picked = [];
    while (picked.length < Math.min(count, source.length)) {
      if (pool.length === 0) {
        pool = shuffleArray(source);
      }
      const candidate = pool.pop();
      if (!picked.some((item) => item[0] === candidate[0])) {
        picked.push(candidate);
      }
    }
    shuffledPools.set(catId, pool);
    return picked;
  }

  function renderIdeaBatch() {
    if (!ideaGrid) return;
    ideaGrid.textContent = '';
    const batch = drawBatchFromPool(currentIdeaCat, 8);
    batch.forEach(([w, cat]) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'idea-chip' + (secretWordInput.value.trim() === w ? ' selected' : '');

      const wordSpan = document.createElement('span');
      wordSpan.className = 'idea-word';
      wordSpan.textContent = w;

      const catSpan = document.createElement('span');
      catSpan.className = 'idea-cat';
      catSpan.textContent = cat;

      btn.appendChild(wordSpan);
      btn.appendChild(catSpan);

      btn.addEventListener('click', () => {
        secretWordInput.value = w;
        categoryInput.value = cat;
        ideaGrid.querySelectorAll('.idea-chip').forEach((el) => el.classList.remove('selected'));
        btn.classList.add('selected');
      });

      ideaGrid.appendChild(btn);
    });
  }

  function initInspirationBank() {
    if (!ideaCategoryTabs) return;
    const tabs = [{ id: 'all', label: '🎲 全部混抽' }, ...WORD_BANK.map((g) => ({ id: g.id, label: g.label }))];
    tabs.forEach((t) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'idea-tab' + (t.id === currentIdeaCat ? ' active' : '');
      btn.textContent = t.label;
      btn.addEventListener('click', () => {
        currentIdeaCat = t.id;
        ideaCategoryTabs.querySelectorAll('.idea-tab').forEach((el) => el.classList.remove('active'));
        btn.classList.add('active');
        renderIdeaBatch();
      });
      ideaCategoryTabs.appendChild(btn);
    });

    if (refreshIdeasBtn) {
      refreshIdeasBtn.addEventListener('click', () => {
        renderIdeaBatch();
      });
    }

    renderIdeaBatch();
  }
  initInspirationBank();

  wordForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const word = secretWordInput.value.trim();
    const category = categoryInput.value.trim();
    if (!word) {
      showToast('⚠️ 请先输入题目答案');
      return;
    }
    socket.emit('word:submit', { word, category }, (res) => {
      if (res && !res.ok) {
        showToast(`⚠️ ${res.error}`);
      }
    });
  });

  skipChooseBtn.addEventListener('click', () => {
    socket.emit('word:skip');
  });

  revealHintBtn.addEventListener('click', () => {
    socket.emit('word:revealHint');
  });

  endTurnBtn.addEventListener('click', () => {
    if (confirm('确定要提前结束本回合作画并公布答案吗？')) {
      socket.emit('word:skip');
    }
  });

  chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = chatInput.value.trim();
    if (!text) return;
    socket.emit('chat:send', { text });
    chatInput.value = '';
  });
})();
