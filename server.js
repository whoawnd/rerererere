const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const { v4: uuidv4 } = require('uuid');
const path = require('path');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json());

// ============================================================
// 게임 데이터
// ============================================================
const ROLE_INFO = {
  citizen: { name: '시민',   team: 'citizen', color: '#4a9eff', canFight: false, canDuel: false },
  tanker:  { name: '탱커',   team: 'citizen', color: '#00e5cc', canFight: true,  canDuel: true  },
  healer:  { name: '힐러',   team: 'citizen', color: '#2dc653', canFight: true,  canDuel: true  },
  mafia:   { name: '마피아', team: 'mafia',   color: '#e63946', canFight: true,  canDuel: true  },
  spy:     { name: '스파이', team: 'mafia',   color: '#9b5de5', canFight: false, canDuel: false }
};

// 인원수에 따른 역할 풀
function buildRolePool(n) {
  // 마피아 수: 인원의 약 1/3 (최소 1)
  const mafiaCount = Math.max(1, Math.floor(n / 3));
  const spyCount   = mafiaCount >= 2 ? 1 : (n >= 5 ? 1 : 0);
  const specialCount = mafiaCount + spyCount;
  const citizenBase = Math.floor((n - specialCount) * 0.5);
  const tankerCount  = Math.max(1, Math.floor((n - specialCount) * 0.25));
  const healerCount  = Math.max(1, n - specialCount - citizenBase - tankerCount);
  const citizenCount = n - specialCount - tankerCount - healerCount;

  const pool = [];
  for (let i = 0; i < Math.max(0, citizenCount); i++) pool.push('citizen');
  for (let i = 0; i < tankerCount;  i++) pool.push('tanker');
  for (let i = 0; i < healerCount;  i++) pool.push('healer');
  for (let i = 0; i < mafiaCount;   i++) pool.push('mafia');
  for (let i = 0; i < spyCount;     i++) pool.push('spy');
  // 부족하면 citizen으로 채움
  while (pool.length < n) pool.push('citizen');
  return pool.slice(0, n);
}

const ZONES = [
  { id:0,  name:'황금 평원',    type:'plains',    row:0, col:0 },
  { id:1,  name:'어둠의 숲',    type:'forest',    row:0, col:1 },
  { id:2,  name:'바위 언덕',    type:'hills',     row:0, col:2 },
  { id:3,  name:'수정 동굴',    type:'cave',      row:0, col:3 },
  { id:4,  name:'독 늪지',      type:'swamp',     row:0, col:4 },
  { id:5,  name:'폐허 마을',    type:'village',   row:1, col:0 },
  { id:6,  name:'용암 지대',    type:'lava',      row:1, col:1 },
  { id:7,  name:'고대 신전',    type:'temple',    row:1, col:2 },
  { id:8,  name:'광산 갱도',    type:'mine',      row:1, col:3 },
  { id:9,  name:'얼음 설원',    type:'tundra',    row:1, col:4 },
  { id:10, name:'사막 오아시스',type:'desert',    row:2, col:0 },
  { id:11, name:'어둠의 요새',  type:'fortress',  row:2, col:1 },
  { id:12, name:'묘지',         type:'graveyard', row:2, col:2 },
  { id:13, name:'절벽 해안',    type:'coast',     row:2, col:3 },
  { id:14, name:'산 정상',      type:'mountain',  row:2, col:4 }
];

// 지형별 전투 보너스/패널티 (공격/방어 배율)
const TERRAIN_COMBAT = {
  plains:    { atkMod: 1.0,  defMod: 0.9,  desc: '탁 트인 평원 — 방어 불리' },
  forest:    { atkMod: 0.9,  defMod: 1.2,  desc: '울창한 숲 — 방어 유리' },
  hills:     { atkMod: 1.1,  defMod: 1.1,  desc: '높은 언덕 — 균형 유리' },
  cave:      { atkMod: 0.8,  defMod: 1.3,  desc: '어두운 동굴 — 수비 특화' },
  swamp:     { atkMod: 0.8,  defMod: 0.8,  desc: '독 늪지 — 모든 능력 저하' },
  village:   { atkMod: 1.0,  defMod: 1.0,  desc: '폐허 마을 — 표준' },
  lava:      { atkMod: 1.4,  defMod: 0.7,  desc: '용암 지대 — 공격 특화' },
  temple:    { atkMod: 1.2,  defMod: 1.2,  desc: '고대 신전 — 전반 강화' },
  mine:      { atkMod: 0.9,  defMod: 1.1,  desc: '광산 갱도 — 수비 소폭 유리' },
  tundra:    { atkMod: 0.9,  defMod: 0.9,  desc: '얼음 설원 — 소폭 저하' },
  desert:    { atkMod: 1.1,  defMod: 0.8,  desc: '사막 — 공격 소폭 유리' },
  fortress:  { atkMod: 1.3,  defMod: 1.3,  desc: '어둠의 요새 — 마피아 홈그라운드' },
  graveyard: { atkMod: 1.1,  defMod: 0.9,  desc: '묘지 — 공격 소폭 유리' },
  coast:     { atkMod: 1.0,  defMod: 1.0,  desc: '절벽 해안 — 표준' },
  mountain:  { atkMod: 1.2,  defMod: 1.0,  desc: '산 정상 — 공격 유리, 최후 결전지' }
};

