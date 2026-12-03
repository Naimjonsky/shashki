import {
  BOARD_SIZE,
  applyLegalStep,
  getLegalStepsForPlayer,
  isDarkSquare,
  oppositeColor,
  type Board,
  type Coord,
  type PlayerColor,
} from './checkers';

export type BotDifficulty = 'easy' | 'medium' | 'hard';

export interface BotStepChoice {
  from: Coord;
  to: Coord;
}

interface TurnSequence {
  steps: BotStepChoice[];
  board: Board;
  nextTurn: PlayerColor;
  wasCapture: boolean;
  promoted: boolean;
  winner: PlayerColor | null;
}

const MAX_SEQUENCE_CAP = 64;

function collectTurnSequences(
  board: Board,
  turn: PlayerColor,
  chainPos: Coord | null,
  struckInChain: Coord[],
  prefix: BotStepChoice[],
  promotedSoFar: boolean,
  out: TurnSequence[],
): void {
  if (out.length >= MAX_SEQUENCE_CAP) return;

  const { steps } = getLegalStepsForPlayer(board, turn, chainPos, struckInChain);
  if (steps.length === 0) return;

  for (const step of steps) {
    const outcome = applyLegalStep(
      board,
      turn,
      chainPos,
      struckInChain,
      step.from,
      step.to,
    );
    if (!outcome) continue;

    const nextPrefix = [...prefix, { from: step.from, to: step.to }];
    const nextPromoted = promotedSoFar || outcome.promoted;

    if (outcome.turnCompleted) {
      out.push({
        steps: nextPrefix,
        board: outcome.board,
        nextTurn: outcome.turn,
        wasCapture: outcome.wasCapture,
        promoted: nextPromoted,
        winner: outcome.winner,
      });
      if (out.length >= MAX_SEQUENCE_CAP) return;
    } else {
      collectTurnSequences(
        outcome.board,
        outcome.turn,
        outcome.chainPos,
        outcome.struckInChain,
        nextPrefix,
        nextPromoted,
        out,
      );
    }
  }
}

export function getCompleteTurnSequences(
  board: Board,
  turn: PlayerColor,
  chainPos: Coord | null = null,
  struckInChain: Coord[] = [],
): TurnSequence[] {
  const out: TurnSequence[] = [];
  collectTurnSequences(board, turn, chainPos, struckInChain, [], false, out);

  // Order promising sequences first for better alpha-beta pruning
  out.sort((a, b) => {
    if (a.winner && !b.winner) return -1;
    if (!a.winner && b.winner) return 1;
    const scoreA =
      (a.wasCapture ? 20 + a.steps.length * 15 : 0) + (a.promoted ? 30 : 0);
    const scoreB =
      (b.wasCapture ? 20 + b.steps.length * 15 : 0) + (b.promoted ? 30 : 0);
    return scoreB - scoreA;
  });

  return out;
}

const ADVANCEMENT_BONUS = [0, 3, 7, 12, 18, 26, 38, 0];

function evaluateBoard(board: Board, perspective: PlayerColor, rich: boolean): number {
  let whiteScore = 0;
  let blackScore = 0;
  let whiteCount = 0;
  let blackCount = 0;

  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      if (!isDarkSquare(r, c)) continue;
      const p = board[r][c];
      if (!p) continue;

      if (p.color === 'white') whiteCount++;
      else blackCount++;

      let value = p.isKing ? 350 : 100;

      if (rich) {
        if (!p.isKing) {
          const advanceRow = p.color === 'white' ? BOARD_SIZE - 1 - r : r;
          value += ADVANCEMENT_BONUS[advanceRow] ?? 0;

          // Center control bonus
          if (r >= 2 && r <= 5 && c >= 2 && c <= 5) {
            value += 10;
          } else if (c === 0 || c === 7) {
            value -= 6;
          }

          // Home-row "golden" defense when opponent still has many pieces
          if ((p.color === 'white' && r === 7) || (p.color === 'black' && r === 0)) {
            if (c === 2 || c === 4 || c === 6 || c === 1) {
              value += 10;
            }
          }

          // Diagonal support (protected from behind)
          const backDr = p.color === 'white' ? 1 : -1;
          const br = r + backDr;
          if (br >= 0 && br < BOARD_SIZE) {
            if (c - 1 >= 0 && board[br][c - 1]?.color === p.color) value += 5;
            if (c + 1 < BOARD_SIZE && board[br][c + 1]?.color === p.color) value += 5;
          }
        } else {
          // Flying king central & main diagonal dominance (a1-h8 has r + c === 7)
          const sum = r + c;
          if (sum === 7) value += 22;
          else if (sum === 5 || sum === 9) value += 12;
          if (r >= 2 && r <= 5 && c >= 2 && c <= 5) value += 8;
        }
      }

      if (p.color === 'white') whiteScore += value;
      else blackScore += value;
    }
  }

  if (whiteCount === 0) return perspective === 'black' ? 100000 : -100000;
  if (blackCount === 0) return perspective === 'white' ? 100000 : -100000;

  // Endgame: reward having extra kings when total pieces <= 6
  if (rich && whiteCount + blackCount <= 6) {
    const diff = whiteScore - blackScore;
    const raw = perspective === 'white' ? diff : -diff;
    return raw * 1.15;
  }

  const diff = whiteScore - blackScore;
  return perspective === 'white' ? diff : -diff;
}

