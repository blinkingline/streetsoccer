// StreetSoccer – Game Logic & State Machine
(function () {
// Board: 10 cols (0-9) × 6 rows (0-5) inside lines.
// Outside rows: -1 (top) and 6 (bottom) are also playable.
// Goals on left (col -1) and right (col 10), spanning rows 2-3.
// Keeper spaces: (0,2),(0,3) for Yellow; (9,2),(9,3) for Blue.
// Penalty areas (4 squares): cols 0-1 rows 2-3 (left), cols 8-9 rows 2-3 (right).

const BOARD = {
  cols: 10,       // 0..9
  rows: 6,        // 0..5
  outsideRowMin: -1,
  outsideRowMax: 6,
  colMin: 0,
  colMax: 9,
  yellowGoalCol: -1,   // ball crosses to this col to score for yellow (attacking right)...
  blueGoalCol: 10,     // ...wait, yellow attacks RIGHT so scores at col 10; blue attacks LEFT scores at col -1
  yellowKeeperSpaces: [{col:0,row:2},{col:0,row:3}],  // yellow keeper defends left goal
  blueKeeperSpaces:  [{col:9,row:2},{col:9,row:3}],   // blue keeper defends right goal
  yellowPenaltyArea: {colMin:0,colMax:1,rowMin:2,rowMax:3},
  bluePenaltyArea:   {colMin:8,colMax:9,rowMin:2,rowMax:3},
  centerCol: 4.5,  // center line between col 4 and col 5
};

// Yellow attacks right (scores at col 10), defends left (goal at col -1).
// Blue attacks left (scores at col -1), defends right (goal at col 10).

function createInitialState(difficulty = 'easy') {
  return {
    difficulty,
    players: {
      yellow: [],
      blue: [],
    },
    ball: {col:4, row:2},   // ball in centre, no player on it
    turn: {
      coach: 'yellow',
      minute: 1,
      dieRoll: null,
      pipsLeft: 0,
      phase: 'setup_choose_first',
      movingPlayerId: null,
      playerStartPos: null,
      playerPath: [],
      ballTouchCount: 0,
      curveUsed: false,
      kickOrigin: null,
      kickDir: null,
      kickPipsLeft: 0,
      isKickoff: false,
    },
    setup: {
      yellowRoll: null,
      blueRoll: null,
      firstPlayer: null,
      currentPlayer: null,
      sequence: [],     // Array of {team, count}
      seqIndex: 0,
      placedThisStep: 0,
    },
    kickoff: {
      yellowRoll: null,
      blueRoll: null,
    },
    score: {yellow:0, blue:0},
    lastGoalScorer: null,
    overtime: false,
    history: [],  // for undo (optional)
  };
}

// ─── Utility ──────────────────────────────────────────────────────────────────

function getAllPlayers(state) {
  return [...state.players.yellow, ...state.players.blue];
}

function getPlayer(state, id) {
  return getAllPlayers(state).find(p => p.id === id);
}

function playerAt(state, col, row) {
  return getAllPlayers(state).find(p => p.col === col && p.row === row) || null;
}

function isOnBoard(col, row) {
  return col >= BOARD.colMin && col <= BOARD.colMax &&
         row >= BOARD.outsideRowMin && row <= BOARD.outsideRowMax;
}

function isInsideLines(col, row) {
  return col >= BOARD.colMin && col <= BOARD.colMax &&
         row >= 0 && row <= BOARD.rows - 1;
}

function isKeeperSpace(col, row, team) {
  const spaces = team === 'yellow' ? BOARD.yellowKeeperSpaces : BOARD.blueKeeperSpaces;
  return spaces.some(s => s.col === col && s.row === row);
}

function isInPenaltyArea(col, row, team) {
  const pa = team === 'yellow' ? BOARD.yellowPenaltyArea : BOARD.bluePenaltyArea;
  return col >= pa.colMin && col <= pa.colMax && row >= pa.rowMin && row <= pa.rowMax;
}

// The server swaps this for crypto randomness so a client can never choose its own dice.
let _random = Math.random;
function setRandom(fn) { _random = fn || Math.random; }
function rollDie() {
  return Math.floor(_random() * 6) + 1;
}

function posEq(a, b) {
  return a.col === b.col && a.row === b.row;
}

// ─── Movement Validation ─────────────────────────────────────────────────────

// Returns all cells reachable by the moving player (BFS on orthogonal moves).
// stopsAtBall: true means we MUST stop if we reach the ball.
// Returns map of { "col,row": { pipsUsed, path } }
function getReachableCells(state, playerId, pipsAvailable, skipAntiKilljoy = false) {
  const player = getPlayer(state, playerId);
  const startPos = {col: player.col, row: player.row};
  const ballPos = state.ball;
  const team = playerId.startsWith('y') ? 'yellow' : 'blue';

  // BFS
  const visited = new Map(); // key -> {pipsUsed, path}
  const queue = [{col: player.col, row: player.row, pipsUsed: 0, path: [{col: player.col, row: player.row}]}];
  visited.set(`${player.col},${player.row}`, {pipsUsed: 0, path: [{col: player.col, row: player.row}]});

  const result = new Map(); // reachable non-starting cells

  while (queue.length > 0) {
    const {col, row, pipsUsed, path} = queue.shift();
    const pipsRemaining = pipsAvailable - pipsUsed;

    if (pipsRemaining === 0) continue;

    for (const [dc, dr] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const nc = col + dc;
      const nr = row + dr;

      if (!isOnBoard(nc, nr)) continue;

      // Cannot pass through or land on any player
      const occupant = playerAt(state, nc, nr);
      if (occupant && occupant.id !== playerId) continue;

      // Cannot return to starting position
      if (nc === startPos.col && nr === startPos.row && path.length > 1) continue;

      const newPipsUsed = pipsUsed + 1;
      const key = `${nc},${nr}`;
      const existing = visited.get(key);
      if (existing && existing.pipsUsed <= newPipsUsed) continue;

      // Anti-kill-joy: only a goalie may END on any keeper space (when ball is not there).
      // Outfield players may pass through own keeper spaces but cannot stop on any.
      const isAnyKeeperSpace = isKeeperSpace(nc, nr, 'yellow') || isKeeperSpace(nc, nr, 'blue');
      const isGoalie = player.isGoalie;
      let canStop = !(isAnyKeeperSpace && !isGoalie);

      // Max 1 outfielder in own penalty area: block if destination is own penalty area
      // and another outfielder from this team is already there.
      let penaltyAreaBlocked = false;
      if (!isGoalie && isInPenaltyArea(nc, nr, team)) {
        const othersInPenalty = state.players[team].filter(p =>
          p.id !== playerId && !p.isGoalie && isInPenaltyArea(p.col, p.row, team)
        ).length;
        if (othersInPenalty >= 1) penaltyAreaBlocked = true;
      }
      if (penaltyAreaBlocked) canStop = false;

      const newPath = [...path, {col: nc, row: nr}];
      visited.set(key, {pipsUsed: newPipsUsed, path: newPath});

      if (nc === ballPos.col && nr === ballPos.row) {
        // Player stops at ball; remaining pips go to the kick.
        // Non-goalies may stop on a keeper space if the ball is there — they are
        // displaced off it automatically after playing the ball (see applyBallMove).
        // Only the penalty area limit blocks reaching the ball here; the keeper space
        // restriction does not apply when the ball is on that space.
        if (!penaltyAreaBlocked) {
          const pipsLeftAfterReach = pipsAvailable - newPipsUsed;
          result.set(key, {pipsUsed: newPipsUsed, pipsLeft: pipsLeftAfterReach, path: newPath, reachesBall: true});
        }
        // Don't continue BFS past the ball
        continue;
      }

      // Non-ball cell: player must use ALL pips (rules require full movement unless hitting ball).
      // Only add to result when exactly pipsAvailable pips are spent.

      if (canStop && newPipsUsed === pipsAvailable) {
        result.set(key, {pipsUsed: newPipsUsed, pipsLeft: 0, path: newPath, reachesBall: false});
      }

      // Continue BFS regardless of whether we can stop here
      if (newPipsUsed < pipsAvailable) {
        queue.push({col: nc, row: nr, pipsUsed: newPipsUsed, path: newPath});
      }
    }
  }

  // Anti-killjoy: remove any destination that would enclose the ball or cut off
  // the opponent's path to it.
  if (!skipAntiKilljoy) {
    for (const [key] of [...result]) {
      const [nc, nr] = key.split(',').map(Number);
      if (wouldViolateAntiKilljoy(state, team, playerId, nc, nr)) {
        result.delete(key);
      }
    }
  }

  return result;
}

// ─── Ball Trajectory ─────────────────────────────────────────────────────────

// 8 directions as (dc, dr)
const DIRECTIONS = [
  [1,0],[-1,0],[0,1],[0,-1],   // cardinal
  [1,1],[1,-1],[-1,1],[-1,-1], // diagonal
];

// Returns the direction vector between two adjacent cells, or null if not adjacent/diagonal
function getDirection(fromCol, fromRow, toCol, toRow) {
  const dc = toCol - fromCol;
  const dr = toRow - fromRow;
  if (Math.abs(dc) > 1 || Math.abs(dr) > 1) return null;
  if (dc === 0 && dr === 0) return null;
  return [dc, dr];
}

// Checks if two directions differ by exactly 45 degrees
function is45DegreeTurn(dir1, dir2) {
  const [dc1, dr1] = dir1;
  const [dc2, dr2] = dir2;
  // Angle difference: use dot product and cross product
  // For unit-ish 8-direction vectors:
  // 45 deg turn: one component changes by 1 in a perpendicular-ish way
  // Enumerate: straight→diagonal or diagonal→straight
  const isStraight = (d) => d[0] === 0 || d[1] === 0;
  const isDiag = (d) => d[0] !== 0 && d[1] !== 0;
  if (isStraight(dir1) && !isDiag(dir2)) return false;
  if (isDiag(dir1) && !isStraight(dir2)) return false;
  // Check the turn is 45° (not 90° or 180°)
  // The "keeping" component: one of the two components must remain the same sign
  // e.g. [1,0] → [1,1] is 45°; [1,0] → [0,1] is 90° (not allowed)
  // e.g. [1,1] → [1,0] is 45°; [1,1] → [0,1] is 45°
  if (isStraight(dir1) && isDiag(dir2)) {
    return (dc1 === dc2 || dr1 === dr2) && (dc2 !== 0 && dr2 !== 0);
  }
  if (isDiag(dir1) && isStraight(dir2)) {
    return (dc1 === dc2 || dr1 === dr2);
  }
  return false;
}

// Enumerates all valid ball trajectory endpoints from a starting position.
// Returns array of trajectory objects:
//   { cells: [{col,row},...], endsAtGoal: bool, goalTeam: 'yellow'|'blue'|null }
// pipsForBall: how many spaces the ball travels total
// opponentTeam: whose players block the ball
// ownTeam: whose players the ball can pass through (chaining)
function getBallTrajectories(state, fromCol, fromRow, pipsForBall, ownTeam, curveAlreadyUsed) {
  const opponent = ownTeam === 'yellow' ? 'blue' : 'yellow';
  const opponentPlayers = state.players[opponent];
  const ownPlayers = state.players[ownTeam];
  const trajectories = [];

  function trace(col, row, dir, pipsLeft, curveUsed, cells) {
    if (pipsLeft === 0) {
      trajectories.push({
        cells: [...cells],
        endsAtGoal: false,
        goalTeam: null,
        chainPlayer: null,
      });
      return;
    }

    const [dc, dr] = dir;
    const nc = col + dc;
    const nr = row + dr;

    // Check if ball crosses goal line.
    // The CURRENT cell (col, row) is the last space before the ball exits —
    // it must be a keeper space for the goal to count.
    if (nc < BOARD.colMin) {
      // Cannot score directly from kickoff
      if (state.turn.isKickoff) return;
      // Crossed left boundary — blue scores if last cell was yellow's keeper space
      const isKeeper = BOARD.yellowKeeperSpaces.some(s => s.col === col && s.row === row);
      if (isKeeper) {
        trajectories.push({cells: [...cells, {col: nc, row: nr}], endsAtGoal: true, goalTeam: 'blue', chainPlayer: null});
      }
      return;
    }
    if (nc > BOARD.colMax) {
      // Cannot score directly from kickoff
      if (state.turn.isKickoff) return;
      // Crossed right boundary — yellow scores if last cell was blue's keeper space
      const isKeeper = BOARD.blueKeeperSpaces.some(s => s.col === col && s.row === row);
      if (isKeeper) {
        trajectories.push({cells: [...cells, {col: nc, row: nr}], endsAtGoal: true, goalTeam: 'yellow', chainPlayer: null});
      }
      return;
    }
    if (nr < 0 || nr > BOARD.rows - 1) {
      // Out of bounds vertically — ball cannot roll outside the field lines
      return;
    }

    // Check opponent blocking
    const blockedByOpponent = opponentPlayers.some(p => p.col === nc && p.row === nr);
    if (blockedByOpponent) return;

    // Check own player (chain)
    const chainPlayer = ownPlayers.find(p => p.col === nc && p.row === nr);
    if (chainPlayer) {
      // Ball passes through/to own player — this segment ends; a new kick starts
      trajectories.push({
        cells: [...cells, {col:nc, row:nr}],
        endsAtGoal: false,
        goalTeam: null,
        chainPlayer: chainPlayer.id,
        pipsLeftForChain: pipsLeft - 1,
      });
      return;
    }

    const newCells = [...cells, {col:nc, row:nr}];

    // Continue straight
    trace(nc, nr, dir, pipsLeft - 1, curveUsed, newCells);

    // Try curve (once, 45 degrees)
    if (!curveUsed) {
      for (const newDir of DIRECTIONS) {
        if (newDir[0] === dc && newDir[1] === dr) continue; // same dir
        if (is45DegreeTurn(dir, newDir)) {
          trace(nc, nr, newDir, pipsLeft - 1, true, newCells);
        }
      }
    }
  }

  // Try all 8 starting directions
  for (const dir of DIRECTIONS) {
    trace(fromCol, fromRow, dir, pipsForBall, curveAlreadyUsed, []);
  }

  return trajectories;
}

// ─── Anti-kill-joy: Enclosure Check ──────────────────────────────────────────

// Returns true if moving `movedPlayerId` to (newCol, newRow) would violate either
// anti-killjoy rule:
//   1. The ball must be accessible from >= 3 of the field's borderlines (no enclosure).
//   2. The opponent must still have at least one player with a path to the ball.
//
// Flood-fills from the ball through cells not occupied by the moving team (at their
// post-move positions). If the moving player ends up ON the ball they are excluded
// from the blocked set (they are WITH the ball, not forming a wall around it).
function wouldViolateAntiKilljoy(state, movingTeam, movedPlayerId, newCol, newRow) {
  const opponentTeam = movingTeam === 'yellow' ? 'blue' : 'yellow';
  const opponentPlayers = state.players[opponentTeam];
  const ballPos = state.ball;
  const atBall = newCol === ballPos.col && newRow === ballPos.row;

  // Build blocked set: own-team at post-move positions, minus the mover if they're at ball
  const blocked = new Set();
  for (const p of state.players[movingTeam]) {
    const pc = p.id === movedPlayerId ? newCol : p.col;
    const pr = p.id === movedPlayerId ? newRow : p.row;
    if (atBall && p.id === movedPlayerId) continue; // at ball — not a wall
    blocked.add(`${pc},${pr}`);
  }

  // Flood-fill from ball
  const visited = new Set();
  const queue = [{col: ballPos.col, row: ballPos.row}];
  visited.add(`${ballPos.col},${ballPos.row}`);
  const borders = new Set();

  while (queue.length > 0) {
    const {col, row} = queue.shift();
    if (col === BOARD.colMin) borders.add('left');
    if (col === BOARD.colMax) borders.add('right');
    if (row === 0) borders.add('top');
    if (row === BOARD.rows - 1) borders.add('bottom');

    for (const [dc, dr] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const nc = col + dc;
      const nr = row + dr;
      if (!isInsideLines(nc, nr)) continue;
      const key = `${nc},${nr}`;
      if (visited.has(key) || blocked.has(key)) continue;
      visited.add(key);
      queue.push({col: nc, row: nr});
    }
  }

  // Rule 1: ball reachable from >= 3 borders
  if (borders.size < 3) return true;

  // Rule 2: opponent has at least one player with a path to the ball
  if (!opponentPlayers.some(p => visited.has(`${p.col},${p.row}`))) return true;

  return false;
}

// Kept for backward compatibility
function wouldEnclose(state, movingTeam) {
  // Check against current positions (no player move pending)
  const anyId = state.players[movingTeam][0]?.id;
  if (!anyId) return false;
  const p = state.players[movingTeam][0];
  return wouldViolateAntiKilljoy(state, movingTeam, '__none__', -99, -99);
}

// ─── Penalty Area Enforcement ─────────────────────────────────────────────────

function countOutfieldersInPenaltyArea(state, team) {
  return state.players[team].filter(p => !p.isGoalie && isInPenaltyArea(p.col, p.row, team)).length;
}

// ─── State Transitions ────────────────────────────────────────────────────────

function startGame(difficulty = 'easy') {
  const state = createInitialState(difficulty);
  return state;
}

function applySetupRoll(state, yellowRoll, blueRoll) {
  const s = deepClone(state);
  s.setup.yellowRoll = yellowRoll;
  s.setup.blueRoll = blueRoll;
  if (yellowRoll > blueRoll) {
    s.setup.firstPlayer = 'yellow';
  } else if (blueRoll > yellowRoll) {
    s.setup.firstPlayer = 'blue';
  } else {
    return s; // tie, roll again
  }
  
  const p1 = s.setup.firstPlayer;
  const p2 = p1 === 'yellow' ? 'blue' : 'yellow';
  
  s.setup.sequence = [
    {team: p1, count: 1},
    {team: p2, count: 2},
    {team: p1, count: 2},
    {team: p2, count: 2},
    {team: p1, count: 2},
    {team: p2, count: 1}
  ];
  s.setup.seqIndex = 0;
  s.setup.placedThisStep = 0;
  s.setup.currentPlayer = s.setup.sequence[0].team;
  s.turn.phase = 'setup_place';
  return s;
}

function isValidPlacement(state, team, col, row) {
  // 1. Is it on the board? (restrict to 0..5, 0..9)
  if (col < 0 || col > 9 || row < 0 || row > 5) return false;
  
  // 2. Is it occupied?
  if (playerAt(state, col, row)) return false;

  // Evaluate subsets
  const isYellow = team === 'yellow';
  
  const keeperSpaces = isYellow ? BOARD.yellowKeeperSpaces : BOARD.blueKeeperSpaces;
  const isC1 = keeperSpaces.some(s => s.col === col && s.row === row);

  // Cannot place any player at the opponent's keeper spaces
  const oppKeeperSpaces = isYellow ? BOARD.blueKeeperSpaces : BOARD.yellowKeeperSpaces;
  if (oppKeeperSpaces.some(s => s.col === col && s.row === row)) return false;

  const ownCenter = isYellow ? [{col:4,row:2}, {col:4,row:3}] : [{col:5,row:2}, {col:5,row:3}];
  const isC2 = ownCenter.some(s => s.col === col && s.row === row);

  const oppCenter = isYellow ? [{col:5,row:2}, {col:5,row:3}] : [{col:4,row:2}, {col:4,row:3}];
  if (oppCenter.some(s => s.col === col && s.row === row)) return false; // Rule: no opponent center
  
  const ownHalfCols = isYellow ? [0,1,2,3,4] : [5,6,7,8,9];
  const oppHalfCols = isYellow ? [5,6,7,8,9] : [0,1,2,3,4];
  
  const isOwnHalf = ownHalfCols.includes(col);
  const isOppHalf = oppHalfCols.includes(col);
  
  const isC3 = isOwnHalf && !isC1 && !isC2;
  const isC4 = isOppHalf;

  const placed = state.players[team];
  const hasGoaliePlaced = placed.some(p => p.isGoalie);
  
  if (isC1 && hasGoaliePlaced) return false; // Already have a goalie!

  // Max 1 outfielder in own penalty area during setup
  if (!isC1 && isInPenaltyArea(col, row, team)) {
    const outfieldersInPenalty = placed.filter(p => !p.isGoalie && isInPenaltyArea(p.col, p.row, team)).length;
    if (outfieldersInPenalty >= 1) return false;
  }

  // Check what conditions are satisfied by existing players
  let hasC1 = hasGoaliePlaced || isC1;
  let hasC2 = placed.some(p => ownCenter.some(s => s.col === p.col && s.row === p.row)) || isC2;
  
  let hasC3 = placed.some(p => ownHalfCols.includes(p.col) && !keeperSpaces.some(s => s.col === p.col && s.row === p.row) && !ownCenter.some(s => s.col === p.col && s.row === p.row)) || isC3;
  
  let hasC4 = placed.some(p => oppHalfCols.includes(p.col)) || isC4;
  
  let missing = 0;
  if (!hasC1) missing++;
  if (!hasC2) missing++;
  if (!hasC3) missing++;
  if (!hasC4) missing++;
  
  const unplacedAfter = 4 - placed.length; // 5 total, we are placing 1 now
  if (unplacedAfter < missing) return false;
  
  return true;
}

function applySetupPlace(state, col, row) {
  const s = deepClone(state);
  const team = s.setup.currentPlayer;
  
  if (!isValidPlacement(s, team, col, row)) return null;
  
  const keeperSpaces = team === 'yellow' ? BOARD.yellowKeeperSpaces : BOARD.blueKeeperSpaces;
  const isGoalie = keeperSpaces.some(space => space.col === col && space.row === row);
  
  const id = team[0] + s.players[team].length; // y0, y1, b0, etc
  s.players[team].push({ id, col, row, isGoalie });
  
  s.setup.placedThisStep++;
  const stepDef = s.setup.sequence[s.setup.seqIndex];
  
  if (s.setup.placedThisStep >= stepDef.count) {
    s.setup.seqIndex++;
    s.setup.placedThisStep = 0;
    if (s.setup.seqIndex < s.setup.sequence.length) {
      s.setup.currentPlayer = s.setup.sequence[s.setup.seqIndex].team;
    } else {
      // Setup complete!
      s.turn.phase = 'kickoff_roll';
    }
  }
  return s;
}

function applyKickoffRoll(state, yellowRoll, blueRoll) {
  const s = deepClone(state);
  s.kickoff.yellowRoll = yellowRoll;
  s.kickoff.blueRoll = blueRoll;
  if (yellowRoll === blueRoll) return s; // re-roll
  
  const kickoffCoach = yellowRoll > blueRoll ? 'yellow' : 'blue';
  const pips = Math.abs(yellowRoll - blueRoll);
  
  // Find kicker in center circle
  const ownCenter = kickoffCoach === 'yellow' ? [{col:4,row:2}, {col:4,row:3}] : [{col:5,row:2}, {col:5,row:3}];
  const kicker = s.players[kickoffCoach].find(p => ownCenter.some(c => c.col === p.col && c.row === p.row));
  
  if (kicker) {
    s.ball = { col: kicker.col, row: kicker.row };
    s.turn.movingPlayerId = kicker.id;
  }
  
  s.turn.coach = kickoffCoach;
  s.turn.dieRoll = pips;
  s.turn.pipsLeft = pips;
  s.turn.phase = 'kick_ball';
  s.turn.isKickoff = true;
  s.turn.kickPipsLeft = pips;
  s.turn.kickOrigin = {...s.ball};
  s.turn.curveUsed = false;
  s.turn.ballTouchCount = 0;
  
  return s;
}

function applyPlayerMove(state, playerId, targetCol, targetRow) {
  // Move the selected player to the target cell.
  // Returns {newState, reachedBall, pipsUsed}
  const s = deepClone(state);
  const player = getPlayer(s, playerId);
  const team = playerId.startsWith('y') ? 'yellow' : 'blue';

  const reachable = getReachableCells(s, playerId, s.turn.pipsLeft);
  const key = `${targetCol},${targetRow}`;
  const move = reachable.get(key);
  if (!move) return null;

  player.col = targetCol;
  player.row = targetRow;
  s.turn.movingPlayerId = playerId;
  s.turn.playerPath = move.path;

  if (move.reachesBall) {
    s.turn.pipsLeft = move.pipsLeft;
    s.turn.phase = 'kick_ball';
    s.turn.kickPipsLeft = move.pipsLeft + 1;
    s.turn.kickOrigin = {col: targetCol, row: targetRow};
    s.turn.curveUsed = false;
    s.turn.ballTouchCount = 0;
      } else {
    s.turn.pipsLeft = move.pipsLeft;
    if (s.turn.pipsLeft === 0) {
      s.turn.phase = 'end_turn';
    }
  }

  return s;
}

// If a non-goalie kicks from a keeper space, displace them off it:
// 1. One space toward the opposite goal (horizontal)
// 2. (fallback) One space toward nearest sideline (vertical)
// 3. (fallback) Two spaces toward the other sideline (vertical)
function displaceFromKeeperSpace(s, player) {
  const onYellowKeeper = BOARD.yellowKeeperSpaces.some(sp => sp.col === player.col && sp.row === player.row);
  // Direction toward opposite goal: yellow keeper spaces (col 0) → right; blue (col 9) → left
  const dc1 = onYellowKeeper ? 1 : -1;
  // Nearest sideline: row 2 is closer to row 0 (dr=-1); row 3 is closer to row 5 (dr=+1)
  const dr2 = player.row === 2 ? -1 : 1;
  // Other sideline, 2 spaces: row 2 → dr=+2; row 3 → dr=-2
  const dr3 = player.row === 2 ? 2 : -2;

  const candidates = [
    {col: player.col + dc1, row: player.row},
    {col: player.col,       row: player.row + dr2},
    {col: player.col,       row: player.row + dr3},
  ];

  const playerTeam = player.id.startsWith('y') ? 'yellow' : 'blue';
  for (const {col, row} of candidates) {
    if (!isOnBoard(col, row)) continue;
    if (playerAt(s, col, row)) continue;
    // Don't displace into own penalty area if another outfielder is already there
    if (!player.isGoalie && isInPenaltyArea(col, row, playerTeam)) {
      const othersInPenalty = s.players[playerTeam].filter(
        p => p.id !== player.id && !p.isGoalie && isInPenaltyArea(p.col, p.row, playerTeam)
      ).length;
      if (othersInPenalty >= 1) continue;
    }
    player.col = col;
    player.row = row;
    return;
  }
  // All options blocked — leave in place (extremely rare edge case)
}

function applyBallMove(state, trajectory) {
  // Apply the chosen ball trajectory.
  const s = deepClone(state);
  const team = s.turn.coach;

  if (trajectory.endsAtGoal) {
    const goalForTeam = trajectory.goalTeam;
    s.score[goalForTeam]++;
    s.lastGoalScorer = goalForTeam;
    // Ball ends at the cell just before the goal line (since the last cell is inside the goal)
    const lastCell = trajectory.cells.length >= 2 ? trajectory.cells[trajectory.cells.length - 2] : s.turn.kickOrigin;
    s.ball = {col: lastCell.col, row: lastCell.row};
    // Displace non-goalie who kicked from a keeper space (even on a goal)
    const kickerPos = s.turn.kickOrigin;
    const kicker = getAllPlayers(s).find(p => p.col === kickerPos.col && p.row === kickerPos.row);
    if (kicker && !kicker.isGoalie) {
      const onKeeper = isKeeperSpace(kickerPos.col, kickerPos.row, 'yellow') ||
                       isKeeperSpace(kickerPos.col, kickerPos.row, 'blue');
      if (onKeeper) displaceFromKeeperSpace(s, kicker);
    }
    // In overtime, scoring ends the game immediately (sudden death)
    if (s.overtime) {
      s.turn.phase = 'end';
    } else {
      s.turn.phase = 'post_goal';
    }
    return s;
  }

  const lastCell = trajectory.cells.length > 0 ? trajectory.cells[trajectory.cells.length - 1] : s.turn.kickOrigin;
  s.ball = {col: lastCell.col, row: lastCell.row};

  // Displace any non-goalie who kicked from a keeper space
  const kickerPos = s.turn.kickOrigin;
  const kicker = getAllPlayers(s).find(p => p.col === kickerPos.col && p.row === kickerPos.row);
  if (kicker && !kicker.isGoalie) {
    const onKeeper = isKeeperSpace(kickerPos.col, kickerPos.row, 'yellow') ||
                     isKeeperSpace(kickerPos.col, kickerPos.row, 'blue');
    if (onKeeper) displaceFromKeeperSpace(s, kicker);
  }

  if (trajectory.chainPlayer) {
    // Ball reached an own player — continue kick from here
    const chainPips = trajectory.pipsLeftForChain;
    s.turn.kickPipsLeft = chainPips + 1;
    s.turn.ballTouchCount++;
    s.turn.curveUsed = false;  // reset curve for next segment
    s.turn.kickOrigin = {col: lastCell.col, row: lastCell.row};
    s.turn.isKickoff = false;  // kickoff restriction lifts once the ball is chained
    s.turn.phase = 'kick_ball';
  } else {
    // Ball stops here, turn ends
        s.turn.phase = 'end_turn';
  }

  return s;
}

function endTurn(state) {
  const s = deepClone(state);
  const prevCoach = s.turn.coach;

  // Rolling history of blue player moves for AI oscillation prevention (last 6 turns)
  if (prevCoach === 'blue' && s.turn.movingPlayerId && s.turn.playerStartPos) {
    const entry = {
      playerId: s.turn.movingPlayerId,
      fromCol: s.turn.playerStartPos.col,
      fromRow: s.turn.playerStartPos.row,
    };
    s.recentBlueMoves = [...(s.recentBlueMoves || []).slice(-5), entry];
  }
  const nextCoach = prevCoach === 'yellow' ? 'blue' : 'yellow';

  // Advance minute counter after each coach's turn. Minute is displayed as 1-25.
  // We increment after BLUE finishes (so both coaches have played that minute).
  if (prevCoach === 'blue') {
    s.turn.minute++;
  }

  // Check for end of game (minute incremented to 26 means 25 full rounds done)
  const maxMinutes = s.overtime ? 35 : 25;  // overtime adds 10 extra minutes
  if (s.turn.minute > maxMinutes) {
    if (s.overtime) {
      // Sudden death didn't trigger — last goal scorer wins (or draw if no goals)
      s.turn.phase = 'end';
      return s;
    }
    if (s.score.yellow === s.score.blue) {
      // Enter overtime: continue for up to 10 more minutes
      s.overtime = true;
      s.turn.minute = 26;  // start overtime minute display
    } else {
      s.turn.phase = 'end';
      return s;
    }
  }

  s.turn.coach = nextCoach;
  s.turn.phase = 'roll';
  s.turn.dieRoll = null;
  s.turn.pipsLeft = 0;
  s.turn.movingPlayerId = null;
  s.turn.playerStartPos = null;
  s.turn.playerPath = [];
  s.turn.isKickoff = false;
  return s;
}

function applyDieRoll(state) {
  const s = deepClone(state);
  s.turn.dieRoll = rollDie();
  s.turn.pipsLeft = s.turn.dieRoll;
  s.turn.phase = 'select_player';
  return s;
}

function applyPostGoalKickIn(state, keeperCol, keeperRow) {
  // The defeated team's goalie kicks the ball back in.
  const s = deepClone(state);
  const concedingTeam = s.turn.coach === 'yellow' ? 'blue' : 'yellow';
  // (The team that CONCEDED places their goalie and kicks in)
  // Wait — re-reading rules: "The defeated coach places his goalie..."
  // "defeated" = the one who conceded. That team's goalie brings ball in.
  const goalie = s.players[concedingTeam].find(p => p.isGoalie);

  // Validate keeper space belongs to conceding team
  const validSpaces = concedingTeam === 'yellow' ? BOARD.yellowKeeperSpaces : BOARD.blueKeeperSpaces;
  if (!validSpaces.some(sp => sp.col === keeperCol && sp.row === keeperRow)) return null;
  // If an opponent is blocking the keeper space, nudge them to the nearest free cell
  const occ = playerAt(s, keeperCol, keeperRow);
  if (occ && occ.id !== goalie.id) {
    const dirs = [[0,1],[0,-1],[1,0],[-1,0],[1,1],[1,-1],[-1,1],[-1,-1]];
    const moved = dirs.some(([dc, dr]) => {
      const nc = keeperCol + dc, nr = keeperRow + dr;
      if (!isOnBoard(nc, nr) || playerAt(s, nc, nr)) return false;
      occ.col = nc; occ.row = nr;
      return true;
    });
    if (!moved) return null; // completely boxed in — shouldn't happen
  }

  goalie.col = keeperCol;
  goalie.row = keeperRow;
  s.ball = {col: keeperCol, row: keeperRow};

  // Roll die (reroll 1s)
  let die = rollDie();
  while (die === 1) die = rollDie();

  s.turn.coach = concedingTeam;
  s.turn.dieRoll = die;
  s.turn.pipsLeft = die;
  s.turn.kickPipsLeft = die;
  s.turn.kickOrigin = {col: keeperCol, row: keeperRow};
  s.turn.curveUsed = false;
  s.turn.ballTouchCount = 0;
    s.turn.phase = 'kick_ball';
  s.turn.isKickoff = false;
  return s;
}

// ─── Winner ───────────────────────────────────────────────────────────────────

// 'yellow' | 'blue' | null (no goals at all). Level after 25 minutes: the last goal decides.
function winnerOf(state) {
  const { score, lastGoalScorer } = state;
  if (score.yellow > score.blue) return 'yellow';
  if (score.blue > score.yellow) return 'blue';
  return lastGoalScorer || null;
}

// ─── Who has to act ───────────────────────────────────────────────────────────

// The teams that can make a move right now (both while the dice decide who starts; none when it is over).
function whoActs(state) {
  const { phase, coach } = state.turn;
  switch (phase) {
    case 'setup_choose_first':
    case 'kickoff_roll': return ['yellow', 'blue'];
    case 'setup_place': return [state.setup.currentPlayer];
    case 'post_goal': return [coach === 'yellow' ? 'blue' : 'yellow'];
    case 'end': return [];
    default: return [coach];
  }
}

// ─── One move from one coach ──────────────────────────────────────────────────

// The whole game as a list of actions, shared by the browser (against the computer) and the server (between two people):
//   {t:'roll'}                       roll for first placement / kickoff / your turn
//   {t:'place', col, row}            place a player during setup
//   {t:'move', id, col, row}         move one of your players (id like 'y2')
//   {t:'kick', col, row}             kick: where the ball ends up
//   {t:'keeper', col, row}           after conceding: where your goalie stands
// Returns the new state, or null when the action is not allowed right now. Never changes `state`.
function applyAction(state, team, a) {
  if (!a || typeof a !== 'object' || (team !== 'yellow' && team !== 'blue')) return null;
  const int = (n) => Number.isInteger(n);
  const { phase, coach } = state.turn;
  if (!whoActs(state).includes(team)) return null;
  let s = null;

  if (a.t === 'roll') {
    if (phase === 'setup_choose_first') {
      s = state;
      for (let i = 0; i < 100 && s.turn.phase === 'setup_choose_first'; i++) s = applySetupRoll(s, rollDie(), rollDie());
    } else if (phase === 'kickoff_roll') {
      s = state;
      for (let i = 0; i < 100 && s.turn.phase === 'kickoff_roll'; i++) s = applyKickoffRoll(s, rollDie(), rollDie());
    } else if (phase === 'roll' && coach === team) s = applyDieRoll(state);
  } else if (a.t === 'place') {
    if (phase === 'setup_place' && int(a.col) && int(a.row)) s = applySetupPlace(state, a.col, a.row);
  } else if (a.t === 'move') {
    if ((phase === 'select_player' || phase === 'move_player') && coach === team && typeof a.id === 'string' && int(a.col) && int(a.row)) {
      const p = getPlayer(state, a.id);
      if (p && a.id[0] === team[0]) {
        s = applyPlayerMove(state, a.id, a.col, a.row);
        if (s && !s.turn.playerStartPos) s.turn.playerStartPos = { col: p.col, row: p.row };
      }
    }
  } else if (a.t === 'kick') {
    if (phase === 'kick_ball' && coach === team && int(a.col) && int(a.row)) {
      const trajs = getBallTrajectories(state, state.ball.col, state.ball.row, state.turn.kickPipsLeft, team, state.turn.curveUsed);
      const t = trajs.find((x) => x.cells.length && x.cells[x.cells.length - 1].col === a.col && x.cells[x.cells.length - 1].row === a.row);
      if (t) s = applyBallMove(state, t);
    }
  } else if (a.t === 'keeper') {
    if (phase === 'post_goal' && int(a.col) && int(a.row)) s = applyPostGoalKickIn(state, a.col, a.row);
  }

  if (!s) return null;
  if (s.turn.phase === 'end_turn') s = endTurn(s);
  // Boxed in: with a die rolled and no player able to move, the turn is simply lost (otherwise the game could never go on).
  if (s.turn.phase === 'select_player' && !canAnyoneMove(s)) s = endTurn(s);
  return s;
}

function canAnyoneMove(s) {
  const team = s.turn.coach;
  return s.players[team].some((p) => getReachableCells(s, p.id, s.turn.pipsLeft).size > 0);
}

// ─── Deep Clone ───────────────────────────────────────────────────────────────

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

// ─── Exports ──────────────────────────────────────────────────────────────────

const Game = {
  BOARD,
  DIRECTIONS,
  createInitialState,
  startGame,
  applySetupRoll,
  isValidPlacement,
  applySetupPlace,
  applyKickoffRoll,
  rollDie,
  getAllPlayers,
  getPlayer,
  playerAt,
  isOnBoard,
  isInsideLines,
  isKeeperSpace,
  isInPenaltyArea,
  posEq,
  getReachableCells,
  getBallTrajectories,
  is45DegreeTurn,
  wouldEnclose,
  wouldViolateAntiKilljoy,
  countOutfieldersInPenaltyArea,
  applyPlayerMove,
  applyBallMove,
  applyDieRoll,
  endTurn,
  applyPostGoalKickIn,
  deepClone,
  setRandom,
  winnerOf,
  applyAction,
  whoActs,
};
if (typeof window !== 'undefined') window.Game = Game;
if (typeof module !== 'undefined' && module.exports) module.exports = Game;
})();