const MONSTER_TEMPLATES = [
  { type:'wolf',   name:'늑대',          icon:'🐺', atkPow:8,  turnCost:1, statReward:2 },
  { type:'ghost',  name:'유령',          icon:'👻', atkPow:6,  turnCost:1, statReward:2 },
  { type:'fire',   name:'화염 정령',     icon:'🔥', atkPow:14, turnCost:2, statReward:4 },
  { type:'zombie', name:'좀비',          icon:'🧟', atkPow:10, turnCost:1, statReward:3 },
  { type:'eagle',  name:'독수리',        icon:'🦅', atkPow:12, turnCost:1, statReward:3 },
  { type:'golem',  name:'크리스탈 골렘', icon:'💎', atkPow:20, turnCost:3, statReward:8, isBoss:true }
];

const GIMMICK_TEMPLATES = [
  { type:'chest',   name:'보물상자',    icon:'📦', desc:'능력치 랜덤 획득 (+2~5)' },
  { type:'alchemy', name:'연금술 단지', icon:'⚗️', desc:'공격력 +5' },
  { type:'altar',   name:'마력의 제단', icon:'🔮', desc:'팀 전체 능력치 +3' },
  { type:'portal',  name:'전이 포탈',   icon:'🌀', desc:'다른 구역으로 순간이동' },
  { type:'passage', name:'비밀 통로',   icon:'🕯️', desc:'시민만 사용 가능한 숨겨진 경로' },
  { type:'curse',   name:'저주의 석판', icon:'💀', desc:'랜덤 디버프 (-1~3)' }
];

// ============================================================
// 방 관리
// ============================================================
const rooms = new Map();
const playerToRoom = new Map();

function createRoom(roomId) {
  const zoneData = ZONES.map(z => {
    const monsters = [];
    const gimmicks = [];
    const numM = Math.floor(Math.random() * 3) + 1;
    for (let i = 0; i < numM; i++) {
      const t = MONSTER_TEMPLATES[Math.floor(Math.random() * (MONSTER_TEMPLATES.length - 1))];
      monsters.push({ ...t, id: uuidv4(), alive: true });
    }
    if (Math.random() < 0.2) {
      const boss = MONSTER_TEMPLATES[MONSTER_TEMPLATES.length - 1];
      monsters.push({ ...boss, id: uuidv4(), alive: true });
    }
    const numG = Math.floor(Math.random() * 2) + 1;
    for (let i = 0; i < numG; i++) {
      const t = GIMMICK_TEMPLATES[Math.floor(Math.random() * GIMMICK_TEMPLATES.length)];
      gimmicks.push({ ...t, id: uuidv4(), used: false });
    }
    return { ...z, monsters, gimmicks, closed: false, closingWarning: false, corpses: [] };
  });

  return {
    id: roomId,
    players: new Map(),
    spectators: new Map(),   // 관전자 ws.id → {ws, name}
    phase: 'lobby',
    turn: 0,
    turnCompletedPlayers: new Set(),
    cameras: [],
    closedZones: [],
    zones: zoneData,
    winner: null,
    turnTimer: null,
    pendingDuels: new Map()  // duelId → duelData
  };
}

function createPlayer(ws, name, roomId) {
  return {
    id: ws.id,
    ws,
    name,
    roomId,
    role: null,
    zoneId: Math.floor(Math.random() * 15),
    // HP 없음 — 능력치만
    stats: { attack: 10, defense: 10 },
    alive: true,
    ready: false,
    turnDone: false,
    action: null,
    defenseBoost: 0,
    extraTurnCost: 0,  // 다음 턴 소비 예약 (몬스터 강함 등)
    isSpectator: false
  };
}

// ============================================================
// WebSocket 연결
// ============================================================
wss.on('connection', (ws) => {
  ws.id = uuidv4();
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', (data) => {
    try { handleMessage(ws, JSON.parse(data)); }
    catch (e) { console.error('Parse err:', e.message); }
  });
  ws.on('close', () => handleDisconnect(ws));
  ws.on('error', (err) => console.error('WS error:', err.message));
  send(ws, { type: 'connected', id: ws.id });
});

const heartbeat = setInterval(() => {
  wss.clients.forEach(ws => {
    if (!ws.isAlive) return ws.terminate();
    ws.isAlive = false;
    ws.ping();
  });
}, 30000);
wss.on('close', () => clearInterval(heartbeat));

// ============================================================
// 라우팅
// ============================================================
function handleMessage(ws, msg) {
  const { type, payload } = msg;
  switch (type) {
    case 'joinRoom':       handleJoinRoom(ws, payload);      break;
    case 'joinSpectator':  handleJoinSpectator(ws, payload); break;
    case 'reconnect':      handleReconnect(ws, payload);     break;
    case 'setReady':       handleSetReady(ws, payload);      break;
    case 'startGame':      handleStartGame(ws, payload);     break;
    case 'playerAction':   handlePlayerAction(ws, payload);  break;
    case 'turnComplete':   handleTurnComplete(ws, payload);  break;
    case 'placeCamera':    handlePlaceCamera(ws, payload);   break;
    case 'sendPing':       handleSendPing(ws, payload);      break;
    case 'requestDuel':    handleRequestDuel(ws, payload);   break;
    case 'duelDecision':   handleDuelDecision(ws, payload);  break;
    case 'chat':           handleChat(ws, payload);          break;
    case 'teamChat':       handleTeamChat(ws, payload);      break;
    default:
      send(ws, { type: 'error', payload: { msg: '알 수 없는 메시지 타입' } });
  }
}

