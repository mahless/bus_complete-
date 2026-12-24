import type {
  AvatarId,
  MatchTitleId,
  MatchTitleResult,
  MatchTitlesSummary,
  MatchTitleWinner,
  PublicRoomState,
} from './types.ts';
import { makeAnswerKey } from './voting.ts';

export const MATCH_TITLES_MIN_ROUNDS = 3;
export const MATCH_TITLES_MIN_PLAYERS = 2;
export const MAX_DISPLAYED_MATCH_TITLES = 3;

export const FAST_MIN_REMAINING_SEC = 15;
export const FAST_MIN_APPROVED_PERCENT = 60;
export const JOKER_MIN_UNIQUE_ANSWERS = 1;
export const BLUFFER_MIN_WRONG_ANSWERS = 1;
export const CARBON_MIN_DUPLICATE_ANSWERS = 2;
export const SLEEPY_MIN_EMPTY_SLOTS = 2;

export interface MatchTitleMeta {
  id: MatchTitleId;
  name: string;
  criterion: string;
}

export const MATCH_TITLES_META: Record<MatchTitleId, MatchTitleMeta> = {
  fast: {
    id: 'fast',
    name: 'السريع',
    criterion: 'أوقف الجولة وباقي 15 ثانية على الأقل بنسبة 60%+ إجابات صحيحة',
  },
  joker: {
    id: 'joker',
    name: 'دماغ الجوكر',
    criterion: 'أكثر عدد إجابات صحيحة وفريدة في المباراة',
  },
  bluffer: {
    id: 'bluffer',
    name: 'ملك الهبد',
    criterion: 'أكثر عدد إجابات مكتوبة مرفوضة في المباراة',
  },
  carbon: {
    id: 'carbon',
    name: 'النسخة الكربون',
    criterion: 'أكثر عدد إجابات مكررة مع باقي اللاعبين',
  },
  sleepy: {
    id: 'sleepy',
    name: 'النايم في الأوتوبيس',
    criterion: 'أكثر عدد خانات فاضية في المباراة',
  },
};

const DISPLAY_ORDER: MatchTitleId[] = ['fast', 'joker', 'bluffer', 'carbon', 'sleepy'];
const FUN_TITLE_IDS: MatchTitleId[] = ['bluffer', 'carbon', 'sleepy'];
const FALLBACK_TITLE_IDS: MatchTitleId[] = ['fast', 'joker', 'bluffer'];

export interface FastStopRecord {
  roundNumber: number;
  remainingSec: number;
  approvedCount: number;
  totalSlots: number;
  approvedPercent: number;
}

export interface PlayerMatchStats {
  playerId: string;
  playerName: string;
  avatarId: AvatarId;
  bestEarlyStop: FastStopRecord | null;
  totalMatchSlots: number;
  totalUniqueCorrect: number;
  totalUniquePercent: number;
  duplicateApprovedSlots: number;
  writtenWrongSlots: number;
  emptySlots: number;
}

export function buildMatchId(room: Pick<PublicRoomState, 'code' | 'matchNumber' | 'completedRounds'>): string {
  const matchNum = typeof room.matchNumber === 'number' && room.matchNumber > 0 ? room.matchNumber : 1;
  const lastRoundScoredAt =
    room.completedRounds.length > 0
      ? room.completedRounds[room.completedRounds.length - 1].scoredAt
      : 0;
  return `${room.code}:m${matchNum}:${lastRoundScoredAt}`;
}

export function computePlayerMatchStats(
  room: Pick<PublicRoomState, 'players' | 'settings' | 'completedRounds'>,
): PlayerMatchStats[] {
  const categoryIds = room.settings.categories.map((c) => c.id);
  const categoriesPerRound = categoryIds.length;
  const totalMatchSlots = room.completedRounds.length * categoriesPerRound;

  return room.players.map((player) => {
    let bestEarlyStop: FastStopRecord | null = null;
    let totalUniqueCorrect = 0;
    let duplicateApprovedSlots = 0;
    let writtenWrongSlots = 0;
    let emptySlots = 0;

    for (const round of room.completedRounds) {
      let roundApprovedCount = 0;

      for (const categoryId of categoryIds) {
        const key = makeAnswerKey(player.id, categoryId);
        const ev = round.evaluatedAnswers[key];
        if (!ev || ev.isEmpty) {
          emptySlots += 1;
          continue;
        }

        if (ev.isApproved) {
          roundApprovedCount += 1;
          if (ev.isDuplicate) {
            duplicateApprovedSlots += 1;
          } else {
            totalUniqueCorrect += 1;
          }
        } else {
          writtenWrongSlots += 1;
        }
      }

      const pressedEarly =
        round.endReason === 'autobus_complete' &&
        round.endedByPlayerId === player.id &&
        typeof round.endedRemainingSec === 'number' &&
        round.endedRemainingSec >= FAST_MIN_REMAINING_SEC &&
        categoriesPerRound > 0 &&
        roundApprovedCount * 100 >= categoriesPerRound * FAST_MIN_APPROVED_PERCENT;

      if (pressedEarly && typeof round.endedRemainingSec === 'number') {
        const remainingSec = Math.round(round.endedRemainingSec);
        const approvedPercent = Math.floor((roundApprovedCount * 100) / categoriesPerRound);
        if (!bestEarlyStop || remainingSec > bestEarlyStop.remainingSec) {
          bestEarlyStop = {
            roundNumber: round.roundNumber,
            remainingSec,
            approvedCount: roundApprovedCount,
            totalSlots: categoriesPerRound,
            approvedPercent,
          };
        }
      }
    }

    const totalUniquePercent =
      totalMatchSlots > 0 ? Math.floor((totalUniqueCorrect * 100) / totalMatchSlots) : 0;

    return {
      playerId: player.id,
      playerName: player.name,
      avatarId: player.avatarId,
      bestEarlyStop,
      totalMatchSlots,
      totalUniqueCorrect,
      totalUniquePercent,
      duplicateApprovedSlots,
      writtenWrongSlots,
      emptySlots,
    };
  });
}

