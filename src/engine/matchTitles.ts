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
export const FAST_MIN_UNIQUE_PERCENT = 70;
export const KNOWLEDGE_MIN_UNIQUE_PERCENT = 50;
export const BLUFFER_MIN_WRONG_ANSWERS = 3;

export interface MatchTitleMeta {
  id: MatchTitleId;
  name: string;
  criterion: string;
}

export const MATCH_TITLES_META: Record<MatchTitleId, MatchTitleMeta> = {
  fast: {
    id: 'fast',
    name: 'السريع',
    criterion: 'أكثر من ضغط «أتوبيس كومبليت» بنسبة 70%+ صحيحة وفريدة في تلك الجولات',
  },
  knowledge: {
    id: 'knowledge',
    name: 'خبير المعلومات',
    criterion: 'أعلى نسبة إجابات صحيحة وفريدة في كل خانات المباراة (50% على الأقل)',
  },
  bluffer: {
    id: 'bluffer',
    name: 'الهبيد',
    criterion: 'أكثر عدد إجابات مكتوبة وخاطئة (3 على الأقل، دون احتساب الفارغ)',
  },
};

export interface PlayerMatchStats {
  playerId: string;
  playerName: string;
  avatarId: AvatarId;
  autobusPressedRounds: number;
  autobusTotalSlots: number;
  autobusUniqueCorrect: number;
  autobusUniquePercent: number;
  totalMatchSlots: number;
  totalUniqueCorrect: number;
  totalUniquePercent: number;
  writtenWrongSlots: number;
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
    let autobusPressedRounds = 0;
    let autobusTotalSlots = 0;
    let autobusUniqueCorrect = 0;
    let totalUniqueCorrect = 0;
    let writtenWrongSlots = 0;

    for (const round of room.completedRounds) {
      const pressedAutobus =
        round.endReason === 'autobus_complete' && round.endedByPlayerId === player.id;

      if (pressedAutobus) {
        autobusPressedRounds += 1;
        autobusTotalSlots += categoriesPerRound;
      }

      for (const categoryId of categoryIds) {
        const key = makeAnswerKey(player.id, categoryId);
        const ev = round.evaluatedAnswers[key];
        if (!ev) continue;

        const isUniqueCorrect = Boolean(ev.isApproved && !ev.isDuplicate);
        if (isUniqueCorrect) {
          totalUniqueCorrect += 1;
          if (pressedAutobus) {
            autobusUniqueCorrect += 1;
          }
        } else if (!ev.isEmpty && !ev.isApproved) {
          writtenWrongSlots += 1;
        }
      }
    }

    const autobusUniquePercent =
      autobusTotalSlots > 0 ? Math.floor((autobusUniqueCorrect * 100) / autobusTotalSlots) : 0;
    const totalUniquePercent =
      totalMatchSlots > 0 ? Math.floor((totalUniqueCorrect * 100) / totalMatchSlots) : 0;

    return {
      playerId: player.id,
      playerName: player.name,
      avatarId: player.avatarId,
      autobusPressedRounds,
      autobusTotalSlots,
      autobusUniqueCorrect,
      autobusUniquePercent,
      totalMatchSlots,
      totalUniqueCorrect,
      totalUniquePercent,
      writtenWrongSlots,
    };
  });
}

function buildEmptyTitles(): MatchTitleResult[] {
  return [
    { id: 'fast', winners: [] },
    { id: 'knowledge', winners: [] },
    { id: 'bluffer', winners: [] },
  ];
}

function formatArabicRoundCount(count: number): string {
  if (count === 1) return 'جولة واحدة';
  if (count === 2) return 'جولتان';
  if (count >= 3 && count <= 10) return `${count} جولات`;
  return `${count} جولة`;
}

function formatArabicWrongCount(count: number): string {
  if (count === 1) return 'إجابة خاطئة واحدة';
  if (count === 2) return 'إجابتان خاطئتان';
  if (count >= 3 && count <= 10) return `${count} إجابات خاطئة`;
  return `${count} إجابة خاطئة`;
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

  // 1. السريع (Fast)
  const fastQualifiers = allStats.filter(
    (s) =>
      s.autobusPressedRounds > 0 &&
      s.autobusTotalSlots > 0 &&
      s.autobusUniqueCorrect * 100 >= s.autobusTotalSlots * FAST_MIN_UNIQUE_PERCENT,
  );
  let fastWinners: MatchTitleWinner[] = [];
  if (fastQualifiers.length > 0) {
    const maxPresses = Math.max(...fastQualifiers.map((s) => s.autobusPressedRounds));
    fastWinners = fastQualifiers
      .filter((s) => s.autobusPressedRounds === maxPresses)
      .map((s) => ({
        playerId: s.playerId,
        playerName: s.playerName,
        avatarId: s.avatarId,
        metricValue: s.autobusPressedRounds,
        metricLabel: formatArabicRoundCount(s.autobusPressedRounds),
        secondaryLabel: `دقة فريدة ${s.autobusUniquePercent}% (${s.autobusUniqueCorrect}/${s.autobusTotalSlots})`,
      }));
  }

  // 2. خبير المعلومات (Knowledge)
  const knowledgeQualifiers = allStats.filter(
    (s) =>
      s.totalMatchSlots > 0 &&
      s.totalUniqueCorrect * 100 >= s.totalMatchSlots * KNOWLEDGE_MIN_UNIQUE_PERCENT,
  );
  let knowledgeWinners: MatchTitleWinner[] = [];
  if (knowledgeQualifiers.length > 0) {
    const maxUnique = Math.max(...knowledgeQualifiers.map((s) => s.totalUniqueCorrect));
    knowledgeWinners = knowledgeQualifiers
      .filter((s) => s.totalUniqueCorrect === maxUnique)
      .map((s) => ({
        playerId: s.playerId,
        playerName: s.playerName,
        avatarId: s.avatarId,
        metricValue: s.totalUniquePercent,
        metricLabel: `${s.totalUniquePercent}%`,
        secondaryLabel: `${s.totalUniqueCorrect} من ${s.totalMatchSlots} إجابة فريدة`,
      }));
  }

  // 3. الهبيد (Bluffer)
  const blufferQualifiers = allStats.filter(
    (s) => s.writtenWrongSlots >= BLUFFER_MIN_WRONG_ANSWERS,
  );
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

  return {
    matchId,
    eligible: true,
    computedAt,
    totalRounds,
    playerCount,
    titles: [
      { id: 'fast', winners: fastWinners },
      { id: 'knowledge', winners: knowledgeWinners },
      { id: 'bluffer', winners: blufferWinners },
    ],
  };
}
