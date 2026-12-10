import { citySearchApiStatus } from '../src/utils/citySearchApi';
import {CITY_DETAIL_ZOOM} from '../src/utils/cityOverview';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import { contestRouteEndpoints } from '../src/utils/contestRouteName';

test('map route cards keep branch annotations out of Pinghu 317 station names', () => {
  const ast = ts.createSourceFile('App.tsx', fs.readFileSync('src/App.tsx', 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let declaration: ts.VariableDeclaration | undefined;
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText(ast) === 'parseLineInfo') declaration = node;
    ts.forEachChild(node, visit);
  };
  visit(ast);
  assert.ok(declaration);
  const code = ts.transpile(`const ${declaration.getText(ast)};`, { target: ts.ScriptTarget.ES2022 });
  const parse = new Function('contestRouteEndpoints', 'showUserSubmittedData', 'fetchedLinesCache',
    `${code}\nreturn parseLineInfo;`)(contestRouteEndpoints, false, { current: new Map() });
  for (const [variant, start, end] of [
    ['萃贞', '野桥村', '新埭站'],
    ['萃贞', '新埭站', '野桥村'],
    ['吕青公路', '新埭站', '吕青公路'],
    ['吕青公路', '吕青公路', '新埭站'],
  ]) {
    assert.deepEqual(parse(`平湖317路(${variant})(${start}--${end})`), { name: '平湖317路', start, end });
  }
  assert.deepEqual(parse('1路(甲(东门)--乙)'), { name: '1路', start: '甲(东门)', end: '乙' });
  assert.deepEqual(parse('环一线外环'), { name: '环一线外环', start: '-', end: '-' });
});

test('map browsing reads only city summaries and discards results from the previous city', async () => {
  const source = fs.readFileSync('src/App.tsx', 'utf8');
  const ast = ts.createSourceFile('App.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let arrow: ts.Node | undefined;
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && node.expression.getText(ast) === 'useEffect'
      && node.arguments[0]?.getText(ast).includes('setPublishedCitySummary(city')) arrow = node.arguments[0];
    ts.forEachChild(node, visit);
  };
  visit(ast);
  assert.ok(arrow);
  const code = ts.transpile(`const effect = ${arrow.getText(ast)};`, { target: ts.ScriptTarget.ES2022 });
  for (const scenario of ['published', 'missing', 'zoomed-out', 'cancelled'] as const) {
    const summaries: unknown[] = [], notices: unknown[] = [], jobs: Array<() => void> = [];
    const city = { city: '北京市', lineDirections: 1000 };
    let complete: (value: unknown) => void = () => {};
    const scope = {
      CITY_DETAIL_ZOOM, sharedCityDataEnabled: true, mapInstance: {}, showMinigameModal: false, onboardingStep: 0,
      appSettingsVisible: false, zoomLevel: scenario === 'zoomed-out' ? 8 : 15, currentCity: '北京市',
      loadPublishedCities: () => new Promise(resolve => { complete = resolve; }),
      loadSharedCity: () => { throw Error('Viewport browsing must not load a full snapshot'); },
      setPublishedCitySummary: (value: unknown) => summaries.push(value), setCityDataNotice: (value: unknown) => notices.push(value),
      setTimeout: (job: () => void) => { jobs.push(job); return 1; }, clearTimeout() {},
    };
    const cleanup = Function('scope', `with(scope){${code};return effect();}`)(scope);
    jobs.forEach(job => job());
    if (scenario === 'cancelled') cleanup();
    complete(scenario === 'missing' ? [] : [city]);
    await Promise.resolve();
    if (scenario === 'published') {
      assert.deepEqual(summaries, [city]);
      assert.deepEqual(notices, [null]);
    } else if (scenario === 'missing') {
      assert.deepEqual(summaries, [null]);
      assert.deepEqual(notices, ['北京市']);
    } else {
      assert.deepEqual(summaries, []);
      assert.deepEqual(notices, scenario === 'zoomed-out' ? [null] : []);
    }
    cleanup?.();
  }
});

test('city collection requires both visitor credentials independently of the public map',()=>{
 const key='a'.repeat(32),securityCode='b'.repeat(32);
 assert.equal(citySearchApiStatus(false,key,securityCode),'missing');
 assert.equal(citySearchApiStatus(true,key,''),'missing');
 assert.equal(citySearchApiStatus(true,'invalid',securityCode),'missing');
 assert.equal(citySearchApiStatus(true,' '+key+' ',securityCode),'ready');
});