function buildEmptyTitles(): MatchTitleResult[] {
  return FALLBACK_TITLE_IDS.map((id) => ({ id, winners: [] }));
}

function formatArabicRemainingSec(seconds: number): string {
  const mod100 = seconds % 100;
  if (seconds === 1) return 'باقي ثانية واحدة';
  if (seconds === 2) return 'باقي ثانيتان';
  if (mod100 >= 3 && mod100 <= 10) return `باقي ${seconds} ثوانٍ`;
  return `باقي ${seconds} ثانية`;
}

function formatArabicUniqueCount(count: number): string {
  if (count === 1) return 'إجابة فريدة واحدة';
  if (count === 2) return 'إجابتان فريدتان';
  if (count >= 3 && count <= 10) return `${count} إجابات فريدة`;
  return `${count} إجابة فريدة`;
}

function formatArabicWrongCount(count: number): string {
  if (count === 1) return 'إجابة خاطئة واحدة';
  if (count === 2) return 'إجابتان خاطئتان';
  if (count >= 3 && count <= 10) return `${count} إجابات خاطئة`;
  return `${count} إجابة خاطئة`;
}

function formatArabicDuplicateCount(count: number): string {
  if (count === 1) return 'إجابة مكررة واحدة';
  if (count === 2) return 'إجابتان مكررتان';
  if (count >= 3 && count <= 10) return `${count} إجابات مكررة`;
  return `${count} إجابة مكررة`;
}

function formatArabicEmptyCount(count: number): string {
  if (count === 1) return 'خانة فاضية واحدة';
  if (count === 2) return 'خانتان فاضيتان';
  if (count >= 3 && count <= 10) return `${count} خانات فاضية`;
  return `${count} خانة فاضية`;
}