// ============================================================
// 로비
// ============================================================
function handleJoinRoom(ws, { name, roomId }) {
  if (!name || !roomId)
    return send(ws, { type: 'error', payload: { msg: '이름과 방 ID가 필요합니다.' } });

  let room = rooms.get(roomId);
  if (!room) { room = createRoom(roomId); rooms.set(roomId, room); }

  if (room.phase !== 'lobby')
    return send(ws, { type: 'error', payload: { msg: '이미 게임이 진행 중입니다. reconnect를 사용하세요.' } });

  if (room.players.size >= 7)
    return send(ws, { type: 'error', payload: { msg: '방이 가득 찼습니다. (최대 7명)' } });

  for (const [, p] of room.players)
    if (p.name === name)
      return send(ws, { type: 'error', payload: { msg: '이미 사용 중인 닉네임입니다.' } });

  const player = createPlayer(ws, name, roomId);
  room.players.set(ws.id, player);
  playerToRoom.set(ws.id, roomId);

  send(ws, { type: 'joinedRoom', payload: { roomId, playerId: ws.id, playerName: name, players: getLobbyPlayers(room) } });
  broadcastToRoom(room, { type: 'lobbyUpdate', payload: { players: getLobbyPlayers(room) } }, ws.id);
  console.log(`[${roomId}] ${name} joined. Total: ${room.players.size}`);
}

// 관전자 입장
function handleJoinSpectator(ws, { name, roomId }) {
  if (!name || !roomId)
    return send(ws, { type: 'error', payload: { msg: '이름과 방 ID가 필요합니다.' } });

  const room = rooms.get(roomId);
  if (!room)
    return send(ws, { type: 'error', payload: { msg: '방을 찾을 수 없습니다.' } });

  room.spectators.set(ws.id, { ws, name });
  playerToRoom.set(ws.id, roomId);

  send(ws, { type: 'spectatorJoined', payload: { roomId, name } });

  if (room.phase === 'playing') {
    broadcastGameState(room);
    send(ws, { type: 'newTurn', payload: { turn: room.turn, timeLimit: 60 } });
  }
  console.log(`[${roomId}] ${name} is now spectating.`);
}

function handleReconnect(ws, { name, roomId }) {
  if (!name || !roomId)
    return send(ws, { type: 'error', payload: { msg: '재접속 정보 없음' } });

  const room = rooms.get(roomId);
  if (!room)
    return send(ws, { type: 'reconnectFailed', payload: { reason: '방을 찾을 수 없습니다.' } });

  let found = null;
  for (const [oldId, p] of room.players) {
    if (p.name === name) {
      found = p;
      room.players.delete(oldId);
      playerToRoom.delete(oldId);
      p.id = ws.id;
      p.ws = ws;
      room.players.set(ws.id, p);
      playerToRoom.set(ws.id, roomId);
      break;
    }
  }

  if (!found) {
    if (room.phase === 'lobby' && room.players.size < 7) {
      handleJoinRoom(ws, { name, roomId });
    } else {
      // 관전자로 전환
      handleJoinSpectator(ws, { name: name + '(관전)', roomId });
    }
    return;
  }

  send(ws, {
    type: 'reconnectSuccess',
    payload: {
      playerId: ws.id, playerName: name, roomId,
      role: found.role,
      roleName: ROLE_INFO[found.role]?.name || '',
      roleColor: ROLE_INFO[found.role]?.color || '',
      team: ROLE_INFO[found.role]?.team || '',
      alive: found.alive
    }
  });

  if (room.phase === 'playing') {
    broadcastGameState(room);
    send(ws, { type: 'newTurn', payload: { turn: room.turn, timeLimit: 60 } });
  }
  console.log(`[${roomId}] ${name} reconnected.`);
}

function handleSetReady(ws, { ready }) {
  const room = getRoomForWs(ws);
  if (!room || room.phase !== 'lobby') return;
  const p = room.players.get(ws.id);
  if (!p) return;
  p.ready = !!ready;
  broadcastToRoom(room, { type: 'lobbyUpdate', payload: { players: getLobbyPlayers(room) } });
}

function handleStartGame(ws, payload) {
  const room = getRoomForWs(ws);
  if (!room || room.phase !== 'lobby') return;
  if (room.players.size < 2)
    return send(ws, { type: 'error', payload: { msg: '최소 2명이 필요합니다.' } });

  assignRoles(room);
  room.phase = 'playing';
  room.turn  = 1;

  for (const [, p] of room.players) {
    if (!p.ws) continue;
    send(p.ws, {
      type: 'roleAssigned',
      payload: {
        role: p.role,
        roleName: ROLE_INFO[p.role].name,
        roleColor: ROLE_INFO[p.role].color,
        team: ROLE_INFO[p.role].team,
        description: getRoleDescription(p.role)
      }
    });
  }

  setTimeout(() => {
    if (room.phase !== 'playing') return;
    broadcastGameState(room);
    broadcastAll(room, { type: 'gameStarted', payload: { turn: room.turn } });
    startTurnTimer(room);
  }, 5000);

  console.log(`[${room.id}] Game started with ${room.players.size} players`);
}

// ============================================================
// 게임 핸들러
// ============================================================
function handlePlayerAction(ws, { actionType, targetZoneId, targetMonsterId, targetGimmickId }) {
  const room = getRoomForWs(ws);
  if (!room || room.phase !== 'playing') return;
  const p = room.players.get(ws.id);
  if (!p || !p.alive || p.turnDone) return;

  p.action = { actionType, targetZoneId, targetMonsterId, targetGimmickId };
  send(ws, { type: 'actionConfirmed', payload: { actionType } });
}

function handleTurnComplete(ws, payload) {
  const room = getRoomForWs(ws);
  if (!room || room.phase !== 'playing') return;
  const p = room.players.get(ws.id);
  if (!p || !p.alive || p.turnDone) return;

  p.turnDone = true;
  room.turnCompletedPlayers.add(ws.id);

  const alive = getAlivePlayers(room);
  broadcastAll(room, {
    type: 'turnStatus',
    payload: { completedCount: room.turnCompletedPlayers.size, totalAlive: alive.length }
  });

  if (room.turnCompletedPlayers.size >= alive.length) processTurn(room);
}

