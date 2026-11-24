import {randomInt} from 'node:crypto';
import {neighbors, type Cell, type GameState, type Question, type QuestionPicker, type TeamId} from '../src/shared/engine';

// Server-only pacing. None of this reaches a client bundle or a room payload.

const WEIGHTS: Record<string, number> = {easy: 10, medium: 60, hard: 30};
/** A team this many cells (or fewer) from a complete path counts as close to winning. */
const CLOSE_TO_WIN = 2;

/** Fewest empty cells a team still needs for a connecting path; Infinity when blocked. */
export function cellsToWin(cells: Cell[], size: number, team: TeamId, assume?: string): number {
  const cost = (c: Cell) => c.owner === team || c.id === assume ? 0 : c.owner ? Infinity : 1;
  const at = new Map(cells.map(c => [`${c.row},${c.col}`, c]));
  const dist = new Map<string, number>();
  const deque: Cell[] = [];
  for (const c of cells) {
    if (!(team === 'a' ? c.row === 0 : c.col === 0)) continue;
    const d = cost(c);
    if (d === Infinity) continue;
    dist.set(c.id, d);
    if (d === 0) deque.unshift(c); else deque.push(c);
  }
  let best = Infinity;
  while (deque.length) {
    const c = deque.shift()!, d = dist.get(c.id)!;
    if (team === 'a' ? c.row === size - 1 : c.col === size - 1) best = Math.min(best, d);
    for (const n of neighbors(c.row, c.col, size)) {
      const next = at.get(`${n.row},${n.col}`)!, step = cost(next);
      if (step === Infinity) continue;
      const nd = d + step;
      if (nd < (dist.get(next.id) ?? Infinity)) {
        dist.set(next.id, nd);
        if (step === 0) deque.unshift(next); else deque.push(next);
      }
    }
  }
  return best;
}

/** True when this cell would bring a team that is already close, and not behind, closer to winning. */
export function cellFeedsLeader(state: GameState, cell: Cell): boolean {
  const size = state.config.size;
  const distance = {a: cellsToWin(state.cells, size, 'a'), b: cellsToWin(state.cells, size, 'b')};
  return (['a', 'b'] as TeamId[]).some(team => {
    const other: TeamId = team === 'a' ? 'b' : 'a';
    return distance[team] <= CLOSE_TO_WIN && distance[team] <= distance[other] &&
      cellsToWin(state.cells, size, team, cell.id) < distance[team];
  });
}

function weightedDifficulty(present: string[]): string {
  const total = present.reduce((sum, d) => sum + (WEIGHTS[d] ?? 0), 0);
  if (!total) return present[0];
  let roll = randomInt(total);
  for (const d of present) {roll -= WEIGHTS[d] ?? 0; if (roll < 0) return d;}
  return present[present.length - 1];
}

/**
 * 1. Least-used first, counted across every game ever played, so a question repeats only
 *    after every other question for that letter has been asked.
 * 2. Then a difficulty: a weighted mix normally, harder when the cell would carry a team
 *    that is about to win.
 */
export function createPicker(uses: (id: string) => number): QuestionPicker {
  return (candidates: Question[], {state, cell}) => {
    if (!candidates.length) return candidates;
    const fewest = Math.min(...candidates.map(q => uses(q.id)));
    const tier = candidates.filter(q => uses(q.id) === fewest);
    const present = [...new Set(tier.map(q => q.difficulty))];
    const wanted = cellFeedsLeader(state, cell)
      ? ['hard', 'medium', 'easy'].find(d => present.includes(d)) ?? present[0]
      : weightedDifficulty(present);
    const chosen = tier.filter(q => q.difficulty === wanted);
    return chosen.length ? chosen : tier;
  };
}
