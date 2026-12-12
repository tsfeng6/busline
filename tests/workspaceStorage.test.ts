import test from 'node:test';
import assert from 'node:assert/strict';
import { captureWorkspace } from '../src/features/editor/workspaceStorage';
import type { EditorDraft } from '../src/utils/routeEditClient';

const route = (localId: string): EditorDraft => ({
  localId, city: '北京', reason: '', line: { id: localId, city: '北京', name: localId, path: [], stops: [], via_stops: [] },
});

test('refresh snapshot includes unswitched edits and preserves submission order', () => {
  const drafts = [route('a'), route('b')];
  const live = { ...route('b'), reason: '改线', workspace: { changed: true, incomplete: true,
    graph: { nodes: [], edges: [], startNodeId: null } } };
  const saved = structuredClone(captureWorkspace(drafts, [], ['b', 'a'], '?id=a', live));
  assert.deepEqual(saved.routes, [route('a'), live]);
  assert.equal(saved.active, 'b');
  assert.deepEqual(saved.order, ['b', 'a']);
  assert.equal(drafts[1].reason, '');
});

test('removed or submitted routes cannot return via a stale active snapshot', () => {
  const saved = captureWorkspace([], [], [], '', route('a'));
  assert.deepEqual(saved.routes, []);
  assert.equal(saved.active, undefined);
});