function handlePlaceCamera(ws, { zoneId }) {
  const room = getRoomForWs(ws);
  if (!room || room.phase !== 'playing') return;
  const p = room.players.get(ws.id);
  if (!p || p.role !== 'mafia') return;

  const myCount = room.cameras.filter(c => c.playerId === ws.id).length;
  if (myCount >= 3)
    return send(ws, { type: 'error', payload: { msg: '카메라는 최대 3개' } });

  room.cameras.push({ playerId: ws.id, zoneId, id: uuidv4() });
  send(ws, { type: 'cameraPlaced', payload: { zoneId, cameras: room.cameras.filter(c => c.playerId === ws.id) } });
  broadcastGameState(room);
}

function handleSendPing(ws, { targetZoneId, message }) {
  const room = getRoomForWs(ws);
  if (!room || room.phase !== 'playing') return;
  const p = room.players.get(ws.id);
  if (!p || p.role !== 'citizen' || !p.alive) return;

  let msg = message || '';
  for (const [, q] of room.players)
    if (q.role === 'spy' && q.zoneId === p.zoneId && q.alive && Math.random() < 0.5) {
      msg = distortPingMessage(message); break;
    }

  for (const [, q] of room.players)
    if (q.alive && ROLE_INFO[q.role]?.team === 'citizen' && q.ws)
      send(q.ws, { type: 'pingReceived', payload: {
        from: p.name, fromZone: ZONES[p.zoneId]?.name || '',
        targetZone: ZONES[targetZoneId]?.name || '', targetZoneId, message: msg
      }});
}

// ============================================================
// 플레이어 간 전투 (결투) 시스템
// ============================================================
function handleRequestDuel(ws, { targetPlayerId }) {
  const room = getRoomForWs(ws);
  if (!room || room.phase !== 'playing') return;
  const attacker = room.players.get(ws.id);
  const defender = room.players.get(targetPlayerId);

  if (!attacker || !attacker.alive || attacker.turnDone)
    return send(ws, { type: 'error', payload: { msg: '행동할 수 없는 상태입니다.' } });
  if (!defender || !defender.alive)
    return send(ws, { type: 'error', payload: { msg: '대상 플레이어가 없거나 이미 사망했습니다.' } });
  if (attacker.zoneId !== defender.zoneId)
    return send(ws, { type: 'error', payload: { msg: '같은 구역에 있는 플레이어만 결투 가능합니다.' } });
  if (!ROLE_INFO[attacker.role]?.canDuel)
    return send(ws, { type: 'error', payload: { msg: '이 역할은 결투를 신청할 수 없습니다.' } });

  const zone     = room.zones[attacker.zoneId];
  const terrain  = TERRAIN_COMBAT[zone.type] || TERRAIN_COMBAT.plains;
  const duelId   = uuidv4();

  // 예상 능력치 계산
  const atkAtk = Math.floor(attacker.stats.attack  * terrain.atkMod * (attacker.defenseBoost ? 1.1 : 1));
  const atkDef = Math.floor(attacker.stats.defense * terrain.defMod * (attacker.defenseBoost ? 1.5 : 1));
  const defAtk = Math.floor(defender.stats.attack  * terrain.atkMod * (defender.defenseBoost ? 1.1 : 1));
  const defDef = Math.floor(defender.stats.defense * terrain.defMod * (defender.defenseBoost ? 1.5 : 1));

  const duelData = {
    id: duelId,
    attackerId: ws.id,
    defenderId: targetPlayerId,
    attackerName: attacker.name,
    defenderName: defender.name,
    attackerRole: attacker.role,   // 서버만 알고, 전투창엔 역할 대신 능력치만 전송
    defenderRole: defender.role,
    zoneId: attacker.zoneId,
    zoneName: zone.name,
    zoneType: zone.type,
    terrain,
    attackerStats: { attack: atkAtk, defense: atkDef },
    defenderStats: { attack: defAtk, defense: defDef },
    decision: null,     // 'kill' | 'spare'
    timestamp: Date.now()
  };
  room.pendingDuels.set(duelId, duelData);

  // 공격자에게 전투창 전송 (역할 숨김)
  send(ws, {
    type: 'duelProposal',
    payload: {
      duelId,
      role: 'attacker',
      myStats:     { attack: atkAtk, defense: atkDef },
      enemyStats:  { attack: defAtk, defense: defDef },
      enemyName:   defender.name,
      zoneName:    zone.name,
      terrainDesc: terrain.desc,
      atkMod:      terrain.atkMod,
      defMod:      terrain.defMod,
      timeLimit:   20
    }
  });

  // 수비자에게도 알림
  if (defender.ws) {
    send(defender.ws, {
      type: 'duelIncoming',
      payload: {
        duelId,
        attackerName: attacker.name,
        zoneName: zone.name,
        terrainDesc: terrain.desc,
        timeLimit: 20
      }
    });
  }

  // 20초 후 자동 포기
  setTimeout(() => {
    if (room.pendingDuels.has(duelId)) {
      room.pendingDuels.delete(duelId);
      send(ws, { type: 'duelExpired', payload: { duelId } });
    }
  }, 20000);

  broadcastAll(room, {
    type: 'chat',
    payload: {
      playerName: '⚔️ 시스템',
      message: `${attacker.name}이(가) ${defender.name}에게 결투를 신청했습니다!`,
      type: 'system'
    }
  });
}

