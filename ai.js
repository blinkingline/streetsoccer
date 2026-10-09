// StreetSoccer – AI Opponent (Blue)
// 1-ply heuristic search. Blue attacks left (scores at col -1).

(function() {
  const AI_DELAY_MS = 400; // ms between animated steps

  // ─── Evaluation ──────────────────────────────────────────────────────────────

  function evaluateEasy(state) {
    const { BOARD, isKeeperSpace, countOutfieldersInPenaltyArea } = window.Game;

    if (state.turn.phase === 'end') {
      if (state.score.blue > state.score.yellow) return Infinity;
      if (state.score.yellow > state.score.blue) return -Infinity;
      return 0;
    }
    // post_goal: a goal was just scored — treat the score lead as decisive rather
    // than falling through to positional heuristics (which could make a Yellow goal
    // look "not that bad" when the board already has a negative baseline score).
    if (state.turn.phase === 'post_goal') {
      const d = state.score.blue - state.score.yellow;
      return d > 0 ? 8000 : (d < 0 ? -8000 : 0);
    }

    let score = 0;

    // Score difference
    score += (state.score.blue - state.score.yellow) * 1000;
    
    // Penalty to prevent AI from getting stuck in infinite passing loops back and forth
    score -= state.turn.ballTouchCount * 15;

    // Ball proximity to yellow goal (col -1, left side) — blue attacks left
    const ballDistToYellowGoal = state.ball.col; // lower is closer to col 0/goal
    score -= ballDistToYellowGoal * 20;

    // Blue player pressure near ball
    const bluePlayers = state.players.blue;
    const yellowPlayers = state.players.yellow;
    for (const p of bluePlayers) {
      const dist = Math.abs(p.col - state.ball.col) + Math.abs(p.row - state.ball.row);
      if (dist <= 3) score += (4 - dist) * 2;
    }

    // Penalty: blue goal (right side) exposed — lighter when attacking
    const blueGoalie = bluePlayers.find(p => p.isGoalie);
    const distGoalieToGoal = Math.abs(blueGoalie.col - 9) + Math.abs(blueGoalie.row - 2.5);
    const goalieWeight = state.ball.col <= 4 ? 1 : 3;
    score -= distGoalieToGoal * goalieWeight;

    // Bonus: ball in opponent's (yellow's) half
    if (state.ball.col <= 4) score += 40;

    return score;
  }

  function evaluateDifficult(state) {
    const { BOARD, isKeeperSpace, countOutfieldersInPenaltyArea } = window.Game;

    if (state.turn.phase === 'end') {
      if (state.score.blue > state.score.yellow) return Infinity;
      if (state.score.yellow > state.score.blue) return -Infinity;
      return 0;
    }
    if (state.turn.phase === 'post_goal') {
      const d = state.score.blue - state.score.yellow;
      return d > 0 ? 8000 : (d < 0 ? -8000 : 0);
    }

    let score = 0;

    // Score difference
    score += (state.score.blue - state.score.yellow) * 1000;
    
    // Penalty to prevent AI from getting stuck in infinite passing loops back and forth
    score -= state.turn.ballTouchCount * 15;

    // Ball proximity to yellow goal (col -1, left side) — blue attacks left
    const ballDistToYellowGoal = state.ball.col;
    score -= ballDistToYellowGoal * 20;

    // Blue player pressure near ball
    const bluePlayers = state.players.blue;
    const yellowPlayers = state.players.yellow;
    for (const p of bluePlayers) {
      if (p.isGoalie) continue;
      const dist = Math.abs(p.col - state.ball.col) + Math.abs(p.row - state.ball.row);
      if (dist <= 3) score += (4 - dist) * 3; // Hard AI values ball pressure more
    }

    // Goal Defense: Check if blue goal is exposed — lighter when attacking
    const blueGoalie = bluePlayers.find(p => p.isGoalie);
    const distGoalieToGoal = Math.abs(blueGoalie.col - 9) + Math.abs(blueGoalie.row - 2.5);
    const goalieWeight = state.ball.col <= 4 ? 1 : 5;
    score -= distGoalieToGoal * goalieWeight;

    // Threat Assessment: Penalize leaving the ball adjacent to a yellow player
    for (const yp of yellowPlayers) {
      const distToBall = Math.abs(yp.col - state.ball.col) + Math.abs(yp.row - state.ball.row);
      if (distToBall === 0) {
        score -= 100; // Yellow has the ball!
      } else if (distToBall === 1) {
        score -= 40; // Yellow is directly adjacent to the ball, highly threatening!
      } else if (distToBall === 2) {
        score -= 10; // Yellow is nearby
      }
    }

    // Blocking lanes: Reward defenders in the penalty area or near it
    // Blue defends col 10 (right side), penalty area is cols 8-9.
    for (const bp of bluePlayers) {
      if (!bp.isGoalie && bp.col >= 6 && bp.col <= 8 && bp.row >= 1 && bp.row <= 4) {
        score += 15; // Reward defenders hanging back near our own goal
      }
    }

    // Bonus: ball in opponent's (yellow's) half
    if (state.ball.col <= 4) score += 40;

    return score;
  }

  function evaluateExpert(state) {
    const { getBallTrajectories } = window.Game;

    if (state.turn.phase === 'end') {
      if (state.score.blue > state.score.yellow) return Infinity;
      if (state.score.yellow > state.score.blue) return -Infinity;
      return 0;
    }
    if (state.turn.phase === 'post_goal') {
      const d = state.score.blue - state.score.yellow;
      return d > 0 ? 8000 : (d < 0 ? -8000 : 0);
    }

    let score = 0;

    // Score difference
    score += (state.score.blue - state.score.yellow) * 1000;

    // Touch count penalty
    score -= state.turn.ballTouchCount * 15;

    // Ball proximity to yellow goal (blue attacks left)
    score -= state.ball.col * 25;
    // Tiered bonuses for attacking depth — resist kicking back out of good positions
    if (state.ball.col <= 4) score += 55;
    if (state.ball.col <= 2) score += 50;  // deep in yellow's half
    if (state.ball.col <= 1) score += 30;  // near yellow goal
    // Extra penalty for ball stuck in blue's own defensive third
    if (state.ball.col >= 7) score -= 60;
    if (state.ball.col >= 8) score -= 60;  // stacks: col 8 = -120, col 9 = -120

    const bluePlayers = state.players.blue;
    const yellowPlayers = state.players.yellow;

    // Blue outfielder pressure on ball
    for (const p of bluePlayers) {
      if (p.isGoalie) continue;
      const dist = Math.abs(p.col - state.ball.col) + Math.abs(p.row - state.ball.row);
      if (dist <= 4) score += (5 - dist) * 5;
    }

    // Goalie must cover keeper spaces — weight depends on where the ball is.
    // When attacking (ball in yellow's half, col <= 4), the keeper can push up;
    // when defending (ball in blue's half, col >= 6), keeper must stay home.
    const blueGoalie = bluePlayers.find(p => p.isGoalie);
    const distGoalieToGoal = Math.abs(blueGoalie.col - 9) + Math.abs(blueGoalie.row - 2.5);
    const goalieWeight = state.ball.col <= 4 ? 2 : state.ball.col <= 6 ? 6 : 10;
    score -= distGoalieToGoal * goalieWeight;

    // Yellow proximity threat
    for (const yp of yellowPlayers) {
      const d = Math.abs(yp.col - state.ball.col) + Math.abs(yp.row - state.ball.row);
      if (d === 0) score -= 250;
      else if (d === 1) score -= 80;
      else if (d === 2) score -= 30;
      else if (d <= 4) score -= 10;
    }

    // Threat: can yellow score from ball's current position with any roll?
    // Uses the actual trajectory engine. Penalty is large enough to override
    // most positional gains so the AI treats open scoring lanes as near-vetoes.
    for (let pips = 1; pips <= 6; pips++) {
      const trajs = getBallTrajectories(state, state.ball.col, state.ball.row, pips, 'yellow', false);
      if (trajs.some(t => t.endsAtGoal && t.goalTeam === 'yellow')) {
        score -= (600 - pips * 60); // 1-pip lane = -540, 6-pip lane = -240
        break;
      }
    }

    // Opportunity: can blue score from ball's current position with any roll?
    for (let pips = 1; pips <= 6; pips++) {
      const trajs = getBallTrajectories(state, state.ball.col, state.ball.row, pips, 'blue', false);
      if (trajs.some(t => t.endsAtGoal && t.goalTeam === 'blue')) {
        score += (180 - pips * 20);
        break;
      }
    }

    // Reward defenders blocking lanes near blue goal
    for (const bp of bluePlayers) {
      if (!bp.isGoalie && bp.col >= 5 && bp.col <= 8 && bp.row >= 1 && bp.row <= 4) {
        score += 18;
      }
    }

    // Bonus: ball is adjacent to (dist=1) or on (dist=0) a blue outfielder —
    // rewards passes that put a teammate in possession range next turn.
    for (const bp of bluePlayers) {
      if (bp.isGoalie) continue;
      const d = Math.abs(bp.col - state.ball.col) + Math.abs(bp.row - state.ball.row);
      if (d === 0) score += 60;       // ball is with a blue player
      else if (d === 1) score += 35;  // ball is one step from a blue player
    }

    return score;
  }

  function evaluate(state) {
    if (state.difficulty === 'expert') {
      return evaluateExpert(state);
    }
    if (state.difficulty === 'hard') {
      return evaluateDifficult(state);
    }
    return evaluateEasy(state);
  }

  // ─── Move Enumeration ─────────────────────────────────────────────────────────

  function enumeratePlayerMoves(state) {
    const { getReachableCells } = window.Game;
    const moves = [];
    for (const player of state.players.blue) {
      const reachable = getReachableCells(state, player.id, state.turn.pipsLeft);
      for (const [key, info] of reachable) {
        const [col, row] = key.split(',').map(Number);
        moves.push({
          playerId: player.id,
          targetCol: col,
          targetRow: row,
          reachesBall: info.reachesBall,
          pipsLeft: info.pipsLeft,
        });
      }
    }
    return moves;
  }

  function enumerateBallMoves(state) {
    const { getBallTrajectories } = window.Game;
    const { ball, turn } = state;
    const trajs = getBallTrajectories(
      state, ball.col, ball.row,
      turn.kickPipsLeft, 'blue', turn.curveUsed
    );
    // Deduplicate by final destination — multiple paths (straight vs. curved) can
    // reach the same cell; keep only the first trajectory to each endpoint.
    const seen = new Set();
    return trajs.filter(t => {
      if (!t.cells || t.cells.length === 0) return true;
      const last = t.cells[t.cells.length - 1];
      const key = `${last.col},${last.row}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  // ─── AI Turn ─────────────────────────────────────────────────────────────────

  const AI_DEBUG = true; // set false to silence move logging

  function chooseBestMove(state) {
    const { applyPlayerMove, applyBallMove, endTurn, deepClone } = window.Game;
    const isExpert = state.difficulty === 'expert';

    let bestScore = -Infinity;
    let bestBaseScore = -Infinity;  // tiebreaker: 1-ply eval when 2-ply scores tie
    let bestPlayerMove = null;
    let bestTrajectory = null;
    const candidates = []; // for debug logging

    let playerMoves = enumeratePlayerMoves(state);

    // Easy: only consider the 3 player moves that get closest to the ball.
    // This makes the AI simple and beatable — it just chases the ball.
    if (state.difficulty === 'easy') {
      playerMoves.sort((a, b) => {
        const da = Math.abs(a.targetCol - state.ball.col) + Math.abs(a.targetRow - state.ball.row);
        const db = Math.abs(b.targetCol - state.ball.col) + Math.abs(b.targetRow - state.ball.row);
        return da - db;
      });
      playerMoves = playerMoves.slice(0, 3);
    }

    for (const pm of playerMoves) {
      const afterMove = applyPlayerMove(state, pm.playerId, pm.targetCol, pm.targetRow);
      if (!afterMove) continue;

      const results = []; // Potential outcomes for this player move

      if (pm.reachesBall) {
        const trajectories = enumerateBallMoves(afterMove);
        const kickDebugRows = AI_DEBUG ? [] : null;
        for (const traj of trajectories) {
          let afterBall = applyBallMove(afterMove, traj);
          // Handle chain kicks (greedy logic for speed)
          if (afterBall.turn.phase === 'kick_ball') {
             const chainTrajs = enumerateBallMoves(afterBall);
             const colBeforeChain = afterBall.ball.col;
             // Track every player who has touched the ball; penalise passing to any of them
             const chainedIds = new Set([pm.playerId]);
             const { playerAt: pat } = window.Game;
             const chainKicker = pat(afterBall, afterBall.ball.col, afterBall.ball.row);
             if (chainKicker) chainedIds.add(chainKicker.id);
             let bestChainScore = -Infinity;
             let bestChainState = afterBall;
             for (const ct of chainTrajs) {
               const s = applyBallMove(afterBall, ct);
               const forwardBonus = Math.max(0, colBeforeChain - s.ball.col) * 40;
               // Penalise passing to any player who has already touched the ball this sequence
               const backPassPenalty = (ct.chainPlayer && chainedIds.has(ct.chainPlayer)) ? -250 : 0;
               const ev = evaluate(s) + forwardBonus + backPassPenalty;
               if (ev > bestChainScore) { bestChainScore = ev; bestChainState = s; }
             }
             afterBall = bestChainState;
          }
          if (kickDebugRows) {
            const dest = traj.cells?.length > 0 ? traj.cells[traj.cells.length - 1] : null;
            const colAdv = state.ball.col - afterBall.ball.col;
            kickDebugRows.push({
              ballTo: dest ? `(${dest.col},${dest.row})` : '(stay)',
              colAdvance: colAdv,
              eval1ply: Math.round(evaluate(afterBall)),
            });
          }
          results.push({ state: afterBall, traj });
        }
        if (kickDebugRows && kickDebugRows.length > 0) {
          try {
            kickDebugRows.sort((a, b) => b.eval1ply - a.eval1ply);
            console.log(`%c[AI KICK PLAN] ${pm.playerId} reaches ball at (${state.ball.col},${state.ball.row})`, 'color:gold');
            console.table(kickDebugRows);
          } catch(e) {}
        }
      } else {
        results.push({ state: afterMove, traj: null });
      }

      for (const res of results) {
        let currentScore;

        if (isExpert) {
          // ─── 2-PLY: Simulate Human Response ───
          // Average Yellow's best response over all 6 die faces (true expected value).
          const SIM_ROLLS = [1, 2, 3, 4, 5, 6];
          let totalScore = 0;

          for (const simPips of SIM_ROLLS) {
            const simHumanWorld = deepClone(res.state);
            simHumanWorld.turn.coach = 'yellow';
            simHumanWorld.turn.pipsLeft = simPips;
            simHumanWorld.turn.phase = 'select_player';

            const humanMoves = [];
            for (const p of simHumanWorld.players.yellow) {
              const reachable = window.Game.getReachableCells(simHumanWorld, p.id, simPips);
              for (const [key, info] of reachable) {
                const [c, r] = key.split(',').map(Number);
                humanMoves.push({ playerId: p.id, targetCol: c, targetRow: r, reachesBall: info.reachesBall });
              }
            }

            // Find Yellow's best move for this roll (worst case for AI)
            let worstCaseForAI = Infinity;
            for (const hm of humanMoves) {
              const afterHuman = applyPlayerMove(simHumanWorld, hm.playerId, hm.targetCol, hm.targetRow);
              if (!afterHuman) continue;

              let ev;
              if (afterHuman.turn.phase === 'kick_ball') {
                // Yellow reached the ball — simulate their best kick (2.5-ply).
                const yellowTrajs = window.Game.getBallTrajectories(
                  afterHuman, afterHuman.ball.col, afterHuman.ball.row,
                  afterHuman.turn.kickPipsLeft, 'yellow', afterHuman.turn.curveUsed
                );
                if (yellowTrajs.length === 0) {
                  ev = evaluate(afterHuman);
                } else {
                  let worstFromKick = Infinity;
                  for (const yt of yellowTrajs) {
                    const afterKick = window.Game.applyBallMove(afterHuman, yt);
                    const s = evaluate(afterKick);
                    if (s < worstFromKick) worstFromKick = s;
                  }
                  ev = worstFromKick;
                }
              } else {
                ev = evaluate(afterHuman);
              }

              if (ev < worstCaseForAI) worstCaseForAI = ev;
            }

            totalScore += (humanMoves.length === 0) ? evaluate(res.state) : worstCaseForAI;
          }

          currentScore = totalScore / SIM_ROLLS.length;
        } else {
          // ─── 1-PLY: Basic Evaluation ───
          currentScore = evaluate(res.state);
        }

        // Bonus for kicking ball toward blue's goal (lower column = forward for blue)
        if (res.traj) {
          const colAdvance = state.ball.col - res.state.ball.col; // positive = moved left toward goal
          currentScore += Math.max(0, colAdvance) * 20;
        }

        // Penalise returning a player to any position it vacated in the last 6 blue turns
        const recentMoves = state.recentBlueMoves || [];
        for (const prev of recentMoves) {
          if (prev.playerId === pm.playerId &&
              pm.targetCol === prev.fromCol && pm.targetRow === prev.fromRow) {
            currentScore -= 150;
            break;
          }
        }

        // Special case: Always take a goal if it's for Blue
        if (res.traj && res.traj.endsAtGoal && res.traj.goalTeam === 'blue') {
          return { playerMove: pm, trajectory: res.traj };
        }

        // Primary sort: 2-ply score. Tiebreaker: 1-ply base eval (rewards ball
        // advancement, prefers forward passes when strategic scores are equal).
        const baseScore = evaluate(res.state);
        if (AI_DEBUG) {
          try {
            const cells = res.traj?.cells;
            const ballDest = cells && cells.length > 0 ? cells[cells.length - 1] : null;
            candidates.push({
              player: pm.playerId,
              moveTo: `(${pm.targetCol},${pm.targetRow})`,
              ballTo: ballDest ? `(${ballDest.col},${ballDest.row})` : 'no kick',
              score2ply: isFinite(currentScore) ? Math.round(currentScore) : String(currentScore),
              score1ply: isFinite(baseScore) ? Math.round(baseScore) : String(baseScore),
            });
          } catch(e) { /* never crash AI for debug */ }
        }
        if (currentScore > bestScore ||
            (currentScore === bestScore && baseScore > bestBaseScore)) {
          bestScore = currentScore;
          bestBaseScore = baseScore;
          bestPlayerMove = pm;
          bestTrajectory = res.traj;
        }
      }
    }

    if (AI_DEBUG && candidates.length > 0) {
      try {
        candidates.sort((a, b) => (b.score2ply - a.score2ply) || (b.score1ply - a.score1ply));
        const chosen = bestPlayerMove
          ? `${bestPlayerMove.playerId} → (${bestPlayerMove.targetCol},${bestPlayerMove.targetRow})`
          : 'none';
        console.log(`%c[AI MOVE] ${chosen}  2ply:${Math.round(bestScore)}  1ply:${Math.round(bestBaseScore)}  (${candidates.length} candidates)`, 'color:cyan;font-weight:bold');
        console.table(candidates);
        if (typeof window.updateAIDebugPanel === 'function') {
          window.updateAIDebugPanel({ candidates });
        }
      } catch(e) { console.warn('[AI debug] logging error:', e); }
    }

    return { playerMove: bestPlayerMove, trajectory: bestTrajectory };
  }

  // ─── Animated Execution ───────────────────────────────────────────────────────

  function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  async function runAITurn(gameController) {
    const { applyDieRoll, applyPlayerMove, applyBallMove, endTurn } = window.Game;

    // Roll die
    let state = applyDieRoll(gameController.state);
    gameController.setState(state);
    await sleep(AI_DELAY_MS);

    // Choose best move
    const { playerMove, trajectory } = chooseBestMove(state);

    if (!playerMove) {
      // No valid moves (shouldn't happen) — just end turn
      gameController.setState(endTurn(state));
      return;
    }

    // Animate player moving along path
    const { applyPlayerMove: apm } = window.Game;
    state = applyPlayerMove(state, playerMove.playerId, playerMove.targetCol, playerMove.targetRow);
    gameController.setState(state);
    await sleep(AI_DELAY_MS * 1.5);

    // Apply ball trajectory if applicable
    if (trajectory && state.turn.phase === 'kick_ball') {
      state = applyBallMove(state, trajectory);
      gameController.setState(state);
      await sleep(AI_DELAY_MS);

      // Handle chain kicks. Cap at 4 chains to prevent back-and-forth loops —
      // after the cap, only non-chain trajectories are considered.
      let chainCount = 0;
      while (state.turn.phase === 'kick_ball') {
        let candidates = enumerateBallMoves(state);
        if (candidates.length === 0) break;
        if (chainCount >= 4) {
          const nonChain = candidates.filter(t => !t.chainPlayer);
          if (nonChain.length > 0) candidates = nonChain;
        }
        let bestChain = candidates[0];
        let bestChainScore = -Infinity;
        for (const ct of candidates) {
          const after = applyBallMove(state, ct);
          const s = evaluate(after);
          if (s > bestChainScore) { bestChainScore = s; bestChain = ct; }
        }
        if (bestChain.chainPlayer) chainCount++;
        state = applyBallMove(state, bestChain);
        gameController.setState(state);
        await sleep(AI_DELAY_MS);
      }
    }

    // End turn
    if (state.turn.phase === 'end_turn') {
      state = endTurn(state);
      gameController.setState(state);
    }
  }

  window.AI = { chooseBestMove, evaluate, get DEBUG() { return AI_DEBUG; } };
})();
