/* ============================================================
   Shadow Land — map.js  v2.1
   변경:
   - 타일 크기 CSS aspect-ratio 기반 (더 넓은 맵)
   - 내 구역이 아니면 몬스터/기믹/지형 상세 숨김 (물음표 마스크)
   - 미공개 구역: 플레이어 수만 숫자로 표시 (누가 있는지는 비공개)
   - 시체(corpse) 아이콘 표시
   - 플레이어 아바타: 역할 색상 + 이니셜
   ============================================================ */
'use strict';

const mapRenderer = (() => {

  const TERRAIN_IMAGES = {
    plains:    'images/terrain_plains.png',
    forest:    'images/terrain_forest.png',
    hills:     'images/terrain_hills.png',
    cave:      'images/terrain_cave.png',
    swamp:     'images/terrain_swamp.png',
    village:   'images/terrain_village.png',
    lava:      'images/terrain_lava.png',
    temple:    'images/terrain_temple.png',
    mine:      'images/terrain_mine.png',
    tundra:    'images/terrain_tundra.png',
    desert:    'images/terrain_desert.png',
    fortress:  'images/terrain_fortress.png',
    graveyard: 'images/terrain_graveyard.png',
    coast:     'images/terrain_coast.png',
    mountain:  'images/terrain_mountain.png'
  };

  const ROLE_COLORS = {
    citizen: '#4a9eff', tanker: '#00e5cc', healer: '#2dc653',
    mafia: '#e63946', spy: '#9b5de5', unknown: '#c4a35a'
  };

  let currentActionMode = null;
  let lastGameState     = null;
  let lastPlayerState   = null;

  // ──────────────────────────────────────────
  // 메인 렌더
  // ──────────────────────────────────────────
  function render(gameState, playerState) {
    lastGameState   = gameState;
    lastPlayerState = playerState;

    const grid = document.getElementById('mapGrid');
    if (!grid) return;

    if (!grid.querySelector('.zone-tile')) {
      buildGrid(grid, gameState, playerState);
    } else {
      updateGrid(grid, gameState, playerState);
    }
  }

  function buildGrid(grid, gameState, playerState) {
    grid.innerHTML = '';
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 5; col++) {
        const zone = gameState.zones[row * 5 + col];
        if (!zone) continue;
        grid.appendChild(createTile(zone, gameState, playerState));
      }
    }
  }

  function updateGrid(grid, gameState, playerState) {
    grid.querySelectorAll('.zone-tile').forEach((tile, i) => {
      const zone = gameState.zones[i];
      if (zone) updateTile(tile, zone, gameState, playerState);
    });
  }

  // ──────────────────────────────────────────
  // 타일 생성 / 업데이트
  // ──────────────────────────────────────────
  function createTile(zone, gameState, playerState) {
    const tile = document.createElement('div');
    tile.className  = 'zone-tile';
    tile.dataset.zoneId = zone.id;
    tile.onclick = () => {
      if (game && typeof game.onZoneClick === 'function') game.onZoneClick(zone.id);
    };
    updateTile(tile, zone, gameState, playerState);
    return tile;
  }

  function updateTile(tile, zone, gameState, playerState) {
    const myPlayer    = playerState.myPlayer;
    const myId        = playerState.playerId;
    const isSpectator = playerState.isSpectator;
    const isMafia     = myPlayer?.role === 'mafia';

    // 내 구역 여부
    const isMyZone  = myPlayer?.zoneId === zone.id;
    // 마피아 or 관전자 → 전체 공개
    const showDetail = isMyZone || isMafia || isSpectator;

    // ── 클래스 재설정 ──
    tile.className = 'zone-tile';
    if (isMyZone)            tile.classList.add('my-zone');
    if (zone.closed)         tile.classList.add('closed');
    if (zone.closingWarning) tile.classList.add('zone-warning');
    if (currentActionMode === 'move'   && !zone.closed && !isMyZone) tile.classList.add('hoverable');
    if (currentActionMode === 'ping'   && !zone.closed) tile.classList.add('hoverable');
    if (currentActionMode === 'camera' && !zone.closed) tile.classList.add('hoverable');

    tile.innerHTML = '';

    // ── 배경 이미지 ──
    const bg = document.createElement('div');
    bg.className = 'zone-bg';
    bg.style.backgroundImage = `url(${TERRAIN_IMAGES[zone.type] || TERRAIN_IMAGES.plains})`;
    tile.appendChild(bg);

    // ── 그라디언트 오버레이 ──
    const ov = document.createElement('div');
    ov.className = 'zone-overlay';
    tile.appendChild(ov);

    // ── 붕괴 오버레이 ──
    if (zone.closed) {
      const co = document.createElement('div');
      co.className = 'closed-overlay';
      co.textContent = '💥';
      tile.appendChild(co);
    }

    // ── 경고 아이콘 ──
    if (zone.closingWarning && !zone.closed) {
      const w = document.createElement('span');
      w.className   = 'warn-icon';
      w.textContent = '⚠️';
      tile.appendChild(w);
    }

    // ── 미공개 마스크 (내 구역이 아니고 마피아/관전자도 아닐 때) ──
    if (!showDetail && !zone.closed) {
      const mask = document.createElement('div');
      mask.className = 'zone-unknown-mask';
      mask.textContent = '?';

      // 살아있는 플레이어 수 (내 자신 제외)
      const alivePlayers = (zone.playersInZone || []).filter(p => !p.isMe);
      if (alivePlayers.length > 0) {
        mask.textContent = '';
        const qIcon = document.createElement('span');
        qIcon.textContent = '?';
        qIcon.style.fontSize = '1.6rem';
        mask.appendChild(qIcon);
        // 플레이어 수 뱃지
        const countBadge = document.createElement('span');
        countBadge.className = 'unknown-count';
        countBadge.textContent = `👤 ${alivePlayers.length}명`;
        mask.appendChild(countBadge);
      }

      // 시체 수도 별도 표시
      const corpseCount = (zone.corpses || []).length;
      if (corpseCount > 0) {
        const cb = document.createElement('span');
        cb.className = 'unknown-count';
        cb.style.cssText = 'background:rgba(230,57,70,.15);border-color:rgba(230,57,70,.3);color:#ff9090;';
        cb.textContent = `💀 ${corpseCount}`;
        mask.appendChild(cb);
      }

      tile.appendChild(mask);
    }

    // ── 플레이어 아바타 (공개 구역만 상세, 비공개는 마스크가 처리) ──
    if (showDetail) {
      renderPlayers(tile, zone, myId, isMafia || isSpectator);
    }

    // ── 몬스터/기믹 아이콘 (공개 구역만) ──
    if (showDetail && !zone.closed) {
      renderIcons(tile, zone);
    }

    // ── 카메라 아이콘 (마피아/관전자) ──
    if ((isMafia || isSpectator) && zone.cameras?.length > 0) {
      const cam = document.createElement('div');
      cam.style.cssText = 'position:absolute;top:5px;right:30px;font-size:1rem;z-index:5;';
      cam.textContent   = '📷';
      cam.title         = `카메라 ${zone.cameras.length}개`;
      tile.appendChild(cam);
    }

    // ── 시체 아이콘 (항상 표시) ──
    if (zone.corpses?.length > 0) {
      zone.corpses.forEach((c, i) => {
        const sk = document.createElement('span');
        sk.className = 'corpse-icon';
        sk.style.bottom = `${22 + i * 18}px`;
        sk.textContent = '💀';
        sk.title = `${c.name} (턴 ${c.turn} 사망)`;
        tile.appendChild(sk);
      });
    }

    // ── 구역 이름 ──
    const nameEl = document.createElement('div');
    nameEl.className   = 'zone-name';
    nameEl.textContent = zone.name;
    tile.appendChild(nameEl);

    // ── 내 위치 배지 ──
    if (isMyZone && !isSpectator) {
      const badge = document.createElement('div');
      badge.className   = 'my-badge';
      badge.textContent = '📍 위치';
      tile.appendChild(badge);
    }

    tile.title = buildTooltip(zone, showDetail, isSpectator || isMafia);
  }

  // ──────────────────────────────────────────
  // 플레이어 아바타 (공개 구역용)
  // ──────────────────────────────────────────
  function renderPlayers(tile, zone, myId, fullVision) {
    const players = zone.playersInZone || [];
    if (!players.length) return;

    const row = document.createElement('div');
    row.className = 'zone-players-row';

    players.forEach(p => {
      const av = document.createElement('div');
      av.className = 'player-avatar';
      if (p.id === myId) av.classList.add('my-avatar');

      const color = (fullVision && p.role)
        ? (ROLE_COLORS[p.role] || ROLE_COLORS.unknown)
        : (p.id === myId && p.role ? (ROLE_COLORS[p.role] || ROLE_COLORS.unknown) : ROLE_COLORS.unknown);

      av.style.background = color;
      av.textContent = (p.name || '?').charAt(0).toUpperCase();
      av.title = `${p.name}${p.id === myId ? ' (나)' : ''}${fullVision && p.role ? ` — ${p.role}` : ''}`;
      row.appendChild(av);
    });

    tile.appendChild(row);
  }

  // ──────────────────────────────────────────
  // 몬스터/기믹 아이콘 (공개 구역)
  // ──────────────────────────────────────────
  function renderIcons(tile, zone) {
    const monsters = zone.monsters?.filter(m => m.alive && !m.hidden) || [];
    const gimmicks = zone.gimmicks?.filter(g => !g.used && !g.hidden) || [];
    if (!monsters.length && !gimmicks.length) return;

    const row = document.createElement('div');
    row.className = 'zone-icons-row';
    let count = 0;

    monsters.forEach(m => {
      if (count >= 5) return;
      const ic = document.createElement('span');
      ic.className   = 'zone-icon';
      ic.textContent = m.icon;
      ic.title       = `${m.name} (공격력 ${m.atkPow})`;
      row.appendChild(ic); count++;
    });
    gimmicks.forEach(g => {
      if (count >= 5) return;
      const ic = document.createElement('span');
      ic.className   = 'zone-icon';
      ic.textContent = g.icon;
      ic.title       = `${g.name}: ${g.desc}`;
      row.appendChild(ic); count++;
    });

    const total = monsters.length + gimmicks.length;
    if (total > 5) {
      const more = document.createElement('span');
      more.className = 'zone-icon';
      more.style.cssText = 'font-size:.65rem;color:var(--gold);font-weight:800;background:rgba(196,163,90,.2);padding:1px 4px;border-radius:4px;';
      more.textContent = `+${total - 5}`;
      row.appendChild(more);
    }

    tile.appendChild(row);
  }

  // ──────────────────────────────────────────
  // 툴팁
  // ──────────────────────────────────────────
  function buildTooltip(zone, showDetail, isAdmin) {
    const lines = [`[${zone.name}]`];
    if (zone.closed) return [...lines, '💥 붕괴된 구역'].join('\n');
    if (zone.closingWarning) lines.push('⚠️ 다음 단계 붕괴 예정');

    if (showDetail) {
      const m = zone.monsters?.filter(m => m.alive) || [];
      const g = zone.gimmicks?.filter(g => !g.used) || [];
      if (m.length) lines.push(`몬스터: ${m.map(x => `${x.icon}${x.name}`).join(', ')}`);
      if (g.length) lines.push(`기믹: ${g.map(x => `${x.icon}${x.name}`).join(', ')}`);

      const p = zone.playersInZone || [];
      if (p.length) {
        if (isAdmin) {
          lines.push(`플레이어: ${p.map(x => `${x.name}(${x.role || '?'})`).join(', ')}`);
        } else {
          lines.push(`같은 구역: ${p.map(x => x.name).join(', ')}`);
        }
      }
    } else {
      // 비공개 구역
      const pCount = (zone.playersInZone || []).length;
      lines.push(`탐색 전 — 이동해야 내부를 알 수 있습니다`);
      if (pCount > 0) lines.push(`👤 ${pCount}명 있음 (신원 불명)`);
    }

    const c = zone.corpses || [];
    if (c.length) lines.push(`시체: ${c.map(x => `💀${x.name}`).join(', ')}`);

    return lines.join('\n');
  }

  // ──────────────────────────────────────────
  // 행동 모드
  // ──────────────────────────────────────────
  function setActionMode(mode) {
    currentActionMode = mode;
    const grid = document.getElementById('mapGrid');
    if (!grid) return;

    grid.querySelectorAll('.zone-tile').forEach(t => {
      t.classList.remove('selected-zone', 'hoverable');
    });

    if (mode === 'move')        { showHint('이동할 구역을 클릭하세요 🚶', 'blue');     grid.style.cursor = 'crosshair'; }
    else if (mode === 'ping')   { showHint('핑 보낼 구역을 클릭하세요 📍', 'green');   grid.style.cursor = 'pointer'; }
    else if (mode === 'camera') { showHint('카메라 설치할 구역을 클릭하세요 📷', 'purple'); grid.style.cursor = 'cell'; }
    else { hideHint(); grid.style.cursor = ''; }

    if (lastGameState && lastPlayerState) updateGrid(grid, lastGameState, lastPlayerState);
  }

  function showHint(text, color) {
    let hint = document.getElementById('mapModeHint');
    if (!hint) {
      hint = document.createElement('div');
      hint.id = 'mapModeHint';
      hint.style.cssText = 'position:absolute;top:10px;left:50%;transform:translateX(-50%);padding:6px 18px;border-radius:20px;font-family:var(--ff-body);font-size:.8rem;font-weight:700;z-index:20;pointer-events:none;white-space:nowrap;box-shadow:0 4px 16px rgba(0,0,0,.6);';
      document.querySelector('.map-grid-wrapper')?.appendChild(hint);
    }
    const c = {
      blue:   'rgba(74,158,255,.18)/#4a9eff',
      green:  'rgba(45,198,83,.18)/#2dc653',
      purple: 'rgba(155,93,229,.18)/#9b5de5'
    }[color] || 'rgba(196,163,90,.18)/#c4a35a';
    const [bg, col] = c.split('/');
    hint.style.background = bg;
    hint.style.border = `1px solid ${col}`;
    hint.style.color  = col;
    hint.style.display = 'block';
    hint.textContent = text;
  }

  function hideHint() {
    const h = document.getElementById('mapModeHint');
    if (h) h.style.display = 'none';
  }

  function highlightZone(zoneId) {
    document.getElementById('mapGrid')?.querySelectorAll('.zone-tile').forEach(t => {
      parseInt(t.dataset.zoneId) === zoneId ? t.classList.add('selected-zone') : t.classList.remove('selected-zone');
    });
  }

  return { render, setActionMode, highlightZone };
})();