function handleDuelDecision(ws, { duelId, decision }) {
  const room = getRoomForWs(ws);
  if (!room) return;
  const duel = room.pendingDuels.get(duelId);
  if (!duel) return send(ws, { type: 'error', payload: { msg: '결투 정보를 찾을 수 없습니다.' } });
  if (ws.id !== duel.attackerId)
    return send(ws, { type: 'error', payload: { msg: '결투 신청자만 결정할 수 있습니다.' } });

  room.pendingDuels.delete(duelId);

  const attacker = room.players.get(duel.attackerId);
  const defender = room.players.get(duel.defenderId);

  if (decision === 'kill') {
    // 결투 소비: 공격자의 이번 턴 액션 소비
    if (attacker) {
      attacker.action = { actionType: 'duel', targetPlayerId: duel.defenderId };
      attacker.turnDone = true;
      room.turnCompletedPlayers.add(attacker.id);
    }

    const events = [];
    if (attacker && defender) {
      // 결투 결과: 공격력 vs 방어력 비교
      const atkWin = duel.attackerStats.attack > duel.defenderStats.defense;
      const defWin = duel.defenderStats.attack > duel.attackerStats.defense;

      if (atkWin && !defWin) {
        // 공격자 승
        defender.alive = false;
        const zone = room.zones[defender.zoneId];
        if (zone) zone.corpses.push({ name: defender.name, role: null, turn: room.turn });
        events.push({
          type: 'playerDeath',
          playerName: defender.name,
          zoneName: ZONES[defender.zoneId]?.name || '',
          message: `💀 ${defender.name}이(가) ${ZONES[defender.zoneId]?.name}에서 쓰러졌습니다!`
        });
        // 능력치 보상
        attacker.stats.attack  += 2;
        attacker.stats.defense += 1;
        events.push({ type: 'duelResult', winner: attacker.name, loser: defender.name,
          message: `⚔️ ${attacker.name}이(가) 결투에서 승리했습니다! (능력치 +2/+1)` });
      } else if (defWin && !atkWin) {
        // 수비자 승 — 공격자가 사망
        attacker.alive = false;
        const zone = room.zones[attacker.zoneId];
        if (zone) zone.corpses.push({ name: attacker.name, role: null, turn: room.turn });
        events.push({
          type: 'playerDeath',
          playerName: attacker.name,
          zoneName: ZONES[attacker.zoneId]?.name || '',
          message: `💀 ${attacker.name}이(가) ${ZONES[attacker.zoneId]?.name}에서 쓰러졌습니다!`
        });
        events.push({ type: 'duelResult', winner: defender.name, loser: attacker.name,
          message: `🛡️ ${defender.name}이(가) 결투를 방어했습니다!` });
      } else {
        // 무승부
        events.push({ type: 'duelResult', winner: null,
          message: `⚔️ ${attacker.name} vs ${defender.name} — 무승부! 능력치 상쇄.` });
      }
    }

    // 승리 조건 체크
    const winner = checkVictory(room);
    if (winner) {
      room.winner = winner;
      room.phase  = 'ended';
      broadcastAll(room, { type: 'gameOver', payload: { winner, events } });
      return;
    }

    broadcastAll(room, { type: 'turnEvents', payload: { events, turn: room.turn } });
    broadcastGameState(room);

    // 턴 진행 체크
    const alive = getAlivePlayers(room);
    if (room.turnCompletedPlayers.size >= alive.length) processTurn(room);

  } else {
    // 포기 (spare)
    broadcastAll(room, {
      type: 'chat',
      payload: {
        playerName: '⚔️ 시스템',
        message: `${duel.attackerName}이(가) ${duel.defenderName}을(를) 살려주었습니다.`,
        type: 'system'
      }
    });
  }

  // 공격자에게 결과 알림
  if (attacker?.ws) send(attacker.ws, { type: 'duelResolved', payload: { duelId, decision } });
  if (defender?.ws) send(defender.ws, { type: 'duelResolved', payload: { duelId, decision } });
}

// ============================================================
// 채팅
// ============================================================
function handleChat(ws, { message }) {
  const roomId = playerToRoom.get(ws.id);
  const room   = rooms.get(roomId);
  if (!room) return;

  let senderName = '???';
  const p = room.players.get(ws.id);
  const s = room.spectators.get(ws.id);
  if (p) senderName = p.name;
  else if (s) senderName = `👁️ ${s.name}`;

  const chatMsg = { id: uuidv4(), playerId: ws.id, playerName: senderName,
    message: String(message).substring(0, 200), timestamp: Date.now(), type: 'public' };
  broadcastAll(room, { type: 'chat', payload: chatMsg });
}

function handleTeamChat(ws, { message }) {
  const room = getRoomForWs(ws);
  if (!room) return;
  const p = room.players.get(ws.id);
  if (!p) return;
  const team = ROLE_INFO[p.role]?.team;
  if (!team) return;

  const chatMsg = { id: uuidv4(), playerId: ws.id, playerName: p.name,
    message: String(message).substring(0, 200), timestamp: Date.now(), type: 'team', team };
  for (const [, q] of room.players)
    if (q.alive && ROLE_INFO[q.role]?.team === team && q.ws)
      send(q.ws, { type: 'teamChat', payload: chatMsg });
}

