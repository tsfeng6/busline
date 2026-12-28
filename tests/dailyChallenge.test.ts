import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dailyConfig, dailyPaper, gradeDailyAnswer, randomDailyPlan } from '../src/server/routeEdit/dailyChallenge';
import {
  DAILY_MAX_SCORE,
  DAILY_QUESTION_MAX,
  DAILY_QUESTION_SECONDS,
  dailyModes,
  dailyQuestionScore,
  dailySeconds,
  type DailyPlan,
} from '../src/utils/dailyPlan';
import { groupChallenges } from '../src/utils/lobbyGroups';
import { validChallenge, validSettings, questionRules, roundMode, type Challenge, type Run } from '../src/utils/provinceChallenge';

test('dailyConfig and dailyPaper resolve all five fixed-mode picks and enforce validation', async () => {
  const now = Date.parse('2026-12-27T04:00:00Z'); // 2026-12-27 12:00 +08:00
  const lines = [1, 2, 3].map((n) => ({
    id: 'line-' + n,
    name: `${n}路(起点${n}--终点${n})`,
    suspended: false,
    path: Array.from({ length: 6 }, (_, j) => [116.38 + j * 0.005, 39.9 + n * 0.002] as [number, number]),
    via_stops: Array.from({ length: 6 }, (_, j) => ({
      name: j === 2 ? '西单' : `站${n}-${j}`,
      location: { lng: 116.38 + j * 0.005, lat: 39.9 + n * 0.002 },
    })),
  }));
  const catalog = {
    byTarget: new Map(lines.map((l, index) => [l.id, { ...l, part: 0, index }])),
    readPart: async () => ({ lines }),
  };
  const linePick = (n: number): DailyPlan['picks'][number] => ({
    type: 'busline',
    id: 'line-' + n,
    name: lines[n - 1].name,
    baseName: `${n}路`,
    city: '北京市',
    startStop: `起点${n}`,
    endStop: `终点${n}`,
    stime: '05:30',
    etime: '23:00',
    suspended: false,
  });
  const stopPick = (lat: number): DailyPlan['picks'][number] => ({
    type: 'busstop',
    name: '西单',
    city: '北京市',
    location: [116.39, lat],
    lineCount: 2,
    sampleLines: '1路、2路',
  });
  const plan: DailyPlan = {
    date: '2026-12-27',
    city: '北京市',
    picks: [
      linePick(1),
      stopPick(39.902),
      stopPick(39.904),
      linePick(2),
      linePick(3),
    ],
  };

  const cfg = dailyConfig(plan, now);
  assert.equal(cfg.id, 'daily-2026-12-27');
  assert.equal(cfg.dailyCity, '北京市');
  assert.equal(cfg.province, '北京市');
  assert.deepEqual(cfg.modes, [...dailyModes]);
  assert.equal(cfg.design?.limit, 5);
  assert.equal(cfg.design?.minutes, 150);
  assert.equal(cfg.design?.seconds, DAILY_QUESTION_SECONDS);

  // Reject past dates
  assert.throws(() => dailyConfig({ ...plan, date: '2026-12-26' }, now));
  // Reject wrong pick type on station slot
  assert.throws(() => dailyConfig({ ...plan, picks: [plan.picks[0], plan.picks[0], plan.picks[2], plan.picks[3], plan.picks[4]] }, now));

  const paper = await dailyPaper({ get: async () => catalog } as unknown as Parameters<typeof dailyPaper>[0], plan);
  assert.equal(paper.length, 5);
  // Q1: guess line, no basemap, fill-in
  assert.equal(paper[0].isFillIn, true);
  assert.equal(paper[0].showBasemap, false);
  assert.equal(paper[0].showStops, true);
  assert.equal(paper[0].route, undefined);
  assert.equal(paper[0].lineInfos?.length, 1);
  // Q2: guess station, network context only, no basemap, no stops, fill-in
  assert.equal(paper[1].isFillIn, true);
  assert.equal(paper[1].showBasemap, false);
  assert.equal(paper[1].showStops, false);
  assert.equal(paper[1].correctAnswer, '西单');
  assert.ok((paper[1].contextPaths?.length ?? 0) > 0);
  // Q3: accessibility guess station, fill-in
  assert.equal(paper[2].isFillIn, true);
  assert.equal(paper[2].showStops, true);
  assert.ok((paper[2].lineInfos?.length ?? 0) >= 1);
  // Q4 & Q5: memory and freehand drawing routes
  assert.equal(paper[3].isFillIn, false);
  assert.equal(paper[3].showBasemap, true);
  assert.ok(paper[3].route && paper[3].route.stops.length >= 2);
  assert.equal(paper[4].isFillIn, false);
  assert.equal(paper[4].showBasemap, false);
  assert.ok(paper[4].route && paper[4].route.stops.length >= 2);

  // Verify fixed round modes, timers, and lobby grouping
  const run: Run = { challenge: cfg, token: 't', tags: [], excluded: [], dailyQuestions: paper };
  for (let i = 0; i < 5; i++) {
    assert.equal(roundMode(run, i), dailyModes[i]);
    const rules = questionRules(run, i + 1);
    assert.equal(rules.timeLimit, dailySeconds[i]);
    assert.equal(rules.multiplier, 1);
  }
  const grouped = groupChallenges([cfg], now, '', '');
  assert.equal(grouped.daily?.id, cfg.id);
  assert.equal(grouped.monthly, undefined);

  // Scoring: 5 * 200 = 1000 max, distance-graded fill-in + existing drawing score + time bonus
  assert.equal(DAILY_QUESTION_MAX * 5, DAILY_MAX_SCORE);
  assert.equal(dailyQuestionScore(1, 5000).score, 200);
  assert.equal(dailyQuestionScore(1, DAILY_QUESTION_SECONDS * 1000).score, 160);
  assert.equal(dailyQuestionScore(0, 1000).score, 0);

  const mockBaseline = { get: async () => catalog } as unknown as Parameters<typeof gradeDailyAnswer>[0];
  // Q1 line: exact vs nearby corridor (line-2 is ~222m north of line-1) vs unknown
  const q1Exact = await gradeDailyAnswer(mockBaseline, '北京市', paper[0], 0, { answer: paper[0].correctAnswer, elapsedMs: 8000 });
  assert.equal(q1Exact.exact, true);
  assert.equal(q1Exact.score, 200);
  const q1Near = await gradeDailyAnswer(mockBaseline, '北京市', paper[0], 0, { answer: lines[1].name, pick: linePick(2), elapsedMs: 10000 });
  assert.equal(q1Near.exact, false);
  assert.ok(q1Near.distanceMeters !== null && q1Near.distanceMeters < 400);
  assert.ok(q1Near.score >= 160 && q1Near.score < 200);
  const q1Missing = await gradeDailyAnswer(mockBaseline, '北京市', paper[0], 0, { answer: '不存在999路', elapsedMs: 10000 });
  assert.equal(q1Missing.score, 0);

  // Q2 station: exact vs nearby stop (~222m) vs far stop (>12km)
  const q2Exact = await gradeDailyAnswer(mockBaseline, '北京市', paper[1], 1, { answer: '西单', elapsedMs: 10000 });
  assert.equal(q2Exact.score, 200);
  const q2Near = await gradeDailyAnswer(mockBaseline, '北京市', paper[1], 1, {
    answer: '相邻站',
    pick: { ...stopPick(39.904), name: '相邻站' },
    elapsedMs: 10000,
  });
  assert.equal(q2Near.exact, false);
  assert.ok(q2Near.distanceMeters !== null && q2Near.distanceMeters > 150 && q2Near.distanceMeters < 350);
  assert.ok(q2Near.score >= 160 && q2Near.score < 200);
  const q2Far = await gradeDailyAnswer(mockBaseline, '北京市', paper[1], 1, {
    answer: '远郊站',
    pick: { ...stopPick(40.15), name: '远郊站' },
    elapsedMs: 10000,
  });
  assert.equal(q2Far.score, 0);

  // Q4 & Q5 drawing: reuses 0..100 score + time bonus
  const q4Fast = await gradeDailyAnswer(mockBaseline, '北京市', paper[3], 3, { answer: '80', drawingScore: 80, elapsedMs: 10000 });
  assert.equal(q4Fast.score, 160);
  const q4Slow = await gradeDailyAnswer(mockBaseline, '北京市', paper[3], 3, { answer: '80', drawingScore: 80, elapsedMs: 900_000 });
  assert.ok(q4Slow.score < q4Fast.score && q4Slow.score >= 128);
});