function buildCandidateTitles(allStats: PlayerMatchStats[]): Record<MatchTitleId, MatchTitleResult> {
  // 1. السريع: earliest valid autobus stop (>= 15s remaining & >= 60% approved answers in that round)
  const fastQualifiers = allStats.filter((s) => s.bestEarlyStop !== null);
  let fastWinners: MatchTitleWinner[] = [];
  if (fastQualifiers.length > 0) {
    const maxRemaining = Math.max(...fastQualifiers.map((s) => s.bestEarlyStop!.remainingSec));
    fastWinners = fastQualifiers
      .filter((s) => s.bestEarlyStop!.remainingSec === maxRemaining)
      .map((s) => {
        const stop = s.bestEarlyStop!;
        return {
          playerId: s.playerId,
          playerName: s.playerName,
          avatarId: s.avatarId,
          metricValue: stop.remainingSec,
          metricLabel: formatArabicRemainingSec(stop.remainingSec),
          secondaryLabel: `دقة صحيحة ${stop.approvedPercent}% (${stop.approvedCount}/${stop.totalSlots})`,
        };
      });
  }

  // 2. دماغ الجوكر: most unique approved answers across the match (>= 1)
  const jokerQualifiers = allStats.filter((s) => s.totalUniqueCorrect >= JOKER_MIN_UNIQUE_ANSWERS);
  let jokerWinners: MatchTitleWinner[] = [];
  if (jokerQualifiers.length > 0) {
    const maxUnique = Math.max(...jokerQualifiers.map((s) => s.totalUniqueCorrect));
    jokerWinners = jokerQualifiers
      .filter((s) => s.totalUniqueCorrect === maxUnique)
      .map((s) => ({
        playerId: s.playerId,
        playerName: s.playerName,
        avatarId: s.avatarId,
        metricValue: s.totalUniqueCorrect,
        metricLabel: formatArabicUniqueCount(s.totalUniqueCorrect),
        secondaryLabel: `${s.totalUniquePercent}% من كل الخانات`,
      }));
  }

  // 3. ملك الهبد: most written rejected answers across the match (>= 1)
  const blufferQualifiers = allStats.filter((s) => s.writtenWrongSlots >= BLUFFER_MIN_WRONG_ANSWERS);
  let blufferWinners: MatchTitleWinner[] = [];
  if (blufferQualifiers.length > 0) {
    const maxWrong = Math.max(...blufferQualifiers.map((s) => s.writtenWrongSlots));
    blufferWinners = blufferQualifiers
      .filter((s) => s.writtenWrongSlots === maxWrong)
      .map((s) => ({
        playerId: s.playerId,
        playerName: s.playerName,
        avatarId: s.avatarId,
        metricValue: s.writtenWrongSlots,
        metricLabel: formatArabicWrongCount(s.writtenWrongSlots),
      }));
  }

  // 4. النسخة الكربون: most duplicate approved answers across the match (>= 2)
  const carbonQualifiers = allStats.filter(
    (s) => s.duplicateApprovedSlots >= CARBON_MIN_DUPLICATE_ANSWERS,
  );
  let carbonWinners: MatchTitleWinner[] = [];
  if (carbonQualifiers.length > 0) {
    const maxDuplicates = Math.max(...carbonQualifiers.map((s) => s.duplicateApprovedSlots));
    carbonWinners = carbonQualifiers
      .filter((s) => s.duplicateApprovedSlots === maxDuplicates)
      .map((s) => ({
        playerId: s.playerId,
        playerName: s.playerName,
        avatarId: s.avatarId,
        metricValue: s.duplicateApprovedSlots,
        metricLabel: formatArabicDuplicateCount(s.duplicateApprovedSlots),
      }));
  }

  // 5. النايم في الأوتوبيس: most empty slots across the match (>= 2)
  const sleepyQualifiers = allStats.filter((s) => s.emptySlots >= SLEEPY_MIN_EMPTY_SLOTS);
  let sleepyWinners: MatchTitleWinner[] = [];
  if (sleepyQualifiers.length > 0) {
    const maxEmpty = Math.max(...sleepyQualifiers.map((s) => s.emptySlots));
    sleepyWinners = sleepyQualifiers
      .filter((s) => s.emptySlots === maxEmpty)
      .map((s) => ({
        playerId: s.playerId,
        playerName: s.playerName,
        avatarId: s.avatarId,
        metricValue: s.emptySlots,
        metricLabel: formatArabicEmptyCount(s.emptySlots),
      }));
  }

  return {
    fast: { id: 'fast', winners: fastWinners },
    joker: { id: 'joker', winners: jokerWinners },
    bluffer: { id: 'bluffer', winners: blufferWinners },
    carbon: { id: 'carbon', winners: carbonWinners },
    sleepy: { id: 'sleepy', winners: sleepyWinners },
  };
}

export function computeMatchTitles(
  room: Pick<PublicRoomState, 'code' | 'matchNumber' | 'players' | 'settings' | 'completedRounds'>,
  computedAt: number = Date.now(),
): MatchTitlesSummary {
  const totalRounds = room.completedRounds.length;
  const playerCount = room.players.length;
  const matchId = buildMatchId(room);
  const eligible =
    totalRounds >= MATCH_TITLES_MIN_ROUNDS && playerCount >= MATCH_TITLES_MIN_PLAYERS;

  if (!eligible) {
    return {
      matchId,
      eligible: false,
      computedAt,
      totalRounds,
      playerCount,
      titles: buildEmptyTitles(),
    };
  }

  const allStats = computePlayerMatchStats(room);
  const candidates = buildCandidateTitles(allStats);
  const selectedIds: MatchTitleId[] = [];

  // Prioritize the core competitive titles when qualified
  if (candidates.fast.winners.length > 0) {
    selectedIds.push('fast');
  }
  if (candidates.joker.winners.length > 0) {
    selectedIds.push('joker');
  }

  // Fill remaining slots up to 3 with the strongest standout fun titles
  const rankedFunIds = FUN_TITLE_IDS
    .filter((id) => candidates[id].winners.length > 0)
    .sort((a, b) => {
      const valA = candidates[a].winners[0]?.metricValue ?? 0;
      const valB = candidates[b].winners[0]?.metricValue ?? 0;
      if (valB !== valA) return valB - valA;
      return FUN_TITLE_IDS.indexOf(a) - FUN_TITLE_IDS.indexOf(b);
    });

  for (const id of rankedFunIds) {
    if (selectedIds.length >= MAX_DISPLAYED_MATCH_TITLES) break;
    selectedIds.push(id);
  }

  // Safety fallback so we always show exactly 3 cards even in ultra-rare zero-activity matches
  for (const id of FALLBACK_TITLE_IDS) {
    if (selectedIds.length >= MAX_DISPLAYED_MATCH_TITLES) break;
    if (!selectedIds.includes(id)) {
      selectedIds.push(id);
    }
  }

  selectedIds.sort((a, b) => DISPLAY_ORDER.indexOf(a) - DISPLAY_ORDER.indexOf(b));

  return {
    matchId,
    eligible: true,
    computedAt,
    totalRounds,
    playerCount,
    titles: selectedIds.slice(0, MAX_DISPLAYED_MATCH_TITLES).map((id) => candidates[id]),
  };
}
