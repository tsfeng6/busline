import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  challengeCities,
  challengeExclusionFactor,
  challengeMultiplier,
  challengeProvinceLabel,
  challengeRules,
  modes,
  phase,
  roundMode,
  validChallenge,
  validSettings,
  type Challenge,
} from '../src/utils/provinceChallenge';
import { cleanCountySeatName } from '../src/utils/localTransit';
import { contestRules, MAX_MULTIPLIER } from '../src/utils/contestRules';

const challenge: Challenge = { id: 'a', type: 'province', province: '湖南省', provinces: ['湖南省'], name: '湖南', modes: [...modes], start: 10, end: 20, ended: false };
const settings = { tags: ['expand', 'no-base', 'no-stops', 'fill', 'hints-3'], excluded: ['长沙市'] };

test('mixed challenge uses unified 1x base multiplier, even exclusion discount (min 0.5x), and rotates modes', () => {
  assert.ok(validChallenge(challenge));
  assert.ok(validSettings(challenge, settings));
  assert.equal(challengeMultiplier(challenge, { tags: [], excluded: [] }), 1);

  const totalCities = challengeCities(challenge).length; // 14 cities in Hunan -> maxExcludable = 13
  assert.equal(challengeExclusionFactor(0, totalCities), 1);
  assert.equal(challengeExclusionFactor(totalCities - 1, totalCities), 0.5);
  assert.equal(challengeExclusionFactor(1, 2), 0.5);

  // Selected tags: expand(2) * no-base(2) * no-stops(1.5) * fill(3) * hints-3(1.5) = 27
  const expected = Math.min(MAX_MULTIPLIER, Math.round(27 * challengeExclusionFactor(1, totalCities) * 10000) / 10000);
  assert.equal(challengeMultiplier(challenge, settings), expected);

  const run = { challenge, ...settings, token: 'random' };
  for (let i = 0; i < 16; i += modes.length) assert.deepEqual(new Set(modes.map((_, j) => roundMode(run, i + j))), new Set(modes));
  modes.forEach(m => {
    const r = challengeRules(m, settings, challenge);
    assert.equal(r.timeLimit, 300);
    assert.equal(r.hintLimit, 3);
    assert.equal(r.multiplier, expected);
  });
});

test('challenge and contest multipliers cap at 50x', () => {
  assert.equal(MAX_MULTIPLIER, 50);
  assert.equal(challengeMultiplier(challenge, {
    tags: ['expand', 'all-city', 'no-base', 'no-stops', 'fill', 'hints-0'], excluded: [],
  }), 50);
  assert.equal(contestRules('line', ['unlimited', 'all-city', 'no-base', 'no-stops', 'hints-0', 'time-5', 'fill']).multiplier, 50);
});

test('multi-province challenges support multiple provinces and cross-province city exclusion', () => {
  const multi: Challenge = {
    id: 'b',
    type: 'province',
    province: '北京市',
    provinces: ['北京市', '天津市', '河北省'],
    name: '京津冀挑战赛',
    modes: ['line', 'county'],
    start: 10,
    end: 20,
    ended: false,
  };
  assert.ok(validChallenge(multi));
  assert.equal(challengeProvinceLabel(multi), '北京市、天津市、河北省');
  assert.ok(challengeCities(multi).includes('北京市'));
  assert.ok(challengeCities(multi).includes('天津市'));
  assert.ok(challengeCities(multi).includes('石家庄市'));
  assert.ok(validSettings(multi, { tags: [], excluded: ['北京市', '天津市'] }));
  // Reject duplicate provinces
  assert.ok(!validChallenge({ ...multi, provinces: ['北京市', '北京市'] }));
});

test('schedule and incompatible selections', () => {
  assert.deepEqual([9, 10, 20].map(t => phase(challenge, t)), ['未开始', '进行中', '已结束']);
  assert.equal(phase({ ...challenge, ended: true }, 12), '已结束');
  assert.ok(!validSettings(challenge, { ...settings, tags: ['fill', 'nearby'] }));
  assert.ok(!validSettings({ ...challenge, province: '北京市', provinces: ['北京市'] }, { tags: [], excluded: ['北京市'] }));
  assert.ok(!validSettings({ ...challenge, modes: ['county'] }, settings));
});