function handleDisconnect(ws) {
  const roomId = playerToRoom.get(ws.id);
  if (!roomId) return;
  const room = rooms.get(roomId);
  if (!room) { playerToRoom.delete(ws.id); return; }

  const p = room.players.get(ws.id);
  const s = room.spectators.get(ws.id);

  if (s) {
    room.spectators.delete(ws.id);
  } else if (p) {
    if (room.phase === 'lobby') {
      room.players.delete(ws.id);
      broadcastToRoom(room, { type: 'lobbyUpdate', payload: { players: getLobbyPlayers(room) } });
    } else {
      p.ws = null;
      broadcastAll(room, { type: 'playerDisconnected', payload: { playerId: ws.id, playerName: p.name } });
    }
  }
  playerToRoom.delete(ws.id);
  if (room.players.size === 0 && room.spectators.size === 0) {
    if (room.turnTimer) clearTimeout(room.turnTimer);
    rooms.delete(roomId);
  }
}

// ============================================================
// 게임 로직
// ============================================================
function assignRoles(room) {
  const players = [...room.players.values()];
  const pool = buildRolePool(players.length);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const zoneList = Array.from({ length: 15 }, (_, i) => i);
  for (let i = zoneList.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [zoneList[i], zoneList[j]] = [zoneList[j], zoneList[i]];
  }
  players.forEach((p, i) => {
    p.role   = pool[i];
    p.zoneId = zoneList[i % zoneList.length];
  });
}

function processTurn(room) {
  if (room.turnTimer) { clearTimeout(room.turnTimer); room.turnTimer = null; }

  const events = [];

  for (const [, p] of room.players) {
    if (!p.alive || !p.action) continue;
    const { actionType, targetZoneId, targetMonsterId, targetGimmickId } = p.action;

    if (actionType === 'move' && targetZoneId !== undefined) {
      const zone = room.zones[targetZoneId];
      if (zone && !zone.closed) {
        p.zoneId = targetZoneId;
        events.push({ type: 'move', playerName: p.name, zoneId: targetZoneId, zoneName: zone.name,
          message: `🚶 ${p.name}이(가) ${zone.name}으로 이동했습니다.` });
      }
    } else if (actionType === 'fight' && targetMonsterId) {
      const zone    = room.zones[p.zoneId];
      const monster = zone?.monsters.find(m => m.id === targetMonsterId && m.alive);
      if (monster) {
        const res = fightMonster(room, p, monster, zone);
        events.push(...res);
      }
    } else if (actionType === 'gimmick' && targetGimmickId) {
      const zone    = room.zones[p.zoneId];
      const gimmick = zone?.gimmicks.find(g => g.id === targetGimmickId && !g.used);
      if (gimmick) {
        events.push(...useGimmick(room, p, gimmick));
        gimmick.used = true;
      }
    }
    // duel은 handleDuelDecision에서 이미 처리됨
    p.action = null;
  }

  applyProximityBoosts(room);
  events.push(...checkMafiaExecution(room));

  const winner = checkVictory(room);
  if (winner) {
    room.winner = winner;
    room.phase  = 'ended';
    broadcastAll(room, { type: 'gameOver', payload: { winner, events } });
    return;
  }

  if (room.turn % 5 === 0) events.push(...shrinkMap(room));

  room.turn++;
  room.turnCompletedPlayers.clear();
  // 살아있는 플레이어만 턴 리셋 (사망자는 건드리지 않음)
  for (const [, p] of room.players) {
    if (p.alive) { p.turnDone = false; p.action = null; }
  }

  broadcastAll(room, { type: 'turnEvents', payload: { events, turn: room.turn } });
  broadcastGameState(room);
  startTurnTimer(room);
}

// 몬스터 전투 (HP 없음 — 턴 1회 소비로 처치)
function fightMonster(room, player, monster, zone) {
  const events = [];
  if (!ROLE_INFO[player.role]?.canFight) return events;

  // 탱커 버프: 시민 동행 시
  let atkMult = 1.0;
  if (player.role === 'tanker') {
    const hasCitizen = [...room.players.values()].some(
      p => p.role === 'citizen' && p.zoneId === player.zoneId && p.alive
    );
    if (hasCitizen) atkMult = 1.5;
  }

  const myAtk = Math.floor(player.stats.attack * atkMult);

  if (myAtk >= monster.atkPow * 0.6) {
    // 처치 성공
    monster.alive = false;
    const fighters = [...room.players.values()].filter(
      p => p.alive && p.zoneId === player.zoneId && ROLE_INFO[p.role]?.canFight
    );
    const reward = Math.max(1, Math.floor(monster.statReward / Math.max(fighters.length, 1)));
    fighters.forEach(f => { f.stats.attack += reward; f.stats.defense += reward; });

    events.push({
      type: 'monsterDefeated', playerName: player.name,
      monsterName: monster.name, monsterIcon: monster.icon, statReward: reward,
      fighters: fighters.map(f => f.name),
      message: `💀 ${monster.icon} "${monster.name}" 처치! 능력치 +${reward}`
    });
  } else {
    // 전투 실패 (턴만 소비)
    events.push({
      type: 'fightFailed', playerName: player.name, monsterName: monster.name,
      message: `💢 ${player.name}: "${monster.name}"을 이기지 못했습니다. 능력치가 더 필요합니다!`
    });
  }
  return events;
}

