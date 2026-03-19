/* ============================================================
   Shadow Land — lobby.js  (버그 수정판)
   핵심 수정:
   - gameStarted 수신 즉시 이동하지 않고, 역할 카드를 보여준 뒤 5초 후 이동
   - sessionStorage에 역할 데이터 안전하게 저장
   ============================================================ */
'use strict';

const lobby = (() => {
  let ws = null;
  let state = {
    playerId:   null,
    playerName: null,
    roomId:     null,
    ready:      false,
    players:    [],
    connected:  false,
    roleData:   null
  };

  // ──────────────────────────────────────────────
  // WebSocket 연결
  // ──────────────────────────────────────────────
  function connect() {
    const protocol = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${protocol}://${location.host}`);

    ws.onopen  = () => { state.connected = true;  setConnectionStatus(true);  };
    ws.onclose = () => {
      state.connected = false;
      setConnectionStatus(false);
      setTimeout(connect, 3000);
    };
    ws.onerror = (e) => console.error('WS error:', e);
    ws.onmessage = (e) => {
      try { handleMessage(JSON.parse(e.data)); }
      catch (err) { console.error('Parse error:', err); }
    };
  }

  function send(type, payload = {}) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type, payload }));
    } else {
      showToast('서버에 연결되지 않았습니다.', 'error');
    }
  }

  // ──────────────────────────────────────────────
  // 메시지 핸들러
  // ──────────────────────────────────────────────
  function handleMessage(msg) {
    switch (msg.type) {
      case 'connected':    break; // 서버 연결 확인용
      case 'joinedRoom':   onJoinedRoom(msg.payload);  break;
      case 'lobbyUpdate':  onLobbyUpdate(msg.payload); break;
      case 'roleAssigned': onRoleAssigned(msg.payload); break;
      case 'gameStarted':  onGameStarted(msg.payload); break;
      case 'chat':         onChat(msg.payload);        break;
      case 'error':        showToast(msg.payload?.msg || '오류 발생', 'error'); break;
    }
  }

  function onJoinedRoom(payload) {
    state.playerId   = payload.playerId;
    state.playerName = payload.playerName;
    state.roomId     = payload.roomId;
    state.players    = payload.players || [];

    // sessionStorage에 기본 정보 저장 (게임 페이지에서 사용)
    sessionStorage.setItem('sl_room',   state.roomId);
    sessionStorage.setItem('sl_player', state.playerId);
    sessionStorage.setItem('sl_name',   state.playerName);

    document.getElementById('entryPanel').classList.add('hidden');
    document.getElementById('lobbyPanel').classList.remove('hidden');
    document.getElementById('displayRoomId').textContent = state.roomId;

    renderPlayerSlots(state.players);
    showToast(`방에 입장했습니다! 코드: ${state.roomId}`, 'success');
  }

  function onLobbyUpdate(payload) {
    state.players = payload.players || [];
    renderPlayerSlots(state.players);
    updateStartButton();
  }

  function onRoleAssigned(payload) {
    state.roleData = payload;
    // sessionStorage에 역할 저장
    sessionStorage.setItem('sl_role', JSON.stringify(payload));
    // 역할 카드 오버레이 표시
    showRoleReveal(payload);
  }

  function onGameStarted(payload) {
    // 역할 카드가 표시된 상태에서 카운트다운이 끝나면 자동 이동됨
    // 만약 roleAssigned를 못 받은 경우를 대비해 3초 후 이동
    setTimeout(() => {
      if (!document.getElementById('roleRevealOverlay').classList.contains('hidden')) {
        // 이미 역할 공개 중이면 타이머에 맡김
        return;
      }
      navigateToGame();
    }, 3000);
  }

  function onChat(payload) {
    appendChat(payload);
  }

  // ──────────────────────────────────────────────
  // 방 입장 / 생성
  // ──────────────────────────────────────────────
  function joinRoom() {
    const name   = document.getElementById('playerName').value.trim();
    const roomId = document.getElementById('roomId').value.trim().toUpperCase();
    if (!name)   { showToast('닉네임을 입력하세요.', 'error'); return; }
    if (!roomId) { showToast('방 코드를 입력하세요.', 'error'); return; }
    if (name.length < 2) { showToast('닉네임은 2자 이상이어야 합니다.', 'error'); return; }
    send('joinRoom', { name, roomId });
  }

  function createRoom() {
    const name = document.getElementById('playerName').value.trim();
    if (!name)               { showToast('닉네임을 입력하세요.', 'error'); return; }
    if (name.length < 2)     { showToast('닉네임은 2자 이상이어야 합니다.', 'error'); return; }
    const roomId = genCode();
    document.getElementById('roomId').value = roomId;
    send('joinRoom', { name, roomId });
  }

  function genCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    return Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  }

  function copyRoomCode() {
    const code = document.getElementById('displayRoomId').textContent;
    navigator.clipboard.writeText(code)
      .then(()  => showToast('방 코드가 복사되었습니다!', 'success'))
      .catch(()  => showToast(`방 코드: ${code}`, 'info'));
  }

  // ──────────────────────────────────────────────
  // 준비 / 시작
  // ──────────────────────────────────────────────
  function toggleReady() {
    state.ready = !state.ready;
    send('setReady', { ready: state.ready });
    const btn = document.getElementById('readyBtn');
    if (state.ready) {
      btn.classList.add('active');
      btn.innerHTML = '<i class="fas fa-check-circle"></i> 준비 완료!';
    } else {
      btn.classList.remove('active');
      btn.innerHTML = '<i class="fas fa-check-circle"></i> 준비';
    }
  }

  function startGame() {
    send('startGame', {});
  }

  function updateStartButton() {
    const allReady = state.players.length >= 2 && state.players.every(p => p.ready);
    document.getElementById('startBtn')?.classList.toggle('hidden', !allReady);
    document.getElementById('startHint')?.classList.toggle('hidden', allReady);
  }

  // ──────────────────────────────────────────────
  // 플레이어 슬롯
  // ──────────────────────────────────────────────
  function renderPlayerSlots(players) {
    const container = document.getElementById('playerSlots');
    const countEl   = document.getElementById('playerCount');
    if (!container) return;
    countEl && (countEl.textContent = players.length);
    container.innerHTML = '';

    for (let i = 0; i < 7; i++) {
      const p    = players[i];
      const slot = document.createElement('div');
      if (p) {
        const isMe = p.id === state.playerId;
        slot.className = `player-slot occupied${p.ready ? ' ready-slot' : ''}`;
        slot.innerHTML = `
          <div class="slot-number">${i + 1}</div>
          <div class="slot-avatar">${getAvatarEmoji(i)}</div>
          <div class="slot-name">${esc(p.name)}${isMe ? ' <span class="slot-me-indicator">(나)</span>' : ''}</div>
          ${isMe ? '<span class="slot-status you-tag">나</span>' : ''}
          <span class="slot-status ${p.ready ? 'ready-tag' : 'waiting-tag'}">
            ${p.ready ? '✓ 준비' : '대기'}
          </span>`;
      } else {
        slot.className = 'player-slot empty-slot';
        slot.innerHTML = `
          <div class="slot-number">${i + 1}</div>
          <div class="slot-avatar">👤</div>
          <div class="slot-empty-text">비어있음</div>`;
      }
      container.appendChild(slot);
    }
    updateStartButton();
  }

  function getAvatarEmoji(i) {
    return ['⚔️','🛡️','💊','🗡️','🔮','🏹','🪄'][i % 7];
  }

  // ──────────────────────────────────────────────
  // 역할 공개 오버레이
  // ──────────────────────────────────────────────
  function showRoleReveal(roleData) {
    const overlay   = document.getElementById('roleRevealOverlay');
    const cardInner = document.getElementById('cardInner');
    const roleIcon  = document.getElementById('revealRoleIcon');
    const roleNameEl= document.getElementById('revealRoleName');
    const roleTeamEl= document.getElementById('revealRoleTeam');
    const roleDescEl= document.getElementById('revealRoleDesc');
    const countdown = document.getElementById('revealCountdown');
    if (!overlay) return;

    roleIcon.textContent  = getRoleEmoji(roleData.role);
    roleNameEl.textContent = roleData.roleName;
    roleNameEl.style.color = roleData.roleColor;

    const teamText = roleData.team === 'citizen' ? '🤝 시민 팀' : '🔪 마피아 팀';
    roleTeamEl.textContent  = teamText;
    roleTeamEl.style.color  = roleData.team === 'citizen' ? '#4a9eff' : '#e63946';
    roleTeamEl.style.borderColor = roleTeamEl.style.color;

    roleDescEl.textContent = roleData.description || '';

    // 카드 앞면 리셋 후 표시
    cardInner.classList.remove('flipped');
    overlay.classList.remove('hidden');

    // 1.5초 후 플립
    setTimeout(() => cardInner.classList.add('flipped'), 1500);

    // 5초 카운트다운 후 게임 이동
    let count = 5;
    countdown.textContent = `게임이 ${count}초 후 시작됩니다...`;
    const iv = setInterval(() => {
      count--;
      if (count <= 0) {
        clearInterval(iv);
        countdown.textContent = '게임 시작!';
        navigateToGame();
      } else {
        countdown.textContent = `게임이 ${count}초 후 시작됩니다...`;
      }
    }, 1000);
  }

  function getRoleEmoji(role) {
    return { citizen:'🧑‍🤝‍🧑', tanker:'🛡️', healer:'💚', mafia:'🎭', spy:'🕵️' }[role] || '❓';
  }

  function navigateToGame() {
    window.location.href = 'game.html';
  }

  // ──────────────────────────────────────────────
  // 채팅
  // ──────────────────────────────────────────────
  function sendLobbyChat() {
    const input = document.getElementById('lobbyChatInput');
    const msg   = input?.value.trim();
    if (!msg || !state.roomId) return;
    send('chat', { message: msg });
    input.value = '';
  }

  function appendChat(payload) {
    const container = document.getElementById('lobbyChatMessages');
    if (!container) return;
    const el  = document.createElement('div');
    el.className = 'chat-msg';
    const isMe = payload.playerId === state.playerId;
    el.innerHTML = `<span class="msg-name${isMe?' me':''}">${esc(payload.playerName)}</span>: <span class="msg-text">${esc(payload.message)}</span>`;
    container.appendChild(el);
    container.scrollTop = container.scrollHeight;
  }

  // ──────────────────────────────────────────────
  // 연결 상태
  // ──────────────────────────────────────────────
  function setConnectionStatus(ok) {
    const el   = document.getElementById('connectionStatus');
    const text = document.getElementById('connectionText');
    if (!el) return;
    el.className = `connection-status ${ok ? 'connected' : 'disconnected'}`;
    if (text) text.textContent = ok ? '연결됨' : '연결 끊김 — 재연결 중...';
  }

  // ──────────────────────────────────────────────
  // 유틸
  // ──────────────────────────────────────────────
  function esc(str) {
    const d = document.createElement('div');
    d.textContent = str || '';
    return d.innerHTML;
  }

  function showToast(msg, type = 'info') {
    const c = document.getElementById('toastContainer');
    if (!c) return;
    const t = document.createElement('div');
    t.className = `toast ${type}`;
    t.textContent = msg;
    c.appendChild(t);
    setTimeout(() => t.remove(), 3100);
  }

  function createParticles() {
    const c = document.getElementById('particles');
    if (!c) return;
    for (let i = 0; i < 30; i++) {
      const p = document.createElement('div');
      p.className = 'particle';
      p.style.left = `${Math.random()*100}%`;
      p.style.setProperty('--dur',   `${6+Math.random()*8}s`);
      p.style.setProperty('--delay', `${Math.random()*8}s`);
      c.appendChild(p);
    }
  }

  // ──────────────────────────────────────────────
  // 초기화
  // ──────────────────────────────────────────────
  function init() {
    createParticles();
    connect();
    document.getElementById('playerName')?.addEventListener('keydown', e => {
      if (e.key === 'Enter') document.getElementById('roomId')?.focus();
    });
    document.getElementById('roomId')?.addEventListener('keydown', e => {
      if (e.key === 'Enter') joinRoom();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  return { joinRoom, createRoom, copyRoomCode, toggleReady, startGame, sendLobbyChat };
})();