test('drawing-only challenges respect timers and exclude quiz-only bonuses', () => {
  const challenge: Challenge = { name: '绘制', type: 'province', province: '北京市', id: 'draw', modes: ['memory', 'freehand'], start: 1, end: 2, ended: false };
  assert.ok(validChallenge(challenge));
  assert.equal(validSettings(challenge, { tags: ['hints-0'], excluded: [] }), false);
  const rules = questionRules({ challenge, token: 'x', tags: [], excluded: [] }, 1);
  assert.equal(rules.timeLimit, 300);
  assert.ok(rules.showBasemap);
});

test('community challenges group into dedicated 社区挑战 section', () => {
  const now = Date.parse('2026-12-27T05:00:00Z');
  const community: Challenge = {
    id: 'comm-1',
    name: '长三角郊区环线',
    type: 'province',
    province: '江苏省',
    provinces: ['江苏省', '浙江省'],
    modes: ['line', 'station'],
    labels: ['社区挑战'],
    communityAuthor: '公交迷小王',
    permanent: true,
    start: now - 1000,
    end: now + 3650 * 86400000,
    ended: false,
  };
  assert.ok(validChallenge(community));
  const grouped = groupChallenges([community], now, '', '');
  assert.deepEqual(grouped.names, ['社区挑战']);
  assert.equal(grouped.groups.get('社区挑战')?.[0]?.id, 'comm-1');
});

