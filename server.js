const express = require('express');
const http = require('http');
const os = require('os');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
  pingInterval: 10000,
  pingTimeout: 20000,
  maxHttpBufferSize: 1e6
});

const PORT = process.env.PORT || 3000;
const MAX_PLAYERS = 10;
const MAX_ROOMS = 200;
const CHOOSE_WORD_SECONDS = 45;
const TURN_END_SECONDS = 6;
const MAX_CANVAS_OPS = 2000;

const AVATARS = ['🐶', '🐱', '🦊', '🐼', '🐨', '🐯', '🦁', '🐸', '🐙', '🦄', '🐧', '🐹'];

app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});
app.use(express.static(path.join(__dirname, 'public')));

app.get('/health', (_req, res) => {
  res.json({ ok: true, rooms: rooms.size, uptime: Math.round(process.uptime()) });
});

/**
 * rooms: Map<roomCode, RoomState>
 */
const rooms = new Map();

function createRoom(code) {
  return {
    code,
    phase: 'LOBBY', // 'LOBBY' | 'CHOOSING_WORD' | 'DRAWING' | 'TURN_END' | 'GAME_OVER'
    hostToken: null,
    settings: {
      totalRounds: 2,
      drawTime: 90
    },
    players: [], // [{ token, socketId, name, avatar, score, turnScore, online, guessed, guessRank }]
    currentRound: 0,
    drawerQueue: [], // array of player tokens for current round
    currentDrawerToken: null,
    secretWord: '',
    category: '',
    revealedIndices: new Set(),
    phaseDeadline: 0,
    timerInterval: null,
    phaseTimeout: null,
    canvasOps: [], // [{ id, type: 'stroke'|'fill'|'clear', ... }]
    guessCount: 0,
    lastResultReason: ''
  };
}

function cleanText(val, maxLen) {
  if (typeof val !== 'string') return '';
  return val.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

function normalizeAnswer(str) {
  return cleanText(str, 40)
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function editDistance(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 99;
  const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 0; i <= a.length; i++) dp[i][0] = i;
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
    }
  }
  return dp[a.length][b.length];
}

function isCloseGuess(guessNorm, answerNorm) {
  if (!answerNorm || answerNorm.length < 2 || !guessNorm) return false;
  if (guessNorm === answerNorm) return false;
  const dist = editDistance(guessNorm, answerNorm);
  if (dist === 1) return true;
  if (answerNorm.length >= 4 && dist === 2) return true;
  return false;
}

function buildMaskedWord(room) {
  const chars = Array.from(room.secretWord);
  return chars
    .map((ch, idx) => {
      if (ch === ' ') return '  ';
      if (room.revealedIndices.has(idx)) return ch;
      return '＿';
    })
    .join(' ');
}

function countNonSpaceChars(word) {
  return Array.from(word).filter((c) => c !== ' ').length;
}

function clearRoomTimers(room) {
  if (room.timerInterval) {
    clearInterval(room.timerInterval);
    room.timerInterval = null;
  }
  if (room.phaseTimeout) {
    clearTimeout(room.phaseTimeout);
    room.phaseTimeout = null;
  }
}

function getOnlinePlayers(room) {
  return room.players.filter((p) => p.online);
}

function ensureHost(room) {
  const currentHost = room.players.find((p) => p.token === room.hostToken && p.online);
  if (currentHost) return;
  const firstOnline = room.players.find((p) => p.online);
  if (firstOnline) {
    room.hostToken = firstOnline.token;
    broadcastSystemMsg(room, `👑 ${firstOnline.name} 成为了新房主`);
  }
}