function useGimmick(room, player, gimmick) {
  const events = [];
  switch (gimmick.type) {
    case 'chest': {
      const g = Math.floor(Math.random() * 4) + 2;
      player.stats.attack  += g; player.stats.defense += g;
      events.push({ type:'gimmick', playerName:player.name, gimmickName:gimmick.name,
        message:`📦 ${player.name}: 보물상자 → 능력치 +${g}` }); break;
    }
    case 'altar': {
      const team = ROLE_INFO[player.role]?.team;
      for (const [, p] of room.players)
        if (p.alive && ROLE_INFO[p.role]?.team === team)
          { p.stats.attack += 3; p.stats.defense += 3; }
      events.push({ type:'gimmick', playerName:player.name, gimmickName:gimmick.name,
        message:`🔮 ${player.name}: 마력의 제단 → 팀 전체 능력치 +3` }); break;
    }
    case 'portal': {
      const open = room.zones.filter(z => !z.closed && z.id !== player.zoneId);
      if (open.length > 0) {
        const t = open[Math.floor(Math.random() * open.length)];
        player.zoneId = t.id;
        events.push({ type:'gimmick', playerName:player.name, gimmickName:gimmick.name,
          message:`🌀 ${player.name}: 전이 포탈 → ${t.name}으로 이동!` });
      } break;
    }
    case 'passage': {
      if (player.role !== 'citizen') {
        events.push({ type:'info', message:'비밀 통로는 시민만 사용 가능합니다.' }); break;
      }
      const open = room.zones.filter(z => !z.closed && z.id !== player.zoneId);
      if (open.length > 0) {
        const t = open[Math.floor(Math.random() * open.length)];
        player.zoneId = t.id;
        events.push({ type:'gimmick', playerName:player.name, gimmickName:gimmick.name,
          message:`🕯️ ${player.name}: 비밀 통로 → ${t.name}으로 이동!` });
      } break;
    }
    case 'curse': {
      const d = Math.floor(Math.random() * 3) + 1;
      player.stats.attack  = Math.max(1, player.stats.attack  - d);
      player.stats.defense = Math.max(1, player.stats.defense - d);
      events.push({ type:'gimmick', playerName:player.name, gimmickName:gimmick.name,
        message:`💀 ${player.name}: 저주의 석판 → 능력치 -${d}` }); break;
    }
    case 'alchemy': {
      player.stats.attack += 5;
      events.push({ type:'gimmick', playerName:player.name, gimmickName:gimmick.name,
        message:`⚗️ ${player.name}: 연금술 단지 → 공격력 +5` }); break;
    }
  }
  return events;
}

function applyProximityBoosts(room) {
  for (const [, p] of room.players) {
    if (!p.alive) continue;
    const hasCitizen = [...room.players.values()].some(
      q => q.role === 'citizen' && q.zoneId === p.zoneId && q.alive
    );
    p.defenseBoost = (p.role === 'tanker' && hasCitizen) ? 0.5 : 0;
    if (p.role === 'healer' && hasCitizen) {
      const heal = Math.floor(p.stats.defense * 0.1);
      for (const [, q] of room.players)
        if (q.alive && q.zoneId === p.zoneId && ROLE_INFO[q.role]?.team === 'citizen')
          q.stats.defense = Math.min(q.stats.defense + heal, 999);
    }
  }
}

function checkMafiaExecution(room) {
  const events = [];
  for (const [, p] of room.players) {
    if (!p.alive || p.role !== 'mafia') continue;
    const citizenTeam = [...room.players.values()].filter(
      q => q.alive && q.zoneId === p.zoneId && ROLE_INFO[q.role]?.team === 'citizen'
    );
    if (citizenTeam.length === 0) continue;
    const citizenPow = citizenTeam.reduce((s, q) => s + q.stats.attack + Math.floor(q.stats.defense * (1 + (q.defenseBoost || 0))), 0);
    const mafiaPow   = p.stats.attack + p.stats.defense;
    if (citizenPow >= mafiaPow) {
      p.alive = false;
      const zone = room.zones[p.zoneId];
      if (zone) zone.corpses.push({ name: p.name, role: null, turn: room.turn });
      events.push({
        type: 'mafiaExecuted', playerId: p.id, playerName: p.name,
        zoneName: ZONES[p.zoneId]?.name || '',
        message: `⚖️ ${p.name}이(가) ${ZONES[p.zoneId]?.name}에서 처형되었습니다!`
      });
    }
  }
  return events;
}

function checkVictory(room) {
  const aliveMafia   = [...room.players.values()].filter(p => p.alive && ROLE_INFO[p.role]?.team === 'mafia');
  const aliveCitizen = [...room.players.values()].filter(p => p.alive && ROLE_INFO[p.role]?.team === 'citizen');
  // 마피아 전멸 → 시민 승
  if (aliveMafia.length   === 0) return 'citizen';
  // 시민 전멸 → 마피아 승
  if (aliveCitizen.length === 0) return 'mafia';
  return null;
}

function shrinkMap(room) {
  const events = [];
  const open = room.zones.filter(z => !z.closed);
  if (open.length <= 3) return events;

  room.zones.filter(z => z.closingWarning && !z.closed).forEach(zone => {
    zone.closed = true; zone.closingWarning = false;
    room.closedZones.push(zone.id);
    const rem = room.zones.filter(z => !z.closed);
    for (const [, p] of room.players)
      if (p.alive && p.zoneId === zone.id && rem.length > 0) {
        const dest = rem[Math.floor(Math.random() * rem.length)];
        p.zoneId = dest.id;
        events.push({ type:'forcedMove', playerName:p.name, fromZone:zone.name, toZone:dest.name,
          message:`🌪️ ${p.name}이(가) 붕괴된 ${zone.name}에서 ${dest.name}으로 탈출!` });
      }
    events.push({ type:'zoneClosed', zoneId:zone.id, zoneName:zone.name,
      message:`💥 ${zone.name}이(가) 붕괴되었습니다!` });
  });

  const newOpen = room.zones.filter(z => !z.closed && !z.closingWarning);
  if (newOpen.length > 0) {
    const t = newOpen[Math.floor(Math.random() * newOpen.length)];
    t.closingWarning = true;
    events.push({ type:'zoneShrinkWarning', zoneId:t.id, zoneName:t.name,
      message:`⚠️ ${t.name}이(가) 다음 축소 단계에서 붕괴됩니다!` });
  }
  return events;
}

