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
    const { BOARD, getReachableCells, playerAt } = window.Game;

    if (state.turn.phase === 'end') {
      if (state.score.blue > state.score.yellow) return Infinity;
      if (state.score.yellow > state.score.blue) return -Infinity;
      return 0;
    }

    let score = 0;

    // 1. Score difference (weighted heavily)
    score += (state.score.blue - state.score.yellow) * 2000;
    
    // 2. Chain penalty (slightly more lenient to allow complex plays)
    score -= state.turn.ballTouchCount * 10;

    // 3. Ball position - blue scores at left (col -1)
    const ballCol = state.ball.col;
    score -= ballCol * 15; // Drive it left!
    if (ballCol <= 4) score += 50; // Bonus for attacking half
    if (ballCol <= 2) score += 100; // Bonus for deep attack

    const bluePlayers = state.players.blue;
    const yellowPlayers = state.players.yellow;

    // 4. Defensive Lane Blocking
    // Reward blue players for being between the ball and the blue goal (right side)
    for (const bp of bluePlayers) {
      if (bp.isGoalie) continue;
      // If defender is to the right of the ball (blocking the route)
      if (bp.col > ballCol && bp.col <= 9) score += 20; 
      // Extra bonus for being in the "Danger Zone" (cols 7-9)
      if (bp.col >= 7 && bp.row >= 1 && bp.row <= 4) score += 15;
    }

    // 5. Goal Security
    const blueGoalie = bluePlayers.find(p => p.isGoalie);
    const goalieDist = Math.abs(blueGoalie.col - 9) + Math.abs(blueGoalie.row - 2.5);
    score -= goalieDist * 10; // Extremely high priority on keeping goalie home

    // 6. Expert Predictive Threat assessment
    // How many pips does Yellow need to reach the ball?
    // We check all yellow players. If one can reach the ball on a roll of <= 4, it's a huge penalty.
    let minPipsToBall = 99;
    for (const yp of yellowPlayers) {
      // Simplified orthogonal distance (Manhattan)
      // Note: This doesn't account for players blocking, but it's a very fast heuristic
      const d = Math.abs(yp.col - state.ball.col) + Math.abs(yp.row - state.ball.row);
      if (d < minPipsToBall) minPipsToBall = d;
    }

    if (minPipsToBall === 0) score -= 300; // THEY ALREADY HAVE IT
    else if (minPipsToBall <= 2) score -= 150; // Very high risk
    else if (minPipsToBall <= 4) score -= 80;  // Medium risk
    else if (minPipsToBall <= 6) score -= 30;  // Normal risk

    // 7. Ball Pressure (Blue)
    for (const bp of bluePlayers) {
      if (bp.isGoalie) continue;
      const d = Math.abs(bp.col - ballCol) + Math.abs(bp.row - state.ball.row);
      if (d <= 2) score += (4 - d) * 5;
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
    const isExpert = state.difficulty === 'expert';

    let bestScore = -Infinity;
    let bestPlayerMove = null;
    let bestTrajectory = null;

    const playerMoves = enumeratePlayerMoves(state);

    for (const pm of playerMoves) {
      const afterMove = applyPlayerMove(state, pm.playerId, pm.targetCol, pm.targetRow);
      if (!afterMove) continue;

      const results = []; // Potential outcomes for this player move

      if (pm.reachesBall) {
        const trajectories = enumerateBallMoves(afterMove);
        for (const traj of trajectories) {
          let afterBall = applyBallMove(afterMove, traj);
          // Handle chain kicks (greedy logic for speed)
          if (afterBall.turn.phase === 'kick_ball') {
             const chainTrajs = enumerateBallMoves(afterBall);
             let bestChainScore = -Infinity;
             let bestChainState = afterBall;
             for (const ct of chainTrajs) {
               const s = applyBallMove(afterBall, ct);
               const ev = evaluate(s);
               if (ev > bestChainScore) { bestChainScore = ev; bestChainState = s; }
             }
             afterBall = bestChainState;
          }
          results.push({ state: afterBall, traj });
        }
      } else {
        results.push({ state: afterMove, traj: null });
      }

      for (const res of results) {
        let currentScore;

        if (isExpert) {
          // ─── 2-PLY: Simulate Human Response ───
          // Assume Human rolls a 4 and takes their best move
          const simHumanWorld = deepClone(res.state);
          simHumanWorld.turn.coach = 'yellow';
          simHumanWorld.turn.pipsLeft = 4;
          simHumanWorld.turn.phase = 'select_player';
          
          const humanMoves = [];
          for (const p of simHumanWorld.players.yellow) {
            const reachable = window.Game.getReachableCells(simHumanWorld, p.id, 4);
            for (const [key, info] of reachable) {
              const [c, r] = key.split(',').map(Number);
              humanMoves.push({ playerId: p.id, targetCol: c, targetRow: r, reachesBall: info.reachesBall });
            }
          }

          // Find human's best move (which is the MINIMUM score for the AI)
          let worstCaseForAI = Infinity;
          for (const hm of humanMoves) {
            const afterHuman = applyPlayerMove(simHumanWorld, hm.playerId, hm.targetCol, hm.targetRow);
            if (!afterHuman) continue;
            
            // If human reaches ball, they'll likely kick it away or score. 
            // We'll evaluate the board after they move to the ball.
            const ev = evaluate(afterHuman);
            if (ev < worstCaseForAI) worstCaseForAI = ev;
          }
          
          // If human has no moves, use base evaluation
          currentScore = (humanMoves.length === 0) ? evaluate(res.state) : worstCaseForAI;
        } else {
          // ─── 1-PLY: Basic Evaluation ───
          currentScore = evaluate(res.state);
        }

        // Special case: Always take a goal if it's for Blue
        if (res.traj && res.traj.endsAtGoal && res.traj.goalTeam === 'blue') {
          return { playerMove: pm, trajectory: res.traj };
        }

        if (currentScore > bestScore) {
          bestScore = currentScore;
          bestPlayerMove = pm;
          bestTrajectory = res.traj;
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