function buildRoomSnapshotForPlayer(room, viewerToken) {
  const isDrawer = room.currentDrawerToken === viewerToken;
  const viewer = room.players.find((p) => p.token === viewerToken);
  const canSeeAnswer =
    room.phase === 'TURN_END' ||
    room.phase === 'GAME_OVER' ||
    isDrawer ||
    Boolean(viewer && viewer.guessed);

  const timeLeft = room.phaseDeadline
    ? Math.max(0, Math.ceil((room.phaseDeadline - Date.now()) / 1000))
    : 0;

  return {
    code: room.code,
    phase: room.phase,
    hostToken: room.hostToken,
    settings: room.settings,
    currentRound: room.currentRound,
    currentDrawerToken: room.currentDrawerToken,
    timeLeft,
    category: room.category,
    wordLength: room.secretWord ? countNonSpaceChars(room.secretWord) : 0,
    maskedWord: room.secretWord ? buildMaskedWord(room) : '',
    answer: canSeeAnswer ? room.secretWord : null,
    canRevealHint:
      room.phase === 'DRAWING' &&
      isDrawer &&
      countNonSpaceChars(room.secretWord) >= 2 &&
      room.revealedIndices.size < Math.max(1, Math.floor(countNonSpaceChars(room.secretWord) / 2)),
    lastResultReason: room.lastResultReason,
    players: room.players.map((p) => ({
      token: p.token,
      name: p.name,
      avatar: p.avatar,
      score: p.score,
      turnScore: p.turnScore,
      online: p.online,
      guessed: p.guessed,
      guessRank: p.guessRank
    }))
  };
}

function broadcastRoomState(room) {
  for (const p of room.players) {
    if (p.online && p.socketId) {
      io.to(p.socketId).emit('room:state', buildRoomSnapshotForPlayer(room, p.token));
    }
  }
}

function broadcastSystemMsg(room, text, tone = 'info') {
  io.to(room.code).emit('chat:message', {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    type: 'system',
    tone,
    text,
    ts: Date.now()
  });
}

function schedulePhaseTimer(room, seconds, onExpire) {
  clearRoomTimers(room);
  room.phaseDeadline = Date.now() + seconds * 1000;
  room.timerInterval = setInterval(() => {
    const left = Math.max(0, Math.ceil((room.phaseDeadline - Date.now()) / 1000));
    io.to(room.code).emit('room:tick', { timeLeft: left, phase: room.phase });
  }, 1000);
  room.phaseTimeout = setTimeout(() => {
    clearRoomTimers(room);
    onExpire();
  }, seconds * 1000);
}

function startNewGame(room) {
  const online = getOnlinePlayers(room);
  if (online.length < 2) {
    return { ok: false, error: '至少需要 2 名在线玩家才能开始游戏' };
  }
  for (const p of room.players) {
    p.score = 0;
    p.turnScore = 0;
    p.guessed = false;
    p.guessRank = 0;
  }
  room.currentRound = 1;
  room.drawerQueue = online.map((p) => p.token);
  broadcastSystemMsg(room, `🎮 游戏开始！共 ${room.settings.totalRounds} 轮，每回合 ${room.settings.drawTime} 秒`, 'success');
  advanceToNextTurn(room);
  return { ok: true };
}

function advanceToNextTurn(room) {
  clearRoomTimers(room);

  if (getOnlinePlayers(room).length < 2) {
    endGame(room, '在线玩家不足 2 人，本局提前结算');
    return;
  }

  // Pull next online player from queue
  let nextToken = null;
  while (room.drawerQueue.length > 0) {
    const candidate = room.drawerQueue.shift();
    const player = room.players.find((p) => p.token === candidate && p.online);
    if (player) {
      nextToken = candidate;
      break;
    }
  }

  if (!nextToken) {
    // Round completed
    if (room.currentRound >= room.settings.totalRounds) {
      endGame(room, '所有轮次已完成！');
      return;
    }
    room.currentRound += 1;
    room.drawerQueue = getOnlinePlayers(room).map((p) => p.token);
    broadcastSystemMsg(room, `🔔 进入第 ${room.currentRound} / ${room.settings.totalRounds} 轮！`, 'info');
    advanceToNextTurn(room);
    return;
  }

  room.phase = 'CHOOSING_WORD';
  room.currentDrawerToken = nextToken;
  room.secretWord = '';
  room.category = '';
  room.revealedIndices = new Set();
  room.canvasOps = [];
  room.guessCount = 0;
  room.lastResultReason = '';

  for (const p of room.players) {
    p.guessed = false;
    p.guessRank = 0;
    p.turnScore = 0;
  }

  io.to(room.code).emit('canvas:sync', []);

  const drawer = room.players.find((p) => p.token === nextToken);
  broadcastSystemMsg(room, `✏️ 轮到 ${drawer ? drawer.name : '画手'} 自由出题并作画！`);

  schedulePhaseTimer(room, CHOOSE_WORD_SECONDS, () => {
    const d = room.players.find((p) => p.token === room.currentDrawerToken);
    broadcastSystemMsg(room, `⏰ ${d ? d.name : '画手'} 出题超时，自动跳过本回合`, 'warn');
    advanceToNextTurn(room);
  });

  broadcastRoomState(room);
}