test('cleanCountySeatName removes 区委区/市委市/县委县 and invalid 1-char/historical names while preserving real districts', () => {
  assert.equal(cleanCountySeatName('区委区', '三门峡市'), null);
  assert.equal(cleanCountySeatName('市委市', '济南市'), null);
  assert.equal(cleanCountySeatName('县委县', '保定市'), null);
  assert.equal(cleanCountySeatName('旗委旗', '兴安盟'), null);
  assert.equal(cleanCountySeatName('湖滨区委区', '三门峡市'), '湖滨区');
  assert.equal(cleanCountySeatName('川汇区区委区', '周口市'), '川汇区');
  assert.equal(cleanCountySeatName('东营区', '东营市'), '东营区');
  assert.equal(cleanCountySeatName('长沙县', '长沙市'), '长沙县');
  assert.equal(cleanCountySeatName('老县', '宜宾市'), null);
  assert.equal(cleanCountySeatName('原市', '烟台市'), null);
  assert.equal(cleanCountySeatName('九原区', '包头市'), '九原区');
  assert.equal(cleanCountySeatName('海淀区', '北京市'), '海淀区');
});

test('Beijing leaderboard uses the same 24x as playing all 46 questions', () => {
  const beijing: Challenge = {...challenge, province:'北京市', provinces:['北京市'], modes:['line','station','accessibility']};
  const config = {tags:['expand','no-base','no-stops','hints-0','nearby'],excluded:[]};
  assert.ok(validSettings(beijing,config));
  assert.equal(46*challengeMultiplier(beijing,config),1104);
  for(const mode of beijing.modes) assert.equal(challengeRules(mode,config,beijing).multiplier,24);
});

test('fixed stages inherit overrides and charge only once, with final rounding',async()=>{
  const {freshDesign,questionRules,stageAt,startingTags,challengeScore}=await import('../src/utils/provinceChallenge');
  const design=freshDesign();
  design.tags.fill={state:'default',factor:2.5};
  design.tags.expand={state:'off',factor:2};
  design.stages=[
    {from:3,name:'进阶',seconds:40,factor:2,force:['fill']},
    {from:5,name:'极限',seconds:20,factor:3.5,force:['hints-0']},
  ];
  const c:Challenge={...challenge,design,modes:['line']};
  const run={challenge:c,tags:startingTags(c),excluded:[],token:'example'};
  assert.ok(validChallenge(c));
  assert.deepEqual(run.tags,['fill']);
  assert.ok(!validSettings(c,{...run,tags:['expand']}));
  assert.equal(questionRules(run,1).multiplier,2.5);
  assert.equal(questionRules(run,3).multiplier,2);
  assert.equal(questionRules(run,5).hintLimit,0);
  assert.equal(questionRules(run,5).timeLimit,20);
  assert.deepEqual(stageAt(c,run,5).tags,['fill','hints-0']);
  assert.equal(challengeScore(run,6),16);
  assert.equal(challengeScore(run,5),13);
  assert.ok(!validChallenge({...c,design:{...design,limit:4}}));
  assert.ok(!validChallenge({...c,design:{...design,colors:['url(bad)','#ffffff']}}));
  design.stages[1].from=3;
  assert.ok(!validChallenge(c));
});

test('weekly slot uses Beijing Monday, excludes self and still counts ended challenges', async () => {
  const { weeklyConflict } = await import('../src/utils/provinceChallenge');
  const start = Date.parse('2026-12-21T00:00:00+08:00');
  const item = {...challenge, start, labels:['周度挑战'], ended:true};
  assert.equal(weeklyConflict({...item,start:start-1},[item]), undefined);
  assert.equal(weeklyConflict({...item,start:start+604799999},[item]), item);
  assert.equal(weeklyConflict({...item,start:start+604800000},[item]), undefined);
  assert.equal(weeklyConflict(item,[item],item.id), undefined);
  assert.equal(weeklyConflict({...item,labels:['月度挑战']},[item]), undefined);
});
