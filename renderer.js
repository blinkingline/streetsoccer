// StreetSoccer – Canvas Renderer

(function () {
  const { BOARD, isKeeperSpace, isInPenaltyArea, isInsideLines } = window.Game;

  // Colors
  const C = {
    grassLight:   '#4a9e4a',
    grassAltDark: '#3d8a3d',
    fieldLine:    '#ffffff',
    outsideBg:    '#2d6e2d',
    goalLeft:     '#cc6600',
    goalRight:    '#cc6600',
    yellow:       '#f5c400',
    yellowDark:   '#c89e00',
    blue:         '#2060cc',
    blueDark:     '#1040a0',
    ball:         '#ffffff',
    ballOutline:  '#333333',
    highlight:    'rgba(255,255,255,0.35)',
    validMove:    'rgba(100,255,100,0.45)',
    invalidMove:  'rgba(255,80,80,0.35)',
    ballPath:     'rgba(255,255,100,0.7)',
    penaltyArea:  'rgba(255,255,255,0.15)',
    centerCircle: 'rgba(255,255,255,0.18)',
    selected:     'rgba(255,255,0,0.55)',
    keeperSpace:  'rgba(255,200,100,0.2)',
    ui:           '#1a1a2e',
    uiText:       '#e0e0e0',
    uiBorder:     '#3a3a5e',
  };

  // Layout (computed from canvas size)
  let layout = {};

  // What this player sees. `flip` mirrors the pitch left-to-right so the blue coach also attacks to the right;
  // `names` are the scoreboard labels.
  let view = { flip: false, names: { yellow: 'YELLOW', blue: 'BLUE (AI)' } };
  function setView(v) { view = { ...view, ...v }; }
  // Pitch column -> drawn column (and back): the same mirror both ways.
  const vc = (col) => (view.flip ? BOARD.cols - 1 - col : col);

  function computeLayout(canvas) {
    const W = canvas.width;
    const H = canvas.height;
    // Adaptive UI strip: at least 90px (readable), at most 140px, ~28% of height
    const UI_HEIGHT = Math.max(90, Math.min(140, Math.round(H * 0.28)));
    const fieldH = H - UI_HEIGHT;

    // Total grid: cols -0.5 to 9.5 (outside visual margin), rows -1 to 6
    const totalCols = BOARD.cols + 2;  // cols -1..10 (outside goal cols)
    const totalRows = BOARD.rows + 2;  // rows -1..6

    const cellW = (W * 0.82) / BOARD.cols;  // cells inside field use 82% of width
    const cellH = fieldH / totalRows;

    const fieldLeft = (W - cellW * BOARD.cols) / 2;
    const fieldTop = cellH;  // one cell for outside row -1

    layout = {
      W, H, fieldH, UI_HEIGHT,
      cellW, cellH,
      fieldLeft, fieldTop,
      fieldRight: fieldLeft + cellW * BOARD.cols,
      fieldBottom: fieldTop + cellH * BOARD.rows,
      uiTop: fieldH,
    };
  }

  function cellToPixel(col, row) {
    const x = layout.fieldLeft + vc(col) * layout.cellW + layout.cellW / 2;
    const y = layout.fieldTop  + row * layout.cellH + layout.cellH / 2;
    return {x, y};
  }

  function pixelToCell(px, py) {
    const col = vc(Math.floor((px - layout.fieldLeft) / layout.cellW));
    const row = Math.floor((py - layout.fieldTop)  / layout.cellH);
    return {col, row};
  }

  function cellRect(col, row) {
    return {
      x: layout.fieldLeft + vc(col) * layout.cellW,
      y: layout.fieldTop  + row * layout.cellH,
      w: layout.cellW,
      h: layout.cellH,
    };
  }

  // ─── Draw ─────────────────────────────────────────────────────────────────────

  function drawBoard(ctx, state, uiState) {
    const { W, H, fieldLeft, fieldTop, fieldRight, fieldBottom, cellW, cellH, uiTop } = layout;

    // Background (outside field area)
    ctx.fillStyle = C.outsideBg;
    ctx.fillRect(0, 0, W, H);

    // Checkerboard inside field
    for (let c = 0; c < BOARD.cols; c++) {
      for (let r = 0; r < BOARD.rows; r++) {
        const {x, y, w, h} = cellRect(c, r);
        ctx.fillStyle = (c + r) % 2 === 0 ? C.grassLight : C.grassAltDark;
        ctx.fillRect(x, y, w, h);
      }
    }

    // Outside rows (-1 and 6) — same as outside bg
    for (let c = 0; c < BOARD.cols; c++) {
      for (const r of [-1, BOARD.rows]) {
        const {x, y, w, h} = cellRect(c, r);
        ctx.fillStyle = (c + r) % 2 === 0 ? '#3a7a3a' : '#346e34';
        ctx.fillRect(x, y, w, h);
      }
    }

    // Keeper spaces highlight
    for (const sp of [...BOARD.yellowKeeperSpaces, ...BOARD.blueKeeperSpaces]) {
      const {x, y, w, h} = cellRect(sp.col, sp.row);
      ctx.fillStyle = C.keeperSpace;
      ctx.fillRect(x, y, w, h);
    }

    // Penalty areas
    const drawPenaltyArea = (pa) => {
      const x = layout.fieldLeft + Math.min(vc(pa.colMin), vc(pa.colMax)) * cellW;
      const y = layout.fieldTop  + pa.rowMin * cellH;
      const pw = (pa.colMax - pa.colMin + 1) * cellW;
      const ph = (pa.rowMax - pa.rowMin + 1) * cellH;
      ctx.fillStyle = C.penaltyArea;
      ctx.fillRect(x, y, pw, ph);
      ctx.strokeStyle = C.fieldLine;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x, y, pw, ph);
    };
    drawPenaltyArea(BOARD.yellowPenaltyArea);
    drawPenaltyArea(BOARD.bluePenaltyArea);

    // Center circle
    const centerX = fieldLeft + 5 * cellW;   // between col 4 and 5
    const centerY = fieldTop  + 3 * cellH;   // between row 2 and 3 (mid of 6)
    const circleR = cellW * 1.4;
    ctx.strokeStyle = C.fieldLine;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(centerX, centerY, circleR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = C.centerCircle;
    ctx.fill();

    // Center line
    ctx.strokeStyle = C.fieldLine;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(centerX, fieldTop);
    ctx.lineTo(centerX, fieldBottom);
    ctx.stroke();

    // Center spot
    ctx.fillStyle = C.fieldLine;
    ctx.beginPath();
    ctx.arc(centerX, centerY, 4, 0, Math.PI * 2);
    ctx.fill();

    // Field boundary lines
    ctx.strokeStyle = C.fieldLine;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(fieldLeft, fieldTop, fieldRight - fieldLeft, fieldBottom - fieldTop);

    // Goals
    const goalW = cellW * 0.6;
    const goalH = cellH * 2;
    const goalRowTop = fieldTop + 2 * cellH;  // rows 2-3

    // Left goal (yellow defends)
    ctx.fillStyle = 'rgba(200,120,60,0.5)';
    ctx.fillRect(fieldLeft - goalW, goalRowTop, goalW, goalH);
    ctx.strokeStyle = '#cc6600';
    ctx.lineWidth = 3;
    ctx.strokeRect(fieldLeft - goalW, goalRowTop, goalW, goalH);
    // Goal net lines
    ctx.strokeStyle = 'rgba(255,200,150,0.4)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(fieldLeft - goalW, goalRowTop + i * (goalH / 4));
      ctx.lineTo(fieldLeft, goalRowTop + i * (goalH / 4));
      ctx.stroke();
    }

    // Right goal (blue defends)
    ctx.fillStyle = 'rgba(200,120,60,0.5)';
    ctx.fillRect(fieldRight, goalRowTop, goalW, goalH);
    ctx.strokeStyle = '#cc6600';
    ctx.lineWidth = 3;
    ctx.strokeRect(fieldRight, goalRowTop, goalW, goalH);
    ctx.strokeStyle = 'rgba(255,200,150,0.4)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(fieldRight, goalRowTop + i * (goalH / 4));
      ctx.lineTo(fieldRight + goalW, goalRowTop + i * (goalH / 4));
      ctx.stroke();
    }

    // Valid move highlights
    if (uiState.validMoves) {
      for (const [key] of uiState.validMoves) {
        const [c, r] = key.split(',').map(Number);
        const {x, y, w, h} = cellRect(c, r);
        ctx.fillStyle = C.validMove;
        ctx.fillRect(x + 2, y + 2, w - 4, h - 4);
      }
    }

    // Anti-killjoy blocked cells: shaded red background + X
    if (uiState.antiKilljoyBlocked) {
      for (const [key] of uiState.antiKilljoyBlocked) {
        const [c, r] = key.split(',').map(Number);
        const {x, y, w, h} = cellRect(c, r);
        // Red tint
        ctx.fillStyle = 'rgba(220,40,40,0.28)';
        ctx.fillRect(x + 2, y + 2, w - 4, h - 4);
        // X mark
        const pad = Math.min(w, h) * 0.18;
        ctx.strokeStyle = 'rgba(220,40,40,0.75)';
        ctx.lineWidth = Math.max(2, Math.min(w, h) * 0.1);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x + pad, y + pad);
        ctx.lineTo(x + w - pad, y + h - pad);
        ctx.moveTo(x + w - pad, y + pad);
        ctx.lineTo(x + pad, y + h - pad);
        ctx.stroke();
        ctx.lineCap = 'butt';
      }
    }

    // Ball trajectory preview
    if (uiState.trajectoryPreview && uiState.trajectoryPreview.length > 0) {
      ctx.strokeStyle = C.ballPath;
      ctx.lineWidth = 3;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      const start = cellToPixel(state.ball.col, state.ball.row);
      ctx.moveTo(start.x, start.y);
      for (const cell of uiState.trajectoryPreview) {
        const {x, y} = cellToPixel(cell.col, cell.row);
        ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Players
    for (const [team, players] of Object.entries(state.players)) {
      const baseColor = team === 'yellow' ? C.yellow : C.blue;
      const darkColor = team === 'yellow' ? C.yellowDark : C.blueDark;
      for (const p of players) {
        const {x, y} = cellToPixel(p.col, p.row);
        const r = Math.min(layout.cellW, layout.cellH) * 0.36;

        // Selection glow
        if (uiState.selectedPlayerId === p.id) {
          ctx.fillStyle = C.selected;
          ctx.beginPath();
          ctx.arc(x, y, r + 5, 0, Math.PI * 2);
          ctx.fill();
        }

        // Shadow
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.beginPath();
        ctx.arc(x + 2, y + 2, r, 0, Math.PI * 2);
        ctx.fill();

        // Body
        ctx.fillStyle = baseColor;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = darkColor;
        ctx.lineWidth = 2;
        ctx.stroke();

        // Goalie indicator
        if (p.isGoalie) {
          ctx.fillStyle = 'rgba(0,0,0,0.3)';
          ctx.beginPath();
          ctx.arc(x, y, r * 0.45, 0, Math.PI * 2);
          ctx.fill();
        }

        // Number
        const num = p.id.slice(1);
        ctx.fillStyle = team === 'yellow' ? '#333' : '#fff';
        ctx.font = `bold ${Math.round(r * 0.9)}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(num, x, y);
      }
    }

    // Ball
    const bp = cellToPixel(state.ball.col, state.ball.row);
    const br = Math.min(layout.cellW, layout.cellH) * 0.22;
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.arc(bp.x + 2, bp.y + 2, br, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = C.ball;
    ctx.beginPath();
    ctx.arc(bp.x, bp.y, br, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = C.ballOutline;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // Soccer ball pattern (simplified)
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(bp.x, bp.y, br * 0.5, 0, Math.PI * 2);
    ctx.stroke();

    // UI Panel
    drawUI(ctx, state, uiState);
  }

  function drawDieFace(ctx, x, y, size, value) {
    ctx.fillStyle = '#f0f0f0';
    ctx.strokeStyle = '#333';
    ctx.lineWidth = 2;
    roundRect(ctx, x, y, size, size, size * 0.15);
    ctx.fill();
    ctx.stroke();

    const dotR = size * 0.09;
    ctx.fillStyle = '#1a1a1a';
    const dotPositions = {
      1: [[0.5,0.5]],
      2: [[0.25,0.25],[0.75,0.75]],
      3: [[0.25,0.25],[0.5,0.5],[0.75,0.75]],
      4: [[0.25,0.25],[0.75,0.25],[0.25,0.75],[0.75,0.75]],
      5: [[0.25,0.25],[0.75,0.25],[0.5,0.5],[0.25,0.75],[0.75,0.75]],
      6: [[0.25,0.2],[0.75,0.2],[0.25,0.5],[0.75,0.5],[0.25,0.8],[0.75,0.8]],
    };
    for (const [fx,fy] of (dotPositions[value] || [])) {
      ctx.beginPath();
      ctx.arc(x + fx * size, y + fy * size, dotR, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function drawUI(ctx, state, uiState) {
    const { W, uiTop, H } = layout;
    const uiH = H - uiTop;

    // Background
    ctx.fillStyle = C.ui;
    ctx.fillRect(0, uiTop, W, uiH);
    ctx.strokeStyle = C.uiBorder;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, uiTop);
    ctx.lineTo(W, uiTop);
    ctx.stroke();

    // Scale factor relative to the designed-for 140px UI height
    const s = uiH / 140;
    const compact = uiH < 115;

    function uiY(designY) { return uiTop + Math.round(designY * s); }
    function uiFs(designSize) { return Math.max(9, Math.round(designSize * s)); }

    // Scoreboard: the team on the left of the drawn pitch is the one defending the left goal
    const L = view.flip ? 'blue' : 'yellow', R = view.flip ? 'yellow' : 'blue';
    const scoreBaseY = uiY(16);
    ctx.fillStyle = C[L];
    ctx.font = `bold ${uiFs(22)}px sans-serif`;
    ctx.textAlign = 'left';
    ctx.fillText(view.names[L], 20, scoreBaseY + uiFs(22));
    ctx.fillStyle = C.uiText;
    ctx.font = `bold ${uiFs(32)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(`${state.score[L]}  –  ${state.score[R]}`, W / 2, scoreBaseY + uiFs(16));
    ctx.fillStyle = C[R];
    ctx.font = `bold ${uiFs(22)}px sans-serif`;
    ctx.textAlign = 'right';
    ctx.fillText(view.names[R], W - 20, scoreBaseY + uiFs(22));

    // Minute counter
    ctx.fillStyle = C.uiText;
    ctx.font = `${uiFs(14)}px sans-serif`;
    ctx.textAlign = 'center';
    const minLabel = state.overtime ? `EXTRA TIME – Min ${state.turn.minute}` : `Minute ${Math.min(state.turn.minute, 25)} / 25`;
    ctx.fillText(minLabel, W / 2, scoreBaseY + uiFs(38));

    // Die
    if (state.turn.dieRoll) {
      const dieSize = Math.max(24, Math.round(42 * s));
      const dieX = W / 2 - dieSize / 2;
      const dieY = uiY(62);
      drawDieFace(ctx, dieX, dieY, dieSize, state.turn.dieRoll);
      if (!compact) {
        ctx.fillStyle = C.uiText;
        ctx.font = `${uiFs(13)}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText(`Pips left: ${state.turn.pipsLeft}`, W / 2, dieY + dieSize + Math.round(16 * s));
      }
    }

    // Message
    ctx.fillStyle = '#aad4ff';
    ctx.font = `${uiFs(15)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(uiState.message || '', W / 2, uiTop + uiH - 8);

    // Roll button
    if (uiState.showRollButton) {
      const bw = Math.round(120 * Math.max(0.75, s));
      const bh = Math.max(28, Math.round(36 * s));
      const bx = W / 2 - bw / 2;
      const by = uiY(64);
      ctx.fillStyle = '#3a7acc';
      roundRect(ctx, bx, by, bw, bh, 8);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = `bold ${uiFs(16)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText('Roll Die', W / 2, by + bh / 2 + Math.round(5 * s));
      uiState._rollButtonRect = {x: bx, y: by, w: bw, h: bh};
    } else {
      uiState._rollButtonRect = null;
    }
  }

  // ─── Exports ──────────────────────────────────────────────────────────────────

  window.Renderer = {
    computeLayout,
    setView,
    drawBoard,
    cellToPixel,
    pixelToCell,
    cellRect,
    layout: () => layout,
  };
})();
