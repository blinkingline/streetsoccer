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

    let score = 0;

    // Score difference
    score += (state.score.blue - state.score.yellow) * 1000;
    
    // Penalty to prevent AI from getting stuck in infinite passing loops back and forth
    score -= state.turn.ballTouchCount * 15;

    // Ball proximity to yellow goal (col -1, left side) — blue attacks left
    const ballDistToYellowGoal = state.ball.col; // lower is closer to col 0/goal
    score -= ballDistToYellowGoal * 10;

    // Blue player pressure near ball
    const bluePlayers = state.players.blue;
    const yellowPlayers = state.players.yellow;
    for (const p of bluePlayers) {
      const dist = Math.abs(p.col - state.ball.col) + Math.abs(p.row - state.ball.row);
      if (dist <= 3) score += (4 - dist) * 2;
    }

    // Penalty: blue goal (right side) exposed
    const blueGoalie = bluePlayers.find(p => p.isGoalie);
    const distGoalieToGoal = Math.abs(blueGoalie.col - 9) + Math.abs(blueGoalie.row - 2.5);
    score -= distGoalieToGoal * 3;

    // Bonus: ball in opponent's (yellow's) half
    if (state.ball.col <= 4) score += 20;

    return score;
  }

  function evaluateDifficult(state) {
    const { BOARD, isKeeperSpace, countOutfieldersInPenaltyArea } = window.Game;

    if (state.turn.phase === 'end') {
      if (state.score.blue > state.score.yellow) return Infinity;
      if (state.score.yellow > state.score.blue) return -Infinity;
      return 0;
    }

    let score = 0;

    // Score difference
    score += (state.score.blue - state.score.yellow) * 1000;
    
    // Penalty to prevent AI from getting stuck in infinite passing loops back and forth
    score -= state.turn.ballTouchCount * 15;

    // Ball proximity to yellow goal (col -1, left side) — blue attacks left
    const ballDistToYellowGoal = state.ball.col;
    score -= ballDistToYellowGoal * 10;

    // Blue player pressure near ball
    const bluePlayers = state.players.blue;
    const yellowPlayers = state.players.yellow;
    for (const p of bluePlayers) {
      if (p.isGoalie) continue;
      const dist = Math.abs(p.col - state.ball.col) + Math.abs(p.row - state.ball.row);
      if (dist <= 3) score += (4 - dist) * 3; // Hard AI values ball pressure more
    }

    // Goal Defense: Check if blue goal is exposed (col 9, rows 2-3)
    const blueGoalie = bluePlayers.find(p => p.isGoalie);
    const distGoalieToGoal = Math.abs(blueGoalie.col - 9) + Math.abs(blueGoalie.row - 2.5);
    score -= distGoalieToGoal * 5; // Stricter penalty for goalie wandering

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
    // Blue defends col 10 (right side), penalty area is cols 7-9.
    for (const bp of bluePlayers) {
      if (!bp.isGoalie && bp.col >= 6 && bp.col <= 8 && bp.row >= 1 && bp.row <= 4) {
        score += 15; // Reward defenders hanging back near our own goal
      }
    }

    // Bonus: ball in opponent's (yellow's) half
    if (state.ball.col <= 4) score += 20;

    return score;
  }

  function evaluateExpert(state) {
    const { BOARD, isKeeperSpace, countOutfieldersInPenaltyArea, getBallTrajectories } = window.Game;

    if (state.turn.phase === 'end') {
      if (state.score.blue > state.score.yellow) return Infinity;
      if (state.score.yellow > state.score.blue) return -Infinity;
      return 0;
    }

    let score = 0;

    // Score difference
    score += (state.score.blue - state.score.yellow) * 1000;

    // Touch count penalty
    score -= state.turn.ballTouchCount * 15;

    // Ball proximity to yellow goal (blue attacks left)
    score -= state.ball.col * 15;

    const bluePlayers = state.players.blue;
    const yellowPlayers = state.players.yellow;

    // Blue outfielder pressure on ball
    for (const p of bluePlayers) {
      if (p.isGoalie) continue;
      const dist = Math.abs(p.col - state.ball.col) + Math.abs(p.row - state.ball.row);
      if (dist <= 4) score += (5 - dist) * 5;
    }

    // Goalie must cover keeper spaces tightly
    const blueGoalie = bluePlayers.find(p => p.isGoalie);
    const distGoalieToGoal = Math.abs(blueGoalie.col - 9) + Math.abs(blueGoalie.row - 2.5);
    score -= distGoalieToGoal * 10;

    // Yellow threat assessment
    for (const yp of yellowPlayers) {
      const d = Math.abs(yp.col - state.ball.col) + Math.abs(yp.row - state.ball.row);
      if (d === 0) score -= 250;
      else if (d === 1) score -= 80;
      else if (d === 2) score -= 30;
      else if (d <= 4) score -= 10;
    }

    // Threat: can yellow actually score from ball's current position with any roll?
    // Use trajectory engine to detect real scoring lanes.
    let yellowScoringLane = false;
    for (let pips = 1; pips <= 6; pips++) {
      const trajs = getBallTrajectories(state, state.ball.col, state.ball.row, pips, 'yellow', false);
      if (trajs.some(t => t.endsAtGoal && t.goalTeam === 'yellow')) {
        // More pips required = less urgent, but still penalise heavily
        score -= (240 - pips * 25);
        yellowScoringLane = true;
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

    // Reward blocking lanes near blue goal
    for (const bp of bluePlayers) {
      if (!bp.isGoalie && bp.col >= 5 && bp.col <= 8 && bp.row >= 1 && bp.row <= 4) {
        score += 18;
      }
    }

    // Ball in yellow's half
    if (state.ball.col <= 4) score += 35;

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
    return getBallTrajectories(
      state,
      ball.col, ball.row,
      turn.kickPipsLeft,
      'blue',
      turn.curveUsed
    );
  }

  // ─── AI Turn ─────────────────────────────────────────────────────────────────

  function chooseBestMove(state) {
    const { applyPlayerMove, applyBallMove, endTurn, deepClone } = window.Game;

    let bestScore = -Infinity;
    let bestPlayerMove = null;
    let bestTrajectory = null;

    const playerMoves = enumeratePlayerMoves(state);

    for (const pm of playerMoves) {
      const afterMove = applyPlayerMove(state, pm.playerId, pm.targetCol, pm.targetRow);
      if (!afterMove) continue;

      if (pm.reachesBall) {
        // Also pick best ball trajectory
        const trajectories = enumerateBallMoves(afterMove);
        for (const traj of trajectories) {
          const afterBall = applyBallMove(afterMove, traj);
          if (!afterBall) continue;

          // Handle chain kicks (recurse one level if pipsLeft > 0)
          let finalState = afterBall;
          if (afterBall.turn.phase === 'kick_ball') {
            const chainTrajs = enumerateBallMoves(afterBall);
            let bestChainScore = evaluate(afterBall);
            let bestChainTraj = null;
            for (const ct of chainTrajs) {
              const afterChain = applyBallMove(afterBall, ct);
              if (!afterChain) continue;
              const cs = evaluate(afterChain);
              if (cs > bestChainScore) {
                bestChainScore = cs;
                bestChainTraj = ct;
                finalState = afterChain;
              }
            }
          }

          const s = evaluate(finalState);
          if (traj.endsAtGoal && traj.goalTeam === 'blue') {
            // Always take a goal
            return { playerMove: pm, trajectory: traj };
          }
          if (s > bestScore) {
            bestScore = s;
            bestPlayerMove = pm;
            bestTrajectory = traj;
          }
        }
      } else {
        const s = evaluate(afterMove);
        if (s > bestScore) {
          bestScore = s;
          bestPlayerMove = pm;
          bestTrajectory = null;
        }
      }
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

      // Handle chain kicks
      while (state.turn.phase === 'kick_ball') {
        const chainTrajs = enumerateBallMoves(state);
        if (chainTrajs.length === 0) break;
        // Pick best chain trajectory
        let bestChain = chainTrajs[0];
        let bestChainScore = -Infinity;
        for (const ct of chainTrajs) {
          const { applyBallMove: abm } = window.Game;
          const after = applyBallMove(state, ct);
          const s = evaluate(after);
          if (s > bestChainScore) { bestChainScore = s; bestChain = ct; }
        }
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

  window.AI = { chooseBestMove, evaluate };
})();