function beginDrawingPhase(room, word, category) {
  room.phase = 'DRAWING';
  room.secretWord = word;
  room.category = category;
  room.revealedIndices = new Set();
  room.canvasOps = [];
  room.guessCount = 0;

  const drawer = room.players.find((p) => p.token === room.currentDrawerToken);
  const len = countNonSpaceChars(word);
  const catText = category ? `（提示：${category}）` : '';
  broadcastSystemMsg(room, `🎨 ${drawer ? drawer.name : '画手'} 已出好题目：共 ${len} 个字${catText}，快在聊天框猜词吧！`, 'success');

  schedulePhaseTimer(room, room.settings.drawTime, () => {
    finishTurn(room, '⏰ 时间到！');
  });

  broadcastRoomState(room);
}

function checkAllGuessed(room) {
  const guessers = room.players.filter(
    (p) => p.online && p.token !== room.currentDrawerToken
  );
  if (guessers.length === 0) {
    finishTurn(room, '没有其他在线猜词玩家，本回合结束');
    return;
  }
  if (guessers.every((p) => p.guessed)) {
    finishTurn(room, '🎉 所有人都猜对啦！');
  }
}

function finishTurn(room, reason) {
  if (room.phase !== 'DRAWING') return;
  clearRoomTimers(room);
  room.phase = 'TURN_END';
  room.lastResultReason = reason;

  broadcastSystemMsg(room, `${reason} 本回合答案是：【${room.secretWord}】`, 'highlight');

  schedulePhaseTimer(room, TURN_END_SECONDS, () => {
    advanceToNextTurn(room);
  });

  broadcastRoomState(room);
}

function endGame(room, reason) {
  clearRoomTimers(room);
  room.phase = 'GAME_OVER';
  room.lastResultReason = reason;
  room.phaseDeadline = 0;
  broadcastSystemMsg(room, `🏆 游戏结束！${reason}`, 'highlight');
  broadcastRoomState(room);
}