function boardHash(board: Board, turn: PlayerColor): string {
  let key = turn === 'white' ? 'W' : 'B';
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      if (!isDarkSquare(r, c)) continue;
      const p = board[r][c];
      if (!p) key += '.';
      else if (p.color === 'white') key += p.isKing ? 'Q' : 'w';
      else key += p.isKing ? 'K' : 'b';
    }
  }
  return key;
}

interface SearchContext {
  deadline: number;
  aborted: boolean;
  richEval: boolean;
  tt: Map<string, { depth: number; score: number }>;
}

const INF = 1_000_000;

function negamax(
  board: Board,
  turn: PlayerColor,
  depth: number,
  alpha: number,
  beta: number,
  ply: number,
  ctx: SearchContext,
): number {
  if ((ply & 3) === 0 && Date.now() > ctx.deadline) {
    ctx.aborted = true;
    return 0;
  }

  const hash = boardHash(board, turn);
  const cached = ctx.tt.get(hash);
  if (cached && cached.depth >= depth) {
    return cached.score;
  }

  const sequences = getCompleteTurnSequences(board, turn);
  if (sequences.length === 0) {
    return -90000 + ply * 50;
  }

  const hasMandatoryCapture = sequences[0].wasCapture;

  if (depth <= 0 && (!hasMandatoryCapture || ply >= 10)) {
    return evaluateBoard(board, turn, ctx.richEval);
  }

  let best = -INF;
  const nextDepth = depth <= 0 ? 0 : depth - 1;

  for (const seq of sequences) {
    let val: number;
    if (seq.winner === turn) {
      val = 90000 - ply * 50;
    } else if (seq.winner === oppositeColor(turn)) {
      val = -90000 + ply * 50;
    } else {
      val = -negamax(
        seq.board,
        seq.nextTurn,
        nextDepth,
        -beta,
        -alpha,
        ply + 1,
        ctx,
      );
    }

    if (ctx.aborted) return 0;

    if (val > best) best = val;
    if (val > alpha) alpha = val;
    if (alpha >= beta) break;
  }

  if (ctx.tt.size < 25000) {
    ctx.tt.set(hash, { depth, score: best });
  }
  return best;
}

export function chooseBotStep(
  board: Board,
  turn: PlayerColor,
  chainPos: Coord | null,
  struckInChain: Coord[],
  difficulty: BotDifficulty,
): BotStepChoice | null {
  const { steps: immediateSteps } = getLegalStepsForPlayer(
    board,
    turn,
    chainPos,
    struckInChain,
  );
  if (immediateSteps.length === 0) return null;
  if (immediateSteps.length === 1) {
    return { from: immediateSteps[0].from, to: immediateSteps[0].to };
  }

  const sequences = getCompleteTurnSequences(board, turn, chainPos, struckInChain);
  if (sequences.length === 0) {
    return { from: immediateSteps[0].from, to: immediateSteps[0].to };
  }

  // Easy level: shallow 1-2 ply check, prefers captures/promotions, mixes in casual randomness
  if (difficulty === 'easy') {
    const scored = sequences.map((seq) => {
      let score = seq.winner === turn ? 50000 : evaluateBoard(seq.board, turn, false);
      // Small positional noise so easy bot feels natural and beatable
      score += (Math.random() - 0.5) * 85;
      return { seq, score };
    });
    scored.sort((a, b) => b.score - a.score);
    const poolSize = Math.min(3, scored.length);
    const pickIdx = Math.random() < 0.65 ? 0 : Math.floor(Math.random() * poolSize);
    return scored[pickIdx].seq.steps[0];
  }

  // Medium level: Depth 4 search with rich eval and tiny tie-break jitter
  if (difficulty === 'medium') {
    const ctx: SearchContext = {
      deadline: Date.now() + 260,
      aborted: false,
      richEval: true,
      tt: new Map(),
    };

    const scored: { seq: TurnSequence; score: number }[] = [];
    for (const seq of sequences) {
      let score: number;
      if (seq.winner === turn) {
        score = 90000;
      } else {
        score = -negamax(seq.board, seq.nextTurn, 3, -INF, INF, 1, ctx);
      }
      if (ctx.aborted) break;
      scored.push({ seq, score });
    }

    if (scored.length === 0) {
      return sequences[0].steps[0];
    }

    scored.sort((a, b) => b.score - a.score);
    const topScore = scored[0].score;
    const nearBest = scored.filter((item) => topScore - item.score <= 8);
    const chosen = nearBest[Math.floor(Math.random() * nearBest.length)];
    return chosen.seq.steps[0];
  }

  // Hard level: Iterative deepening up to depth 6 with capture quiescence + 450ms budget
  const deadline = Date.now() + 450;
  let bestSequence = sequences[0];

  for (let targetDepth = 2; targetDepth <= 6; targetDepth++) {
    const ctx: SearchContext = {
      deadline,
      aborted: false,
      richEval: true,
      tt: new Map(),
    };

    let currentBestSeq = bestSequence;
    let currentBestScore = -INF;
    let alpha = -INF;

    for (const seq of sequences) {
      let score: number;
      if (seq.winner === turn) {
        score = 90000;
      } else {
        score = -negamax(
          seq.board,
          seq.nextTurn,
          targetDepth - 1,
          -INF,
          -alpha,
          1,
          ctx,
        );
      }

      if (ctx.aborted) break;

      if (score > currentBestScore) {
        currentBestScore = score;
        currentBestSeq = seq;
      }
      if (score > alpha) {
        alpha = score;
      }
    }

    if (ctx.aborted) break;
    bestSequence = currentBestSeq;
    if (currentBestScore >= 80000) break; // Guaranteed win found
  }

  return bestSequence.steps[0];
}
