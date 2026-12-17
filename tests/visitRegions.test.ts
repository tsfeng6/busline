import assert from 'node:assert/strict';
import test from 'node:test';
import { visitRegions } from '../src/server/routeEdit/visitRegions';

test('地区榜按独立 IP 排序，合并直辖市及省市后缀，不推断缺失城市', () => {
  const data = visitRegions([
    { location: '中国 北京市 西城区', views: 1 }, { location: '中国 北京', views: 2 },
    { location: '中国 广东省 广州市', views: 1 }, { location: '中国 广东 广州', views: 3 },
    { location: '中国 广东', views: 1 }, { location: '中国 山东 济南市', views: 40 },
    { location: '', views: 1 },
  ]);
  assert.deepEqual(data.provinces[0], { name: '广东', ips: 3, views: 5 });
  assert.deepEqual(data.cities, [
    { name: '广东 · 广州', ips: 2, views: 4 }, { name: '北京', ips: 2, views: 3 },
    { name: '山东 · 济南', ips: 1, views: 40 }, { name: '未知地区', ips: 2, views: 2 },
  ]);
});