test('randomDailyPlan selects only mainstream regular routes and busy multi-route stops', async () => {
  const mkLine = (id: string, name: string, stopNames: string[], latOffset = 0) => ({
    id,
    name,
    suspended: false,
    path: Array.from({ length: 10 }, (_, j) => [116.3 + j * 0.01, 39.9 + latOffset] as [number, number]),
    via_stops: stopNames.map((s, j) => ({
      name: s,
      location: { lng: 116.3 + j * 0.01, lat: 39.9 + latOffset },
    })),
  });
  const lines = [
    mkLine('r1', '1路(东--西)', ['人民广场', '中山公园', '火车站', '文化宫', '体育馆', '图书馆', '中心医院', '南站']),
    mkLine('r2', '2路(东--西)', ['人民广场', '中山公园', '火车站', '北门', '西门', '南门', '东门', '总站']),
    mkLine('r3', '3路(东--西)', ['人民广场', '中山公园', '火车站', '科技园', '大学城', '软件园', '新区', '客运站']),
    mkLine('r4', '4路(东--西)', ['人民广场', '中山公园', '火车站', '工业园', '物流园', '高新区', '政务中心', '会展中心']),
    // Niche routes that MUST be excluded
    mkLine('n1', '定制公交1号', ['偏僻村1', '偏僻村2', '偏僻村3', '偏僻村4', '偏僻村5', '偏僻村6', '偏僻村7', '偏僻村8'], 0.05),
    mkLine('n2', '1路区间', ['人民广场', '偏僻村A', '偏僻村B', '偏僻村C', '偏僻村D', '偏僻村E', '偏僻村F', '偏僻村G'], 0.06),
  ];
  const catalog = {
    byTarget: new Map(lines.map((l, index) => [l.id, { ...l, part: 0, index }])),
    readPart: async () => ({ lines }),
  };
  const mockBaseline = { get: async () => catalog } as unknown as Parameters<typeof randomDailyPlan>[0];
  const result = await randomDailyPlan(mockBaseline, '北京市');
  assert.equal(result.city, '北京市');
  assert.equal(result.picks.length, 5);
  // Q1, Q4, Q5 must be regular lines (never 定制公交1号 or 1路区间)
  for (const idx of [0, 3, 4]) {
    const p = result.picks[idx];
    assert.equal(p.type, 'busline');
    assert.ok(['r1', 'r2', 'r3', 'r4'].includes(p.id));
  }
  // Q2, Q3 must be busy multi-route stops (人民广场 / 中山公园 / 火车站, served by all 4 regular routes)
  for (const idx of [1, 2]) {
    const p = result.picks[idx];
    assert.equal(p.type, 'busstop');
    assert.ok(['人民广场', '中山公园', '火车站'].includes(p.name));
    assert.ok(p.lineCount >= 4);
  }
});