function startTurnTimer(room) {
  if (room.turnTimer) clearTimeout(room.turnTimer);
  room.turnTimer = setTimeout(() => {
    if (room.phase === 'playing') {
      broadcastAll(room, { type: 'turnTimeout', payload: { turn: room.turn } });
      processTurn(room);
    }
  }, 60000);
  broadcastAll(room, { type: 'newTurn', payload: { turn: room.turn, timeLimit: 60 } });
}

// ============================================================
// 유틸
// ============================================================
function getRoomForWs(ws) {
  const rid = playerToRoom.get(ws.id);
  return rid ? rooms.get(rid) : null;
}
function getAlivePlayers(room) {
  return [...room.players.values()].filter(p => p.alive);
}
function getLobbyPlayers(room) {
  return [...room.players.values()].map(p => ({ id: p.id, name: p.name, ready: p.ready }));
}
function getRoleDescription(role) {
  return {
    citizen: '전투 불가. 지형을 활용해 숨고 탱커/힐러에게 핑으로 정보를 전달하세요.',
    tanker:  '전투 가능. 시민과 같은 구역에 있을 때 방어력 +50%!',
    healer:  '전투 가능. 시민과 같은 구역에 있을 때 팀원 방어력 강화.',
    mafia:   '전체 맵 시야. 카메라 최대 3개. 스파이와 협력해 시민을 제거하세요!',
    spy:     '마피아 팀. 시민 핑을 50% 교란. 전투 불가 — 정보전으로 승부!'
  }[role] || '';
}
function distortPingMessage(msg) {
  const fake = ['여기는 안전합니다.','탱커가 이쪽으로 와야 합니다!','힐러 필요 없습니다.','몬스터가 없습니다.','마피아를 발견했습니다!','이쪽으로 모이세요!'];
  return fake[Math.floor(Math.random() * fake.length)];
}
function send(ws, data) {
  if (ws && ws.readyState === WebSocket.OPEN)
    try { ws.send(JSON.stringify(data)); } catch (e) {}
}
function broadcastToRoom(room, data, excludeId = null) {
  for (const [id, p] of room.players)
    if (id !== excludeId && p.ws) send(p.ws, data);
}
function broadcastAll(room, data) {
  for (const [, p] of room.players) if (p.ws) send(p.ws, data);
  for (const [, s] of room.spectators) send(s.ws, data);
}

function broadcastGameState(room) {
  for (const [, player] of room.players) {
    if (!player.ws) continue;
    // 마피아는 fullVision (모든 플레이어 역할/위치 공개)
    const fullVision = player.role === 'mafia';
    sendGameStateTo(room, player.ws, player, fullVision);
  }
  // 관전자: 전체 정보
  for (const [, s] of room.spectators) {
    sendGameStateTo(room, s.ws, null, true);
  }
}

function sendGameStateTo(room, ws, player, fullVision) {
  const gameState = {
    turn:   room.turn,
    phase:  room.phase,
    zones:  room.zones.map(z => {
      // 내가 있는 구역이거나 마피아/관전자면 정보 공개
      const isMyZone   = player && player.zoneId === z.id;
      const showDetail = fullVision || isMyZone;

      // 살아있는 플레이어만 구역에 표시 (시체는 corpses 배열로 별도 관리)
      const playersInZone = [...room.players.values()]
        .filter(p => p.alive && p.zoneId === z.id)
        .map(p => ({
          id:   p.id,
          name: p.name,
          // fullVision(마피아/관전자)이거나 본인이면 역할 공개
          role: (fullVision || (player && p.id === player.id)) ? p.role : null,
          isMe: player ? p.id === player.id : false
        }));

      return {
        ...z,
        // 해당 구역에 없으면 몬스터/기믹 숨김
        monsters: showDetail ? z.monsters : z.monsters.map(m => ({ ...m, hidden: !showDetail })),
        gimmicks: showDetail ? z.gimmicks : z.gimmicks.map(g => ({ ...g, hidden: !showDetail })),
        playersInZone,
        cameras: (fullVision && player?.role === 'mafia') || fullVision
          ? room.cameras.filter(c => c.zoneId === z.id) : [],
        corpses: z.corpses || []
      };
    }),
    myPlayer: player ? {
      id: player.id, name: player.name, role: player.role,
      zoneId: player.zoneId, stats: player.stats,
      alive: player.alive, defenseBoost: player.defenseBoost || 0,
      cameras: player.role === 'mafia' ? room.cameras.filter(c => c.playerId === player.id) : []
    } : null,
    allPlayers: [...room.players.values()].map(p => ({
      id: p.id, name: p.name, alive: p.alive, zoneId: p.zoneId,
      role: (fullVision || (player && p.id === player.id)) ? p.role : null
    })),
    closedZones:        room.closedZones,
    turnCompletedCount: room.turnCompletedPlayers.size,
    totalAlive:         getAlivePlayers(room).length,
    isSpectator:        !player
  };
  send(ws, { type: 'gameState', payload: gameState });
}

// ============================================================
// REST API
// ============================================================
app.get('/api/rooms', (req, res) => {
  const list = [...rooms.values()].map(r => ({
    id: r.id, playerCount: r.players.size, spectatorCount: r.spectators.size,
    phase: r.phase, turn: r.turn
  }));
  res.json(list);
});

// ============================================================
// 서버 시작
// ============================================================
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`🎮 Shadow Land 서버 가동! Port: ${PORT}`);
});
module.exports = { app, server };
