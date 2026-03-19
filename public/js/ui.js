/* ============================================================
   Shadow Land — ui.js  v2.1
   변경:
   - HP 관련 함수 제거 → stats: {attack, defense} 만 표시
   - updateCharacterPanel: attack/defense 바만
   - updateHUD: hudAtk / hudDef 업데이트
   - updateZonePanel: 시체 표시, 지형 전투 보정 칩 추가
   - showGameOver: 역할 공개
   ============================================================ */
'use strict';

const ui = (() => {
  let currentChatTab = 'public';
  let pingTimer      = null;
  let playersOpen    = false;

  // ──────────────────────────────────────────
  // 토스트
  // ──────────────────────────────────────────
  function showToast(msg, type = 'info', duration = 3000) {
    const c = document.getElementById('toastContainer');
    if (!c) return;
    const t = document.createElement('div');
    t.className   = `toast ${type}`;
    t.textContent = msg;
    c.appendChild(t);
    setTimeout(() => t.remove(), duration + 100);
  }

  // ──────────────────────────────────────────
  // 이벤트 로그
  // ──────────────────────────────────────────
  function addLogEntry(message, type = 'system') {
    const log = document.getElementById('eventLog');
    if (!log) return;
    const el = document.createElement('div');
    el.className = `log-entry ${type}`;
    const t = new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
    el.innerHTML = `<span style="color:var(--text-dim);font-size:.65rem">[${t}]</span> ${message}`;
    log.appendChild(el);
    log.scrollTop = log.scrollHeight;
    while (log.children.length > 80) log.removeChild(log.firstChild);
  }

  function clearLog() {
    const log = document.getElementById('eventLog');
    if (log) log.innerHTML = '';
  }

  // ──────────────────────────────────────────
  // 채팅
  // ──────────────────────────────────────────
  function appendChatMsg(payload, myId) {
    const c = document.getElementById('gameChatMessages');
    if (!c) return;
    const el   = document.createElement('div');
    const isMe = payload.playerId === myId;
    el.className = `chat-msg ${payload.type === 'team' ? 'team-msg' : ''}`;
    el.innerHTML = `<span class="msg-name${isMe ? ' me' : ''}">${escapeHtml(payload.playerName)}</span><span class="msg-sep">: </span><span class="msg-text">${escapeHtml(payload.message)}</span>`;
    c.appendChild(el);
    c.scrollTop = c.scrollHeight;
    if (payload.type === 'team' && currentChatTab !== 'team')
      document.getElementById('tabTeam')?.classList.add('has-notification');
    else if (payload.type !== 'team' && currentChatTab !== 'public')
      document.getElementById('tabPublic')?.classList.add('has-notification');
  }

  function switchChatTab(tab) {
    currentChatTab = tab;
    document.getElementById('tabPublic')?.classList.toggle('active', tab === 'public');
    document.getElementById('tabTeam')?.classList.toggle('active', tab === 'team');
    if (tab === 'public') document.getElementById('tabPublic')?.classList.remove('has-notification');
    else                  document.getElementById('tabTeam')?.classList.remove('has-notification');
  }

  function getCurrentChatTab() { return currentChatTab; }

  // ──────────────────────────────────────────
  // 핑 팝업
  // ──────────────────────────────────────────
  function showPingPopup(payload) {
    const popup = document.getElementById('pingPopup');
    const from  = document.getElementById('pingFrom');
    const msg   = document.getElementById('pingMessage2');
    if (!popup) return;
    if (from) from.textContent = `📍 ${payload.from} (${payload.fromZone}) → ${payload.targetZone}`;
    if (msg)  msg.textContent  = payload.message || '핑!';
    popup.classList.remove('hidden');
    if (pingTimer) clearTimeout(pingTimer);
    pingTimer = setTimeout(() => popup.classList.add('hidden'), 5000);
    addLogEntry(`📍 ${escapeHtml(payload.from)}의 핑: ${escapeHtml(payload.targetZone)} — "${escapeHtml(payload.message || '')}"`, 'ping');
  }

  function closePingPopup() {
    document.getElementById('pingPopup')?.classList.add('hidden');
    if (pingTimer) clearTimeout(pingTimer);
  }

  // ──────────────────────────────────────────
  // 플레이어 오버레이
  // ──────────────────────────────────────────
  function togglePlayersOverlay() {
    playersOpen = !playersOpen;
    document.getElementById('playersListPopup')?.classList.toggle('hidden', !playersOpen);
  }

  function updatePlayersOverlay(allPlayers, myId) {
    const c     = document.getElementById('playersList');
    const count = document.getElementById('aliveCount');
    if (!c) return;
    const alive = allPlayers.filter(p => p.alive).length;
    if (count) count.textContent = alive;
    c.innerHTML = '';
    allPlayers.forEach(p => {
      const el  = document.createElement('div');
      el.className = 'player-entry';
      const roleColors = { citizen:'#4a9eff', tanker:'#00e5cc', healer:'#2dc653', mafia:'#e63946', spy:'#9b5de5' };
      const color = p.id === myId ? '#4a9eff' : (p.alive ? (roleColors[p.role] || '#c4a35a') : '#444');
      el.innerHTML = `
        <span class="player-entry-dot" style="background:${color}"></span>
        <span class="player-entry-name">${escapeHtml(p.name)}${p.id === myId ? ' (나)' : ''}</span>
        <span class="player-entry-status ${p.alive ? 'alive' : 'dead'}">${p.alive ? '생존' : '💀'}</span>
      `;
      c.appendChild(el);
    });
  }

  // ──────────────────────────────────────────
  // HUD 업데이트 (HP 제거 → atk/def)
  // ──────────────────────────────────────────
  function updateHUD(gameState, myPlayer) {
    const turnEl = document.getElementById('hudTurn');
    if (turnEl) turnEl.textContent = gameState.turn;

    const roleEl  = document.getElementById('myRoleName');
    const roleDot = document.getElementById('myRoleDot');
    if (roleEl && myPlayer) {
      const rNames  = { citizen:'시민', tanker:'탱커', healer:'힐러', mafia:'마피아', spy:'스파이' };
      const rColors = { citizen:'#4a9eff', tanker:'#00e5cc', healer:'#2dc653', mafia:'#e63946', spy:'#9b5de5' };
      roleEl.textContent = rNames[myPlayer.role] || '-';
      if (roleDot) roleDot.style.background = rColors[myPlayer.role] || '#c4a35a';
    }

    if (myPlayer) {
      const atk = myPlayer.stats?.attack  ?? 10;
      const def = myPlayer.stats?.defense ?? 10;
      const atkEl = document.getElementById('hudAtk');
      const defEl = document.getElementById('hudDef');
      if (atkEl) atkEl.textContent = atk;
      if (defEl) defEl.textContent = def;
    }

    const prog = document.getElementById('turnProgressText');
    if (prog) prog.textContent = `${gameState.turnCompletedCount}/${gameState.totalAlive} 완료`;
  }

  // ──────────────────────────────────────────
  // 타이머
  // ──────────────────────────────────────────
  let timerInterval = null;
  let timerSec = 60;

  function startTimer(sec) {
    timerSec = sec;
    if (timerInterval) clearInterval(timerInterval);
    const fill = document.getElementById('timerBarFill');
    const text = document.getElementById('timerText');
    timerInterval = setInterval(() => {
      timerSec--;
      if (text) text.textContent = timerSec;
      if (fill) {
        fill.style.width = `${Math.max(0, (timerSec / sec) * 100)}%`;
        if (timerSec <= 10) { fill.classList.add('warning'); if (timerSec <= 5 && timerSec > 0) showToast(`⏰ ${timerSec}초!`, 'warning'); }
        else fill.classList.remove('warning');
      }
      if (timerSec <= 0) { clearInterval(timerInterval); timerInterval = null; }
    }, 1000);
  }

  function stopTimer() {
    if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
  }

  // ──────────────────────────────────────────
  // 캐릭터 패널 (attack/defense 바만)
  // ──────────────────────────────────────────
  function updateCharacterPanel(myPlayer, zones) {
    if (!myPlayer) return;

    const img = document.getElementById('charAvatarImg');
    if (img) { img.src = getRoleImage(myPlayer.role); img.alt = myPlayer.role || ''; }

    const badge = document.getElementById('myZoneBadge');
    if (badge && zones) {
      const z = zones[myPlayer.zoneId];
      if (z) badge.textContent = z.name;
    }

    const atk = myPlayer.stats?.attack  ?? 10;
    const def = myPlayer.stats?.defense ?? 10;
    const max = Math.max(atk, def, 30);

    updateBar('statAtk', 'statAtkVal', atk, max);
    updateBar('statDef', 'statDefVal', def, max);

    const boost = document.getElementById('boostBadge');
    if (boost) boost.classList.toggle('hidden', !(myPlayer.defenseBoost > 0));
  }

  function updateBar(barId, valId, value, max) {
    const bar = document.getElementById(barId);
    const val = document.getElementById(valId);
    if (bar) bar.style.width = `${Math.min(100, (value / max) * 100)}%`;
    if (val) val.textContent = value;
  }

  // ──────────────────────────────────────────
  // 구역 정보 패널 (지형 보정 칩 + 시체 표시 추가)
  // ──────────────────────────────────────────
  const TERRAIN_COMBAT_INFO = {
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

  function updateZonePanel(zone, myPlayer, onMonsterClick, onGimmickClick) {
    if (!zone) return;

    const nameEl    = document.getElementById('zoneNameBig');
    const descEl    = document.getElementById('zoneDesc');
    const bonusEl   = document.getElementById('zoneTerrainBonus');
    const monsEl    = document.getElementById('zoneMonsters');
    const gimmEl    = document.getElementById('zoneGimmicks');
    const playEl    = document.getElementById('zonePlayers');

    if (nameEl) nameEl.textContent = zone.name;

    // 지형 설명
    const terrainInfo = TERRAIN_COMBAT_INFO[zone.type];
    if (descEl) descEl.textContent = terrainInfo?.desc || zone.type;

    // 지형 전투 보정 칩
    if (bonusEl && terrainInfo) {
      bonusEl.innerHTML = '';
      const atkMod = terrainInfo.atkMod;
      const defMod = terrainInfo.defMod;

      const makeChip = (label, mod, typeClass) => {
        const chip = document.createElement('span');
        chip.className = `terrain-bonus-chip ${typeClass}`;
        const arrow = mod > 1.0 ? '▲' : (mod < 1.0 ? '▼' : '');
        chip.textContent = `${label} ${arrow}×${mod.toFixed(1)}`;
        return chip;
      };

      bonusEl.appendChild(makeChip('공격', atkMod, atkMod > 1.0 ? 'atk-up' : 'atk-down'));
      bonusEl.appendChild(makeChip('방어', defMod, defMod > 1.0 ? 'def-up' : 'def-down'));
    }

    // 몬스터 (내 구역이 아니면 숨김 — server에서 hidden 플래그 처리)
    if (monsEl) {
      monsEl.innerHTML = '';
      const mons = zone.monsters?.filter(m => m.alive && !m.hidden) || [];
      if (!mons.length) {
        monsEl.innerHTML = '<span style="color:var(--text-dim);font-size:.72rem">없음</span>';
      } else {
        mons.forEach(m => {
          const tag = document.createElement('span');
          tag.className = 'monster-tag';
          tag.innerHTML = `${m.icon} ${m.name} <span style="color:var(--text-dim)">(공격력 ${m.atkPow})</span>`;
          tag.title     = `처치 필요 공격력: ${Math.ceil(m.atkPow * 0.6)}+`;
          tag.onclick   = () => onMonsterClick && onMonsterClick(m);
          monsEl.appendChild(tag);
        });
      }
    }

    // 기믹
    if (gimmEl) {
      gimmEl.innerHTML = '';
      const giml = zone.gimmicks?.filter(g => !g.hidden) || [];
      if (!giml.length) {
        gimmEl.innerHTML = '<span style="color:var(--text-dim);font-size:.72rem">없음</span>';
      } else {
        giml.forEach(g => {
          const tag = document.createElement('span');
          tag.className = `gimmick-tag${g.used ? ' used' : ''}`;
          tag.innerHTML = `${g.icon} ${g.name}`;
          tag.title     = g.desc;
          if (!g.used) tag.onclick = () => onGimmickClick && onGimmickClick(g);
          gimmEl.appendChild(tag);
        });
      }
    }

    // 같은 구역 플레이어 + 시체
    if (playEl) {
      playEl.innerHTML = '';
      const players = (zone.playersInZone || []);
      const corpses  = (zone.corpses || []);

      if (!players.length && !corpses.length) {
        playEl.innerHTML = '<span style="color:var(--text-dim);font-size:.72rem">혼자</span>';
      } else {
        players.forEach(p => {
          const tag = document.createElement('span');
          tag.className = 'player-tag';
          tag.textContent = `👤 ${p.name}${p.isMe ? ' (나)' : ''}`;
          playEl.appendChild(tag);
        });
        corpses.forEach(c => {
          const tag = document.createElement('span');
          tag.className = 'player-tag';
          tag.style.cssText = 'background:rgba(230,57,70,.1);border-color:rgba(230,57,70,.3);color:#ff9090;opacity:.7;cursor:default;';
          tag.textContent = `💀 ${c.name} (턴 ${c.turn})`;
          playEl.appendChild(tag);
        });
      }
    }
  }

  // ──────────────────────────────────────────
  // 행동 선택 표시
  // ──────────────────────────────────────────
  function updateActionDisplay(action, detail) {
    const el = document.getElementById('actionSelectedDisplay');
    if (!el) return;
    if (!action) {
      el.className   = 'action-selected-display';
      el.innerHTML   = '<i class="fas fa-hourglass-half"></i> 행동을 선택하세요';
      return;
    }
    el.className = 'action-selected-display has-action';
    const icons = { move:'🚶', fight:'⚔️', duel:'🗡️', gimmick:'✨', ping:'📍', camera:'📷' };
    const names = { move:'이동', fight:'몬스터 전투', duel:'결투', gimmick:'기믹 사용', ping:'핑 전송', camera:'카메라 설치' };
    el.innerHTML = `${icons[action] || '✓'} <strong>${names[action] || action}</strong>${detail ? ` — ${detail}` : ''}`;
  }

  // ──────────────────────────────────────────
  // 역할 이미지
  // ──────────────────────────────────────────
  function getRoleImage(role) {
    return {
      citizen: 'images/char_citizen.png',
      tanker:  'images/char_tanker.png',
      healer:  'images/char_healer.png',
      mafia:   'images/char_mafia.png',
      spy:     'images/char_spy.png'
    }[role] || '';
  }

  // ──────────────────────────────────────────
  // 게임 오버
  // ──────────────────────────────────────────
  function showGameOver(winner, events) {
    const ov    = document.getElementById('gameOverOverlay');
    const icon  = document.getElementById('gameOverIcon');
    const title = document.getElementById('gameOverTitle');
    const res   = document.getElementById('gameOverResult');
    const evEl  = document.getElementById('gameOverEvents');
    if (!ov) return;
    if (winner === 'citizen') {
      icon.textContent  = '🏆';
      title.textContent = '시민 팀 승리!';
      res.textContent   = '마피아가 전멸했습니다. 정의가 승리했습니다!';
      title.style.color = '#4a9eff';
    } else {
      icon.textContent  = '💀';
      title.textContent = '마피아 팀 승리!';
      res.textContent   = '시민 팀이 전멸했습니다. 어둠이 땅을 지배합니다...';
      title.style.color = '#e63946';
    }
    if (evEl && events) {
      evEl.innerHTML = '';
      events.filter(e => e.message).forEach(e => {
        const item = document.createElement('div');
        item.className   = 'game-over-event-item';
        item.textContent = e.message;
        evEl.appendChild(item);
      });
    }
    ov.classList.remove('hidden');
  }

  // ──────────────────────────────────────────
  // 유틸
  // ──────────────────────────────────────────
  function escapeHtml(str) {
    if (!str) return '';
    const d = document.createElement('div');
    d.textContent = String(str);
    return d.innerHTML;
  }

  return {
    showToast, addLogEntry, clearLog,
    appendChatMsg, switchChatTab, getCurrentChatTab,
    showPingPopup, closePingPopup,
    togglePlayersOverlay, updatePlayersOverlay,
    updateHUD, startTimer, stopTimer,
    updateCharacterPanel, updateZonePanel,
    updateActionDisplay, getRoleImage,
    showGameOver, escapeHtml
  };
})();
