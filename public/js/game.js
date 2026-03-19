/* ============================================================
   Shadow Land — game.js  v2.1
   변경점:
   - HP 제거 → stats: {attack, defense} 만 사용
   - 결투(duel) 시스템 + 20초 타이머 카운트다운
   - 관전 모드 지원 (사망 시 자동 전환)
   - 지형 몬스터/기믹 미공개 → 내 구역만 공개
   - 마피아 수 서버 비례 조정 (클라이언트는 그냥 수신)
   - duelAtkMod/duelDefMod HTML 요소 업데이트
   ============================================================ */
'use strict';

const game = (() => {
  let ws   = null;
  let duelTimerInterval = null;

  let state = {
    playerId:    null,
    playerName:  null,
    roomId:      null,
    role:        null,
    gameState:   null,
    myPlayer:    null,
    currentAction:       null,
    currentActionDetail: null,
    selectedTarget:      null,
    turnDone:    false,
    cameraCount: 0,
    isSpectator: false,
    pendingDuelId: null
  };

  // ──────────────────────────────────────────
  // 초기화
  // ──────────────────────────────────────────
  function init() {
    state.roomId     = sessionStorage.getItem('sl_room');
    state.playerId   = sessionStorage.getItem('sl_player');
    state.playerName = sessionStorage.getItem('sl_name');
    const roleRaw    = sessionStorage.getItem('sl_role');

    // 관전자 모드 체크
    state.isSpectator = sessionStorage.getItem('sl_spectator') === 'true';

    if (!state.roomId || !state.playerName) {
      showFallback('게임 정보가 없습니다. 로비로 이동합니다.');
      setTimeout(() => window.location.href = '/', 2500);
      return;
    }
    if (roleRaw) {
      try { state.role = JSON.parse(roleRaw).role; } catch (e) {}
    }

    const hudRoom = document.getElementById('hudRoomId');
    if (hudRoom) hudRoom.textContent = state.roomId;

    if (state.isSpectator) activateSpectatorUI();
    connect();
  }

  // ──────────────────────────────────────────
  // WebSocket
  // ──────────────────────────────────────────
  function connect() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}`);

    ws.onopen = () => {
      if (state.isSpectator) {
        send('joinSpectator', { name: state.playerName, roomId: state.roomId });
      } else {
        send('reconnect', { name: state.playerName, roomId: state.roomId });
      }
    };
    ws.onmessage = (e) => {
      try { handleMessage(JSON.parse(e.data)); } catch (err) { console.error(err); }
    };
    ws.onclose = () => {
      ui.showToast('연결 끊김, 재연결 중...', 'error');
      setTimeout(connect, 3000);
    };
    ws.onerror = (e) => console.error('WS err:', e);
  }

  function send(type, payload = {}) {
    if (ws && ws.readyState === WebSocket.OPEN)
      ws.send(JSON.stringify({ type, payload }));
  }

  // ──────────────────────────────────────────
  // 메시지 라우팅
  // ──────────────────────────────────────────
  function handleMessage(msg) {
    switch (msg.type) {
      case 'connected':          break;
      case 'reconnectSuccess':   onReconnectSuccess(msg.payload);  break;
      case 'reconnectFailed':    onReconnectFailed(msg.payload);   break;
      case 'spectatorJoined':    onSpectatorJoined(msg.payload);   break;
      case 'joinedRoom':         break;
      case 'gameState':          onGameState(msg.payload);         break;
      case 'gameStarted':        onGameStarted(msg.payload);       break;
      case 'roleAssigned':       onRoleAssigned(msg.payload);      break;
      case 'newTurn':            onNewTurn(msg.payload);           break;
      case 'turnStatus':         onTurnStatus(msg.payload);        break;
      case 'turnTimeout':        onTurnTimeout(msg.payload);       break;
      case 'turnEvents':         onTurnEvents(msg.payload);        break;
      case 'pingReceived':       onPingReceived(msg.payload);      break;
      case 'cameraPlaced':       onCameraPlaced(msg.payload);      break;
      case 'actionConfirmed':    onActionConfirmed(msg.payload);   break;
      case 'duelProposal':       onDuelProposal(msg.payload);      break;
      case 'duelIncoming':       onDuelIncoming(msg.payload);      break;
      case 'duelResolved':       onDuelResolved(msg.payload);      break;
      case 'duelExpired':        onDuelExpired(msg.payload);       break;
      case 'chat':               onChat(msg.payload);              break;
      case 'teamChat':           onTeamChat(msg.payload);          break;
      case 'playerDisconnected': onPlayerDisconnected(msg.payload); break;
      case 'gameOver':           onGameOver(msg.payload);          break;
      case 'lobbyUpdate':        break;
      case 'error':
        ui.showToast(msg.payload?.msg || '오류', 'error');
        console.warn('Server error:', msg.payload?.msg);
        break;
    }
  }

  // ──────────────────────────────────────────
  // 재접속 / 관전
  // ──────────────────────────────────────────
  function onReconnectSuccess(p) {
    state.playerId = p.playerId;
    state.role     = p.role;
    sessionStorage.setItem('sl_player', p.playerId);
    if (p.role) sessionStorage.setItem('sl_role', JSON.stringify({ role: p.role, roleName: p.roleName, roleColor: p.roleColor, team: p.team }));

    // 사망 상태로 재접속하면 관전 모드
    if (!p.alive) {
      state.isSpectator = true;
      activateSpectatorUI();
    }

    ui.addLogEntry('🔗 게임에 복귀했습니다.', 'system');
    ui.showToast('복귀 성공!', 'success');
  }

  function onReconnectFailed(p) {
    ui.showToast(p?.reason || '재접속 실패', 'error');
    setTimeout(() => window.location.href = '/', 3000);
  }

  function onSpectatorJoined(p) {
    state.isSpectator = true;
    activateSpectatorUI();
    ui.addLogEntry('👁️ 관전 모드로 입장했습니다.', 'system');
  }

  function activateSpectatorUI() {
    document.getElementById('spectatorBadge')?.classList.remove('hidden');
    document.getElementById('spectatorOverlay')?.classList.remove('hidden');
    document.getElementById('actionButtons')?.classList.add('hidden');
    document.getElementById('btnTurnComplete')?.classList.add('hidden');
    const tca = document.querySelector('.turn-complete-area');
    if (tca) tca.style.display = 'none';
    // 관전자는 캐릭터/구역 패널 숨기기
    document.getElementById('characterCard')?.classList.add('hidden');
  }

  // ──────────────────────────────────────────
  // 게임 상태
  // ──────────────────────────────────────────
  function onGameState(p) {
    state.gameState = p;
    state.myPlayer  = p.myPlayer;

    if (!state.role && state.myPlayer?.role) {
      state.role = state.myPlayer.role;
      sessionStorage.setItem('sl_role', JSON.stringify({ role: state.role }));
    }

    // 사망 감지 → 관전 전환
    if (state.myPlayer && !state.myPlayer.alive && !state.isSpectator) {
      state.isSpectator = true;
      activateSpectatorUI();
      ui.showToast('💀 사망했습니다. 관전 모드로 전환됩니다.', 'error', 6000);
      ui.addLogEntry('💀 사망 — 관전 모드로 전환', 'death');
    }

    // 관전 턴 표시
    const specTurn = document.getElementById('spectatorTurn');
    if (specTurn) specTurn.textContent = `턴 ${p.turn}`;

    mapRenderer.render(p, state);
    ui.updateHUD(p, state.myPlayer);
    ui.updatePlayersOverlay(p.allPlayers || [], state.playerId);

    if (!state.isSpectator) {
      document.getElementById('characterCard')?.classList.remove('hidden');
      ui.updateCharacterPanel(state.myPlayer, p.zones);
      const zone = p.zones?.[state.myPlayer?.zoneId];
      if (zone) ui.updateZonePanel(zone, state.myPlayer, onMonsterClick, onGimmickClick);
      updateActionButtonsForRole();

      if (state.myPlayer?.role === 'mafia') {
        document.getElementById('btnCamera')?.classList.remove('hidden');
        state.cameraCount = (state.myPlayer.cameras || []).length;
        updateCameraCountDisplay();
      }
    }
  }

  function onGameStarted(p) {
    ui.addLogEntry('⚔️ 게임이 시작되었습니다!', 'system');
    ui.startTimer(60);
  }

  function onRoleAssigned(p) {
    state.role = p.role;
    sessionStorage.setItem('sl_role', JSON.stringify(p));
    ui.addLogEntry(`🎭 역할: ${p.roleName}`, 'system');
  }

  function onNewTurn(p) {
    state.turnDone          = false;
    state.currentAction     = null;
    state.currentActionDetail = null;
    state.selectedTarget    = null;

    if (!state.isSpectator) {
      const btn = document.getElementById('btnTurnComplete');
      if (btn) { btn.disabled = false; btn.classList.remove('done'); btn.innerHTML = '<i class="fas fa-check-double"></i><span>턴 완료</span>'; }
      cancelAction();
      ui.updateActionDisplay(null);
    }
    ui.startTimer(p.timeLimit || 60);
    ui.addLogEntry(`🔄 턴 ${p.turn} 시작 (${p.timeLimit}초)`, 'system');
    if (!state.isSpectator) ui.showToast(`턴 ${p.turn} 시작!`, 'info');
  }

  function onTurnStatus(p) {
    const el = document.getElementById('turnProgressText');
    if (el) el.textContent = `${p.completedCount}/${p.totalAlive} 완료`;
  }

  function onTurnTimeout(p) {
    ui.stopTimer();
    ui.showToast('⏰ 시간 초과!', 'warning');
    ui.addLogEntry('⏰ 시간 초과 — 자동 진행', 'system');
  }

  function onTurnEvents(p) {
    ui.stopTimer();
    if (!p.events) return;
    p.events.forEach(ev => {
      if (!ev.message) return;
      let t = 'system';
      if (ev.type === 'playerDeath' || ev.type === 'mafiaExecuted') t = 'death';
      else if (ev.type === 'monsterDefeated' || ev.type === 'duelResult' || ev.type === 'fightFailed') t = 'combat';
      else if (ev.type === 'gimmick') t = 'gimmick';
      else if (ev.type === 'move')    t = 'move';
      else if (ev.type === 'zoneShrinkWarning' || ev.type === 'zoneClosed' || ev.type === 'forcedMove') t = 'shrink';
      ui.addLogEntry(ev.message, t);
      if (t === 'death') ui.showToast(ev.message, 'error', 5000);
      else if (t === 'shrink') ui.showToast(ev.message, 'warning', 5000);
    });
  }

  function onPingReceived(p) { ui.showPingPopup(p); }

  function onCameraPlaced(p) {
    state.cameraCount = (p.cameras || []).length;
    updateCameraCountDisplay();
    ui.showToast(`📷 카메라 설치 (${state.cameraCount}/3)`, 'success');
    cancelAction();
  }

  function onActionConfirmed(p) {
    const names = { move:'이동', fight:'몬스터 전투', gimmick:'기믹 사용', ping:'핑', camera:'카메라', duel:'결투 신청' };
    ui.addLogEntry(`✓ ${names[p.actionType] || p.actionType}`, 'system');
  }

  // ──────────────────────────────────────────
  // 결투 이벤트
  // ──────────────────────────────────────────
  function onDuelProposal(p) {
    state.pendingDuelId = p.duelId;

    // 결투 모달 채우기
    document.getElementById('duelZoneName').textContent    = p.zoneName;
    document.getElementById('duelTerrainDesc').textContent = `🗺️ ${p.terrainDesc}`;
    // 지형 보정 수치 표시
    const atkModEl = document.getElementById('duelAtkMod');
    const defModEl = document.getElementById('duelDefMod');
    if (atkModEl) atkModEl.textContent = `×${p.atkMod.toFixed(1)}`;
    if (defModEl) defModEl.textContent = `×${p.defMod.toFixed(1)}`;

    document.getElementById('myDuelAtk').textContent      = p.myStats.attack;
    document.getElementById('myDuelDef').textContent      = p.myStats.defense;
    document.getElementById('duelEnemyName').textContent  = `${p.enemyName} (보정 후)`;
    document.getElementById('enemyDuelAtk').textContent   = p.enemyStats.attack;
    document.getElementById('enemyDuelDef').textContent   = p.enemyStats.defense;

    // 예측
    const predictEl = document.getElementById('duelPredict');
    const myWin  = p.myStats.attack  > p.enemyStats.defense;
    const enyWin = p.enemyStats.attack > p.myStats.defense;
    if (myWin && !enyWin) {
      predictEl.className = 'duel-predict win';
      predictEl.textContent = '✅ 예측: 승리 — 상대를 처치할 수 있습니다!';
    } else if (enyWin && !myWin) {
      predictEl.className = 'duel-predict lose';
      predictEl.textContent = '⚠️ 예측: 패배 위험 — 반격으로 사망할 수 있습니다!';
    } else if (myWin && enyWin) {
      predictEl.className = 'duel-predict lose';
      predictEl.textContent = '⚔️ 예측: 상호 공격 — 양쪽 모두 위험!';
    } else {
      predictEl.className = 'duel-predict draw';
      predictEl.textContent = '🤝 예측: 무승부 — 서로를 이기지 못합니다.';
    }

    // 20초 타이머 (카운트다운 + 바 애니메이션)
    startDuelTimer(p.timeLimit || 20);

    document.getElementById('duelModal')?.classList.remove('hidden');
    ui.addLogEntry(`⚔️ 결투 신청: ${p.enemyName}과(와)의 전투`, 'combat');
  }

  function startDuelTimer(sec) {
    stopDuelTimer();
    let remaining = sec;
    const countEl = document.getElementById('duelTimerCount');
    const fill    = document.getElementById('duelTimerFill');

    if (countEl) countEl.textContent = remaining;
    if (fill) {
      fill.style.transition = 'none';
      fill.style.width      = '100%';
      setTimeout(() => {
        fill.style.transition = `width ${sec}s linear`;
        fill.style.width      = '0%';
      }, 50);
    }

    duelTimerInterval = setInterval(() => {
      remaining--;
      if (countEl) {
        countEl.textContent = remaining;
        if (remaining <= 5) countEl.style.color = 'var(--red)';
      }
      if (remaining <= 0) {
        stopDuelTimer();
        // 자동으로 포기
        decideDuel('spare');
      }
    }, 1000);
  }

  function stopDuelTimer() {
    if (duelTimerInterval) { clearInterval(duelTimerInterval); duelTimerInterval = null; }
    const countEl = document.getElementById('duelTimerCount');
    if (countEl) countEl.style.color = '';
  }

  function onDuelIncoming(p) {
    state.pendingDuelId = p.duelId;
    const popup = document.getElementById('duelIncomingPopup');
    const text  = document.getElementById('duelIncomingText');
    if (text) text.textContent = `⚔️ ${p.attackerName}이(가) 결투를 신청했습니다! (${p.zoneName}) — ${p.terrainDesc}`;
    popup?.classList.remove('hidden');
    setTimeout(() => popup?.classList.add('hidden'), 6000);
    ui.addLogEntry(`⚔️ ${p.attackerName}에게 결투 신청을 받았습니다!`, 'combat');
    ui.showToast(`${p.attackerName}이(가) 결투를 신청했습니다!`, 'warning', 6000);
  }

  function onDuelResolved(p) {
    document.getElementById('duelModal')?.classList.add('hidden');
    document.getElementById('duelIncomingPopup')?.classList.add('hidden');
    stopDuelTimer();
    state.pendingDuelId = null;
  }

  function onDuelExpired(p) {
    document.getElementById('duelModal')?.classList.add('hidden');
    stopDuelTimer();
    state.pendingDuelId = null;
    ui.showToast('결투 시간이 초과되었습니다.', 'warning');
  }

  // 결투 결정 (kill | spare)
  function decideDuel(decision) {
    if (!state.pendingDuelId) return;
    send('duelDecision', { duelId: state.pendingDuelId, decision });
    document.getElementById('duelModal')?.classList.add('hidden');
    stopDuelTimer();
    state.pendingDuelId = null;
    if (decision === 'kill') {
      state.turnDone = true;
      const btn = document.getElementById('btnTurnComplete');
      if (btn) { btn.disabled = true; btn.classList.add('done'); btn.innerHTML = '<i class="fas fa-check-double"></i><span>대기 중...</span>'; }
    }
  }

  // ──────────────────────────────────────────
  // 채팅
  // ──────────────────────────────────────────
  function onChat(p) { ui.appendChatMsg(p, state.playerId); }
  function onTeamChat(p) { ui.appendChatMsg({ ...p, type: 'team' }, state.playerId); }
  function onPlayerDisconnected(p) {
    ui.addLogEntry(`⚠️ ${ui.escapeHtml(p.playerName)} 연결 끊김`, 'system');
    ui.showToast(`${p.playerName} 연결 끊김`, 'warning');
  }

  function onGameOver(p) {
    ui.stopTimer();
    stopDuelTimer();
    ui.showGameOver(p.winner, p.events);
    ui.addLogEntry(p.winner === 'citizen' ? '🏆 시민 팀 승리! 마피아 전멸!' : '💀 마피아 팀 승리!',
      p.winner === 'citizen' ? 'system' : 'death');
  }

  // ──────────────────────────────────────────
  // 행동 선택
  // ──────────────────────────────────────────
  function selectAction(actionType) {
    if (state.isSpectator) { ui.showToast('관전 중에는 행동할 수 없습니다.', 'info'); return; }
    if (state.turnDone)    { ui.showToast('이미 턴을 완료했습니다.', 'info'); return; }

    const role = state.myPlayer?.role;

    if (actionType === 'fight' && (role === 'citizen' || role === 'spy')) {
      ui.showToast('이 역할은 몬스터 전투 불가!', 'error'); return;
    }
    if (actionType === 'duel' && (role === 'citizen' || role === 'spy')) {
      ui.showToast('시민과 스파이는 결투 불가!', 'error'); return;
    }
    if (actionType === 'ping' && role !== 'citizen') {
      ui.showToast('핑은 시민만 가능합니다!', 'error'); return;
    }
    if (actionType === 'camera' && role !== 'mafia') {
      ui.showToast('카메라는 마피아만 가능합니다!', 'error'); return;
    }
    if (actionType === 'camera' && state.cameraCount >= 3) {
      ui.showToast('카메라는 최대 3개입니다.', 'error'); return;
    }

    cancelAction();
    state.currentAction = actionType;

    document.querySelectorAll('.action-btn').forEach(b => b.classList.remove('active'));
    const cap = actionType.charAt(0).toUpperCase() + actionType.slice(1);
    document.getElementById(`btn${cap}`)?.classList.add('active');

    hideAllActionDetails();
    document.getElementById(`actionDetail${cap}`)?.classList.remove('hidden');

    if (actionType === 'fight')   populateFightTargets();
    if (actionType === 'duel')    populateDuelTargets();
    if (actionType === 'gimmick') populateGimmickTargets();

    mapRenderer.setActionMode(actionType);
    ui.updateActionDisplay(actionType);
  }

  function cancelAction() {
    state.currentAction       = null;
    state.currentActionDetail = null;
    state.selectedTarget      = null;
    document.querySelectorAll('.action-btn').forEach(b => b.classList.remove('active'));
    hideAllActionDetails();
    mapRenderer.setActionMode(null);
    ui.updateActionDisplay(null);
  }

  function hideAllActionDetails() {
    document.querySelectorAll('.action-detail').forEach(el => el.classList.add('hidden'));
  }

  function populateFightTargets() {
    const c = document.getElementById('fightTargetList');
    if (!c) return;
    c.innerHTML = '';
    const zone     = state.gameState?.zones?.[state.myPlayer?.zoneId];
    const monsters = zone?.monsters?.filter(m => m.alive && !m.hidden) || [];
    if (!monsters.length) {
      c.innerHTML = '<p style="font-size:.78rem;color:var(--text-dim)">현재 구역에 몬스터 없음</p>'; return;
    }
    monsters.forEach(m => {
      const el = document.createElement('div');
      el.className = 'target-item';
      el.innerHTML = `${m.icon} <strong>${m.name}</strong> <span style="color:var(--text-dim)">공격력:${m.atkPow} (처치 필요: ${Math.ceil(m.atkPow * 0.6)}+)</span>`;
      el.onclick = () => {
        document.querySelectorAll('#fightTargetList .target-item').forEach(i => i.classList.remove('selected'));
        el.classList.add('selected');
        state.selectedTarget = m;
        send('playerAction', { actionType: 'fight', targetMonsterId: m.id });
        ui.updateActionDisplay('fight', m.name);
        ui.showToast(`${m.icon} ${m.name} 전투 준비`, 'info');
      };
      c.appendChild(el);
    });
  }

  function populateDuelTargets() {
    const c = document.getElementById('duelTargetList');
    if (!c) return;
    c.innerHTML = '';
    const zone   = state.gameState?.zones?.[state.myPlayer?.zoneId];
    const others = (zone?.playersInZone || []).filter(p => p.id !== state.playerId);
    if (!others.length) {
      c.innerHTML = '<p style="font-size:.78rem;color:var(--text-dim)">같은 구역에 다른 플레이어 없음</p>'; return;
    }
    others.forEach(p => {
      const el = document.createElement('div');
      el.className = 'target-item';
      // 상대 역할 숨김
      el.innerHTML = `👤 <strong>${ui.escapeHtml(p.name)}</strong> <span style="color:var(--text-dim);font-size:.68rem">직업: ???</span>`;
      el.onclick = () => {
        document.querySelectorAll('#duelTargetList .target-item').forEach(i => i.classList.remove('selected'));
        el.classList.add('selected');
        state.selectedTarget = p;
        send('requestDuel', { targetPlayerId: p.id });
        ui.updateActionDisplay('duel', p.name);
        ui.showToast(`⚔️ ${p.name}에게 결투 신청 중...`, 'info');
        cancelAction();
      };
      c.appendChild(el);
    });
  }

  function populateGimmickTargets() {
    const c = document.getElementById('gimmickTargetList');
    if (!c) return;
    c.innerHTML = '';
    const zone     = state.gameState?.zones?.[state.myPlayer?.zoneId];
    const gimmicks = zone?.gimmicks?.filter(g => !g.used && !g.hidden) || [];
    if (!gimmicks.length) {
      c.innerHTML = '<p style="font-size:.78rem;color:var(--text-dim)">사용 가능한 기믹 없음</p>'; return;
    }
    gimmicks.forEach(g => {
      if (g.type === 'passage' && state.myPlayer?.role !== 'citizen') return;
      const el = document.createElement('div');
      el.className = 'target-item';
      el.innerHTML = `${g.icon} <strong>${g.name}</strong> <span style="color:var(--text-dim);font-size:.7rem">${g.desc}</span>`;
      el.onclick = () => {
        document.querySelectorAll('#gimmickTargetList .target-item').forEach(i => i.classList.remove('selected'));
        el.classList.add('selected');
        send('playerAction', { actionType: 'gimmick', targetGimmickId: g.id });
        ui.updateActionDisplay('gimmick', g.name);
        ui.showToast(`✨ ${g.name} 사용 준비`, 'info');
      };
      c.appendChild(el);
    });
  }

  // 맵 클릭
  function onZoneClick(zoneId) {
    if (!state.currentAction) return;
    const zone = state.gameState?.zones?.[zoneId];
    if (!zone) return;

    if (state.currentAction === 'move') {
      if (zone.closed) { ui.showToast('붕괴된 구역!', 'error'); return; }
      if (zoneId === state.myPlayer?.zoneId) { ui.showToast('이미 이 구역에 있습니다.', 'info'); return; }
      send('playerAction', { actionType: 'move', targetZoneId: zoneId });
      ui.updateActionDisplay('move', zone.name);
      ui.showToast(`🚶 ${zone.name} 이동 준비`, 'info');
    } else if (state.currentAction === 'ping') {
      if (zone.closed) { ui.showToast('붕괴된 구역에 핑 불가!', 'error'); return; }
      const msg = document.getElementById('pingMessage')?.value || '';
      send('sendPing', { targetZoneId: zoneId, message: msg });
      ui.showToast(`📍 ${zone.name} 핑 전송!`, 'success');
      cancelAction();
    } else if (state.currentAction === 'camera') {
      if (zone.closed) { ui.showToast('붕괴된 구역에 카메라 불가!', 'error'); return; }
      send('placeCamera', { zoneId });
      ui.updateActionDisplay('camera', zone.name);
    }
  }

  function onMonsterClick(monster) {
    if (state.turnDone || !monster) return;
    selectAction('fight');
    setTimeout(() => {
      send('playerAction', { actionType: 'fight', targetMonsterId: monster.id });
      ui.updateActionDisplay('fight', monster.name);
    }, 80);
  }

  function onGimmickClick(gimmick) {
    if (state.turnDone || !gimmick || gimmick.used) return;
    selectAction('gimmick');
    setTimeout(() => {
      send('playerAction', { actionType: 'gimmick', targetGimmickId: gimmick.id });
      ui.updateActionDisplay('gimmick', gimmick.name);
    }, 80);
  }

  // ──────────────────────────────────────────
  // 턴 완료
  // ──────────────────────────────────────────
  function completeTurn() {
    if (state.isSpectator) return;
    if (state.turnDone) { ui.showToast('이미 완료했습니다.', 'info'); return; }
    send('turnComplete', {});
    state.turnDone = true;
    const btn = document.getElementById('btnTurnComplete');
    if (btn) { btn.disabled = true; btn.classList.add('done'); btn.innerHTML = '<i class="fas fa-check-double"></i><span>대기 중...</span>'; }
    ui.addLogEntry('✅ 턴 완료 — 대기 중', 'system');
    ui.showToast('턴 완료!', 'success');
  }

  // ──────────────────────────────────────────
  // 채팅
  // ──────────────────────────────────────────
  function sendChat() {
    const input = document.getElementById('gameChatInput');
    const msg   = input?.value.trim();
    if (!msg) return;
    if (ui.getCurrentChatTab() === 'team' && !state.isSpectator) {
      send('teamChat', { message: msg });
    } else {
      send('chat', { message: msg });
    }
    if (input) input.value = '';
  }

  // ──────────────────────────────────────────
  // 역할별 버튼 업데이트
  // ──────────────────────────────────────────
  function updateActionButtonsForRole() {
    const role = state.myPlayer?.role;
    if (!role) return;
    const btnFight  = document.getElementById('btnFight');
    const btnDuel   = document.getElementById('btnDuel');
    const btnPing   = document.getElementById('btnPing');
    const btnCamera = document.getElementById('btnCamera');

    // 시민, 스파이 → 전투/결투 불가 (숨김 처리)
    if (role === 'citizen' || role === 'spy') {
      btnFight?.classList.add('disabled-action');
      btnDuel?.classList.add('disabled-action');
      btnFight?.setAttribute('title', '이 역할은 전투 불가');
      btnDuel?.setAttribute('title', '이 역할은 결투 불가');
    } else {
      btnFight?.classList.remove('disabled-action');
      btnDuel?.classList.remove('disabled-action');
    }
    // 시민 → 핑 표시
    if (role === 'citizen') {
      btnPing?.classList.remove('hidden');
    } else {
      btnPing?.classList.add('hidden');
    }
    // 마피아 → 카메라 표시
    if (role === 'mafia') {
      btnCamera?.classList.remove('hidden');
    } else {
      btnCamera?.classList.add('hidden');
    }
  }

  function updateCameraCountDisplay() {
    const el = document.getElementById('cameraCountLeft');
    if (el) el.textContent = 3 - state.cameraCount;
  }

  // ──────────────────────────────────────────
  // 폴백
  // ──────────────────────────────────────────
  function showFallback(msg) {
    const d = document.createElement('div');
    d.style.cssText = 'position:fixed;inset:0;background:rgba(10,10,26,.96);display:flex;flex-direction:column;align-items:center;justify-content:center;z-index:9999;font-family:Rajdhani,sans-serif;color:#c4a35a;';
    d.innerHTML = `<div style="font-size:3rem">⚠️</div><h2 style="font-family:Cinzel,serif;margin:.5rem 0">접속 오류</h2><p style="color:#aaa">${msg}</p><p style="color:#666;font-size:.82rem;margin-top:.8rem">잠시 후 로비로 이동...</p>`;
    document.body.appendChild(d);
  }

  // ──────────────────────────────────────────
  // 초기화 실행
  // ──────────────────────────────────────────
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  return { selectAction, cancelAction, completeTurn, sendChat, onZoneClick, decideDuel, getState: () => state };
})();
