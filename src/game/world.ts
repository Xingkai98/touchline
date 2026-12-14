import type { InboxMessage, TeamSetup, World } from './types';
import { CLUB_DEFS, createClubs, generatePlayers } from './data';
import { createFixtures, PRESEASON_DATE, SEASON_START_DATE } from './league';
import { formatDate } from './format';
import { autoPickSetup } from './tactics';
import { createRng } from './rng';

export const WORLD_VERSION = 1;

function initialMessage(
  partial: Omit<InboxMessage, 'id' | 'read'>,
  index: number,
): InboxMessage {
  return { ...partial, id: `msg-init-${index}`, read: false };
}

/**
 * Build a fresh career world for the chosen club.
 * Everything is deterministic from `seed`, except timestamps used only for save metadata.
 */
export function createWorld(userClubId: string, managerName = '林澈', seed = 2027): World {
  const clubs = createClubs();
  if (!clubs[userClubId]) throw new Error(`Unknown club ${userClubId}`);
  const players = generatePlayers(CLUB_DEFS, userClubId, seed);
  const fixtures = createFixtures(Object.keys(clubs), seed, SEASON_START_DATE);
  const setups: Record<string, TeamSetup> = {};
  const world: World = {
    version: WORLD_VERSION,
    seed,
    season: 2027,
    seasonLabel: '2027 赛季',
    managerName: managerName.trim() || '林澈',
    createdAt: Date.now(),
    clubs,
    players,
    fixtures,
    setups,
    userClubId,
    currentRound: 0,
    inbox: [],
    training: { focus: 'balanced', intensity: 'normal' },
    transfers: { history: [] },
    seasonHistory: [],
    currentDate: PRESEASON_DATE,
  };

  for (const clubId of Object.keys(clubs)) {
    world.setups[clubId] = autoPickSetup(world, clubId, clubs[clubId].formation, clubs[clubId].tactics);
  }

  const userClub = clubs[userClubId];
  const firstFixture = fixtures.find((f) => (f.homeId === userClubId || f.awayId === userClubId) && f.round === 0);
  const firstOpp = firstFixture ? clubs[firstFixture.homeId === userClubId ? firstFixture.awayId : firstFixture.homeId] : undefined;
  const rng = createRng(`${seed}:welcome`);
  const squad = Object.values(players).filter((p) => p.clubId === userClubId);
  const star = [...squad].sort((a, b) => b.ovr - a.ovr)[0];

  let idx = 1;
  world.inbox.push(
    initialMessage(
      {
        date: PRESEASON_DATE,
        from: '董事会',
        fromRole: '俱乐部主席',
        subject: `欢迎来到${userClub.name}：${userClub.expectationLabel}`,
        body: [
          `主教练 ${world.managerName}，欢迎执掌${userClub.name}。`,
          `这里是${userClub.city}，${userClub.stadium}的看台已经等待了一个冬天。董事会为你准备了 ${userClub.budget.toLocaleString('en-US')} 万欧的转会预算，以及 ${userClub.wageBudget.toLocaleString('en-US')} 万欧的年度薪资空间。`,
          `本赛季董事会的要求很明确：${userClub.expectationLabel}（目标排名：第 ${userClub.targetRank} 名）。${userClub.targetRank <= 4 ? '这家俱乐部只为荣誉而战。' : userClub.targetRank >= 10 ? '先活下来，再谈其他。' : '稳扎稳打，争取给球迷一个惊喜。'}`,
          `—— 俱乐部主席`,
        ].join('\n'),
        tag: 'board',
        round: 0,
      },
      idx++,
    ),
    initialMessage(
      {
        date: PRESEASON_DATE,
        from: '周启明',
        fromRole: '助理教练',
        subject: '一线队已就位：先看看你的牌面',
        body: [
          `主教练，一线队 ${squad.length} 名球员已经集结完毕。`,
          star ? `球队的头号球星是 ${star.name}（${star.position}，能力值 ${star.ovr}），球迷们都在期待他的表现。` : '',
          `我在「战术」页面为你准备了默认的 ${userClub.formation} 体系；你也可以随时更换阵型、调整比赛心态与压迫强度。别忘了去「训练」页面安排本周的训练重点。`,
          firstOpp && firstFixture
            ? `新赛季首轮，我们将在 ${formatDate(firstFixture.date)} ${firstFixture.homeId === userClubId ? '坐镇主场' : '客场'}迎战${firstOpp.name}。`
            : '',
          `—— 助理教练 · 周启明`,
        ]
          .filter(Boolean)
          .join('\n'),
        tag: 'club',
        round: 0,
      },
      idx++,
    ),
    initialMessage(
      {
        date: PRESEASON_DATE,
        from: '转会部',
        fromRole: '体育总监',
        subject: '转会市场开启：补强名单已整理',
        body: [
          `主教练，本赛季的转会市场已经开放。`,
          `我们在「转会」页面整理了一份可操作的引援名单：包括其他俱乐部挂牌的球员和几名自由身球员。签约时请留意转会预算、薪资空间以及一线队人数上限（26 人）。`,
          `另外，你也可以出售队内球员回笼资金，但请保证阵容不少于 16 人。`,
          `—— 体育总监`,
        ].join('\n'),
        tag: 'transfer',
        round: 0,
      },
      idx++,
    ),
  );

  // A little pre-season variety: a random morale bump for a couple of players.
  const lucky = rng.shuffle(squad).slice(0, 2);
  for (const p of lucky) {
    p.morale = Math.min(95, p.morale + 4);
    p.form = Math.min(85, p.form + 5);
  }

  return world;
}

export function cloneWorld(world: World): World {
  return structuredClone(world);
}