test('terms require reaching the real scroll bottom and an explicit checkbox; consent is versioned locally',async()=>{
 const {reachedTermsEnd,canAcceptTerms,acceptTerms,hasAcceptedTerms,TERMS_ACCEPTANCE_KEY}=await import('../src/utils/onboardingConsent');
 assert.equal(reachedTermsEnd({scrollTop:0,scrollHeight:3000,clientHeight:320}),false);
 assert.equal(reachedTermsEnd({scrollTop:2678.5,scrollHeight:3000,clientHeight:320}),true);
 assert.equal(reachedTermsEnd({scrollTop:0,scrollHeight:0,clientHeight:0}),false);
 assert.equal(reachedTermsEnd({scrollTop:NaN,scrollHeight:3000,clientHeight:320}),false);
 assert.equal(reachedTermsEnd({scrollTop:0,scrollHeight:200,clientHeight:320}),true);
 assert.equal(canAcceptTerms(false,true),false);assert.equal(canAcceptTerms(true,false),false);assert.equal(canAcceptTerms(true,true),true);
 const values=new Map<string,string>(),storage={getItem:(key:string)=>values.get(key)||null,setItem:(key:string,value:string)=>values.set(key,value)};
 assert.equal(hasAcceptedTerms(storage),false);acceptTerms(storage);assert.equal(hasAcceptedTerms(storage),true);
 values.set(TERMS_ACCEPTANCE_KEY,JSON.stringify({version:'old',acceptedAt:new Date().toISOString()}));assert.equal(hasAcceptedTerms(storage),false);
 values.set(TERMS_ACCEPTANCE_KEY,'invalid');assert.equal(hasAcceptedTerms(storage),false);
 assert.doesNotThrow(()=>acceptTerms({setItem(){throw Error('storage unavailable');}}));
});

test('actual onboarding navigation cannot skip consent, allows declining API, and validates opted-in credentials',async()=>{
 const {canAcceptTerms}=await import('../src/utils/onboardingConsent');
 const source=fs.readFileSync('src/components/OnboardingGuide.tsx','utf8'),ast=ts.createSourceFile('OnboardingGuide.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 let declaration:ts.VariableDeclaration|undefined;
 const visit=(node:ts.Node)=>{if(ts.isVariableDeclaration(node)&&node.name.getText(ast)==='handleNext')declaration=node;ts.forEachChild(node,visit);};visit(ast);assert.ok(declaration);
 const code=ts.transpile(`const ${declaration.getText(ast)};`,{target:ts.ScriptTarget.ES2022});
 const events:any[]=[],scope:any={step:1,readToEnd:false,agreed:false,useCustomApiKey:false,customApiKey:'',customApiSecurityCode:'',canAcceptTerms,citySearchApiStatus,
  onAcceptTerms:()=>events.push('accepted'),onFinishOnboarding:()=>events.push('finished'),setStep:(value:number)=>events.push(value),setApiError:(value:string)=>events.push(value)};
 const run=Function('scope',`with(scope){${code};return handleNext;}`)(scope);
 run();assert.deepEqual(events,[2]);events.length=0;
 scope.step=2;run();assert.deepEqual(events,[]);
 scope.agreed=true;run();assert.deepEqual(events,[]);
 scope.readToEnd=true;scope.agreed=false;run();assert.deepEqual(events,[]);
 scope.agreed=true;run();assert.deepEqual(events,['accepted',3]);events.length=0;
 scope.step=3;run();assert.deepEqual(events,[4]);events.length=0;
 scope.useCustomApiKey=true;run();assert.equal(events.length,1);assert.equal(typeof events[0],'string');events.length=0;
 scope.customApiKey='a'.repeat(32);scope.customApiSecurityCode='b'.repeat(32);run();assert.deepEqual(events,[4]);events.length=0;
 scope.step=4;run();assert.deepEqual(events,['finished']);
});

test('terms file has all seven sections',()=>{
 const terms=fs.readFileSync('src/content/busline-terms.md','utf8');assert.equal(terms.match(/^## /gm)?.length,7);assert.equal(terms.match(/^\d+\. /gm)?.length,25);
 assert.ok(terms.endsWith('最后更新日期：2026 年 11 月 17 日\n'));
});