io.on('connection', (socket) => {
  let joinedRoomCode = null;
  let playerToken = null;
  let lastChatAt = 0;

  socket.on('room:join', (payload = {}, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const rawRoom = cleanText(payload.roomCode || '8888', 12).toUpperCase() || '8888';
    const name = cleanText(payload.name, 16);
    const token = cleanText(payload.token, 64);
    const avatar = AVATARS.includes(payload.avatar)
      ? payload.avatar
      : AVATARS[Math.floor(Math.random() * AVATARS.length)];

    if (!name) {
      return reply({ ok: false, error: '请输入你的昵称（1~16 个字符）' });
    }
    if (!token) {
      return reply({ ok: false, error: '客户端会话标识无效，请刷新重试' });
    }

    let room = rooms.get(rawRoom);
    if (!room) {
      if (rooms.size >= MAX_ROOMS) {
        // 优先回收无人在线的空闲房间，防止恶意高频刷房间导致内存耗尽
        for (const [code, r] of rooms.entries()) {
          if (getOnlinePlayers(r).length === 0) {
            clearRoomTimers(r);
            rooms.delete(code);
            break;
          }
        }
      }
      if (rooms.size >= MAX_ROOMS) {
        return reply({ ok: false, error: '当前服务器房间数已达上限，请稍后再试' });
      }
      room = createRoom(rawRoom);
      rooms.set(rawRoom, room);
    }

    let player = room.players.find((p) => p.token === token);
    const onlineCount = getOnlinePlayers(room).length;

    if (!player) {
      // If room already has 10 entries including offline ones in LOBBY, prune offline ones first if full
      if (room.players.length >= MAX_PLAYERS) {
        const offlineIdx = room.players.findIndex((p) => !p.online);
        if (offlineIdx !== -1 && onlineCount < MAX_PLAYERS) {
          room.players.splice(offlineIdx, 1);
        }
      }
      if (getOnlinePlayers(room).length >= MAX_PLAYERS || room.players.length >= MAX_PLAYERS) {
        return reply({ ok: false, error: `房间 [${rawRoom}] 已满（上限 ${MAX_PLAYERS} 人）` });
      }

      player = {
        token,
        socketId: socket.id,
        name,
        avatar,
        score: 0,
        turnScore: 0,
        online: true,
        guessed: false,
        guessRank: 0
      };
      room.players.push(player);
      if (!room.hostToken) {
        room.hostToken = token;
      }
      joinedRoomCode = rawRoom;
      playerToken = token;
      socket.join(rawRoom);

      broadcastSystemMsg(room, `👋 ${player.avatar} ${player.name} 加入了房间（当前 ${getOnlinePlayers(room).length}/${MAX_PLAYERS} 人）`);
    } else {
      // Reconnecting player
      if (player.socketId && player.socketId !== socket.id) {
        const oldSock = io.sockets.sockets.get(player.socketId);
        if (oldSock) oldSock.leave(rawRoom);
      }
      player.socketId = socket.id;
      player.name = name;
      player.avatar = avatar;
      const wasOffline = !player.online;
      player.online = true;
      joinedRoomCode = rawRoom;
      playerToken = token;
      socket.join(rawRoom);
      if (!room.hostToken) {
        room.hostToken = token;
      }
      if (wasOffline) {
        broadcastSystemMsg(room, `🔄 ${player.avatar} ${player.name} 重新连接回房间`);
      }
    }

    ensureHost(room);
    socket.emit('canvas:sync', room.canvasOps);
    broadcastRoomState(room);
    reply({ ok: true, roomCode: rawRoom, token });
  });

  socket.on('room:settings', (payload = {}) => {
    const room = rooms.get(joinedRoomCode);
    if (!room || room.hostToken !== playerToken) return;
    if (room.phase !== 'LOBBY' && room.phase !== 'GAME_OVER') return;

    const rounds = Number(payload.totalRounds);
    const drawTime = Number(payload.drawTime);
    if ([1, 2, 3, 4, 5].includes(rounds)) {
      room.settings.totalRounds = rounds;
    }
    if ([60, 90, 120, 150].includes(drawTime)) {
      room.settings.drawTime = drawTime;
    }
    broadcastRoomState(room);
  });

  socket.on('room:kick', (payload = {}) => {
    const room = rooms.get(joinedRoomCode);
    if (!room || room.hostToken !== playerToken) return;
    const targetToken = cleanText(payload.targetToken, 64);
    if (!targetToken || targetToken === playerToken) return;

    const idx = room.players.findIndex((p) => p.token === targetToken);
    if (idx === -1) return;
    const [removed] = room.players.splice(idx, 1);
    if (removed.socketId) {
      io.to(removed.socketId).emit('room:kicked', { reason: '你已被房主移出房间' });
      const targetSock = io.sockets.sockets.get(removed.socketId);
      if (targetSock) targetSock.leave(room.code);
    }
    room.drawerQueue = room.drawerQueue.filter((t) => t !== targetToken);
    broadcastSystemMsg(room, `🚪 ${removed.name} 已被房主移出房间`);

    if (room.currentDrawerToken === targetToken && (room.phase === 'CHOOSING_WORD' || room.phase === 'DRAWING')) {
      advanceToNextTurn(room);
    } else if (room.phase === 'DRAWING') {
      checkAllGuessed(room);
      broadcastRoomState(room);
    } else {
      broadcastRoomState(room);
    }
  });

  socket.on('game:start', (_payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const room = rooms.get(joinedRoomCode);
    if (!room) return reply({ ok: false, error: '房间不存在' });
    if (room.hostToken !== playerToken) return reply({ ok: false, error: '只有房主可以开始游戏' });
    if (room.phase !== 'LOBBY' && room.phase !== 'GAME_OVER') {
      return reply({ ok: false, error: '游戏已经在进行中' });
    }
    const res = startNewGame(room);
    reply(res);
  });

  socket.on('game:backToLobby', () => {
    const room = rooms.get(joinedRoomCode);
    if (!room || room.hostToken !== playerToken) return;
    clearRoomTimers(room);
    room.phase = 'LOBBY';
    room.secretWord = '';
    room.category = '';
    room.currentDrawerToken = null;
    room.canvasOps = [];
    io.to(room.code).emit('canvas:sync', []);
    broadcastRoomState(room);
  });

  socket.on('word:submit', (payload = {}, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const room = rooms.get(joinedRoomCode);
    if (!room || room.phase !== 'CHOOSING_WORD' || room.currentDrawerToken !== playerToken) {
      return reply({ ok: false, error: '当前不是你的出题阶段' });
    }
    const word = cleanText(payload.word, 20);
    const category = cleanText(payload.category, 12);
    if (!word || countNonSpaceChars(word) < 1) {
      return reply({ ok: false, error: '请输入至少 1 个有效字符的题目' });
    }
    beginDrawingPhase(room, word, category);
    reply({ ok: true });
  });

  socket.on('word:skip', () => {
    const room = rooms.get(joinedRoomCode);
    if (!room) return;
    const isDrawer = room.currentDrawerToken === playerToken;
    const isHost = room.hostToken === playerToken;
    if (!isDrawer && !isHost) return;

    if (room.phase === 'CHOOSING_WORD') {
      const d = room.players.find((p) => p.token === room.currentDrawerToken);
      broadcastSystemMsg(room, `⏭️ ${d ? d.name : '画手'} 跳过了本次出题`, 'warn');
      advanceToNextTurn(room);
    } else if (room.phase === 'DRAWING' && isDrawer) {
      finishTurn(room, '⏭️ 画手主动结束了本回合');
    }
  });

  socket.on('word:revealHint', () => {
    const room = rooms.get(joinedRoomCode);
    if (!room || room.phase !== 'DRAWING' || room.currentDrawerToken !== playerToken) return;

    const chars = Array.from(room.secretWord);
    const totalNonSpace = countNonSpaceChars(room.secretWord);
    const maxReveals = Math.max(1, Math.floor(totalNonSpace / 2));
    if (totalNonSpace < 2 || room.revealedIndices.size >= maxReveals) return;

    const candidates = [];
    chars.forEach((ch, idx) => {
      if (ch !== ' ' && !room.revealedIndices.has(idx)) {
        candidates.push(idx);
      }
    });
    if (candidates.length <= 1) return;

    const pick = candidates[Math.floor(Math.random() * candidates.length)];
    room.revealedIndices.add(pick);
    broadcastSystemMsg(room, `💡 画手放出了一个字提示：${buildMaskedWord(room)}`, 'info');
    broadcastRoomState(room);
  });

  // Canvas operations (strictly authorized for current drawer only)
  socket.on('canvas:op', (op = {}) => {
    const room = rooms.get(joinedRoomCode);
    if (!room || room.phase !== 'DRAWING' || room.currentDrawerToken !== playerToken) return;
    if (!op || typeof op !== 'object') return;

    if (op.type === 'clear') {
      room.canvasOps = [];
      io.to(room.code).emit('canvas:sync', []);
      return;
    }

    if (op.type === 'undo') {
      if (room.canvasOps.length > 0) {
        room.canvasOps.pop();
        io.to(room.code).emit('canvas:sync', room.canvasOps);
      }
      return;
    }

    if (op.type === 'fill') {
      const x = Math.max(0, Math.min(1, Number(op.x) || 0));
      const y = Math.max(0, Math.min(1, Number(op.y) || 0));
      const color = cleanText(op.color, 16) || '#000000';
      const cleanOp = {
        id: cleanText(op.id, 40) || `${Date.now()}`,
        type: 'fill',
        x,
        y,
        color
      };
      if (room.canvasOps.length >= MAX_CANVAS_OPS) room.canvasOps.shift();
      room.canvasOps.push(cleanOp);
      socket.to(room.code).emit('canvas:op', cleanOp);
      return;
    }

    if (op.type === 'stroke-start') {
      const x = Math.max(0, Math.min(1, Number(op.x) || 0));
      const y = Math.max(0, Math.min(1, Number(op.y) || 0));
      const size = Math.max(2, Math.min(48, Number(op.size) || 6));
      const color = op.eraser ? '#FFFFFF' : (cleanText(op.color, 16) || '#111827');
      const stroke = {
        id: cleanText(op.id, 40) || `${Date.now()}`,
        type: 'stroke',
        color,
        size,
        eraser: Boolean(op.eraser),
        points: [[x, y]]
      };
      if (room.canvasOps.length >= MAX_CANVAS_OPS) room.canvasOps.shift();
      room.canvasOps.push(stroke);
      socket.to(room.code).emit('canvas:op', {
        id: stroke.id,
        type: 'stroke-start',
        color: stroke.color,
        size: stroke.size,
        eraser: stroke.eraser,
        x,
        y
      });
      return;
    }

    if (op.type === 'stroke-points') {
      const strokeId = cleanText(op.id, 40);
      if (!strokeId || !Array.isArray(op.points) || op.points.length === 0) return;
      const target = [...room.canvasOps].reverse().find((item) => item.id === strokeId && item.type === 'stroke');
      if (!target || target.points.length > 4000) return;

      const sanitized = [];
      for (const pt of op.points.slice(0, 64)) {
        if (Array.isArray(pt) && pt.length >= 2) {
          const px = Math.max(0, Math.min(1, Number(pt[0]) || 0));
          const py = Math.max(0, Math.min(1, Number(pt[1]) || 0));
          target.points.push([px, py]);
          sanitized.push([px, py]);
        }
      }
      if (sanitized.length > 0) {
        socket.to(room.code).emit('canvas:op', {
          id: strokeId,
          type: 'stroke-points',
          points: sanitized
        });
      }
    }
  });

  // Chat & Guessing
  socket.on('chat:send', (payload = {}) => {
    const now = Date.now();
    if (now - lastChatAt < 250) return; // Basic flood protection
    lastChatAt = now;

    const room = rooms.get(joinedRoomCode);
    if (!room) return;
    const sender = room.players.find((p) => p.token === playerToken);
    if (!sender) return;

    const text = cleanText(payload.text, 80);
    if (!text) return;

    const isDrawer = room.currentDrawerToken === playerToken;

    if (room.phase === 'DRAWING') {
      // If sender is drawer or already guessed -> send ONLY to anti-spoiler secret channel!
      if (isDrawer || sender.guessed) {
        const msg = {
          id: `${now}-${Math.random().toString(36).slice(2, 7)}`,
          type: 'secret-chat',
          senderName: sender.name,
          senderAvatar: sender.avatar,
          roleLabel: isDrawer ? '画手' : '已猜中',
          text,
          ts: now
        };
        for (const p of room.players) {
          if (p.online && p.socketId && (p.token === room.currentDrawerToken || p.guessed)) {
            io.to(p.socketId).emit('chat:message', msg);
          }
        }
        return;
      }

      // Check guess!
      const guessNorm = normalizeAnswer(text);
      const answerNorm = normalizeAnswer(room.secretWord);

      if (answerNorm && guessNorm === answerNorm) {
        room.guessCount += 1;
        sender.guessed = true;
        sender.guessRank = room.guessCount;

        const timeLeft = Math.max(0, Math.ceil((room.phaseDeadline - Date.now()) / 1000));
        const rankBonus = Math.max(40, 110 - (room.guessCount - 1) * 15);
        const speedBonus = Math.round(30 * (timeLeft / Math.max(1, room.settings.drawTime)));
        const gained = rankBonus + speedBonus;

        sender.score += gained;
        sender.turnScore += gained;

        const drawer = room.players.find((p) => p.token === room.currentDrawerToken);
        if (drawer) {
          const drawerGain = 25;
          drawer.score += drawerGain;
          drawer.turnScore += drawerGain;
        }

        io.to(room.code).emit('game:guessed', {
          playerToken: sender.token,
          playerName: sender.name,
          rank: room.guessCount,
          gained
        });

        broadcastSystemMsg(
          room,
          `🎉 ${sender.avatar} ${sender.name} 第 ${room.guessCount} 个猜出了答案！（+${gained} 分）`,
          'success'
        );

        broadcastRoomState(room);
        checkAllGuessed(room);
        return;
      }

      // Check close guess (private hint only to sender!)
      if (isCloseGuess(guessNorm, answerNorm)) {
        socket.emit('chat:message', {
          id: `${now}-${Math.random().toString(36).slice(2, 7)}`,
          type: 'system',
          tone: 'warn',
          text: `💡 悄悄提示你：「${text}」离正确答案已经非常接近了！`,
          ts: now
        });
      }
    }

    // Normal public chat message
    io.to(room.code).emit('chat:message', {
      id: `${now}-${Math.random().toString(36).slice(2, 7)}`,
      type: 'chat',
      senderName: sender.name,
      senderAvatar: sender.avatar,
      text,
      ts: now
    });
  });

  socket.on('disconnect', () => {
    if (!joinedRoomCode || !playerToken) return;
    const room = rooms.get(joinedRoomCode);
    if (!room) return;

    const player = room.players.find((p) => p.token === playerToken);
    if (!player || player.socketId !== socket.id) return;

    player.online = false;
    broadcastSystemMsg(room, `⚠️ ${player.name} 连接已断开`);

    const remainingOnline = getOnlinePlayers(room);
    if (remainingOnline.length === 0) {
      clearRoomTimers(room);
      // Clean up empty room after 5 minutes if nobody reconnects
      setTimeout(() => {
        const checkRoom = rooms.get(joinedRoomCode);
        if (checkRoom && getOnlinePlayers(checkRoom).length === 0) {
          clearRoomTimers(checkRoom);
          rooms.delete(joinedRoomCode);
        }
      }, 5 * 60 * 1000);
      return;
    }

    ensureHost(room);

    if (room.phase === 'LOBBY') {
      broadcastRoomState(room);
      return;
    }

    if (room.currentDrawerToken === playerToken && (room.phase === 'CHOOSING_WORD' || room.phase === 'DRAWING')) {
      // Give drawer 8 seconds grace window to auto-reconnect (e.g. mobile network blip) before skipping turn
      setTimeout(() => {
        const latestRoom = rooms.get(joinedRoomCode);
        if (!latestRoom) return;
        const latestDrawer = latestRoom.players.find((p) => p.token === playerToken);
        if (
          latestDrawer &&
          !latestDrawer.online &&
          latestRoom.currentDrawerToken === playerToken &&
          (latestRoom.phase === 'CHOOSING_WORD' || latestRoom.phase === 'DRAWING')
        ) {
          broadcastSystemMsg(latestRoom, `⏭️ 画手 ${latestDrawer.name} 掉线未归，自动切换下一回合`, 'warn');
          advanceToNextTurn(latestRoom);
        }
      }, 8000);
    } else if (room.phase === 'DRAWING') {
      checkAllGuessed(room);
    }

    broadcastRoomState(room);
  });
});

function getLocalIPv4List() {
  const nets = os.networkInterfaces();
  const list = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        list.push(net.address);
      }
    }
  }
  return list;
}

server.listen(PORT, '0.0.0.0', () => {
  const ips = getLocalIPv4List();
  console.log('====================================================');
  console.log('🎨 你画我猜（最多 10 人联机版）服务端已启动！');
  console.log(`👉 本机访问:   http://localhost:${PORT}`);
  ips.forEach((ip) => {
    console.log(`👉 局域网访问: http://${ip}:${PORT}`);
  });
  console.log('👉 异地联机:   运行 tunnel.bat 一键生成公网分享链接');
  console.log('====================================================');
});
