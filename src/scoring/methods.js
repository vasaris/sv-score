// Методики подсчёта. Методика — это функция очков за место и правило для honorable mention.
// Очки — производная величина: источник истины — исходные места в списках (list_entries).

/** Streamingverse Score v1.0: шкала абсолютных мест с коротким хвостом. */
const SV_TOP10 = Object.freeze([10, 7, 5, 4, 3, 2.5, 2, 1.5, 1.25, 1]);
const SV_TAIL_POINTS = 0.5; // места 11–25
const SV_TAIL_END = 25; // ниже — 0 очков, упоминание сохраняется

function svPoints(rank) {
  if (rank <= SV_TOP10.length) return SV_TOP10[rank - 1];
  if (rank <= SV_TAIL_END) return SV_TAIL_POINTS;
  return 0;
}

export const METHODS = Object.freeze({
  // Основная. Версия фиксируется в снимке рейтинга; менять шкалу — только новой версией.
  'streamingverse-v1.0': Object.freeze({
    id: 'streamingverse-v1.0',
    points: (rank, _size) => svPoints(rank),
    hmPoints: 0,
  }),
  // Широта признания: одно очко за попадание в основной список, место не важно.
  'mentions-v1': Object.freeze({
    id: 'mentions-v1',
    points: (_rank, _size) => 1,
    hmPoints: 0,
  }),
  // Формула референса (Damn Fine TV) — для сравнения на той же выборке.
  'dftv-2026': Object.freeze({
    id: 'dftv-2026',
    points: (rank, size) => size + 1 - rank,
    hmPoints: 0.5,
  }),
});

export const DEFAULT_METHOD = 'streamingverse-v1.0';

/**
 * Очки за занятый диапазон мест [from..to] в списке из size позиций: среднее по диапазону.
 * Одиночное место — from === to. Ничья — диапазон занятых мест. Список без мест —
 * все позиции делят диапазон 1..size. Сумма очков списка от ничьих и отсутствия порядка не меняется.
 */
export function rangePoints(method, from, to, size) {
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from || to > size) {
    throw new RangeError(`bad rank range ${from}..${to} for list of ${size}`);
  }
  let sum = 0;
  for (let r = from; r <= to; r += 1) sum += method.points(r, size);
  return sum / (to - from + 1);
}

/** Сколько очков раздаёт ранжированный список из size позиций (без honorable mentions). */
export function listBudget(method, size) {
  let sum = 0;
  for (let r = 1; r <= size; r += 1) sum += method.points(r, size);
  return sum;
}
