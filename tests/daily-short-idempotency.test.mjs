import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const workflow = readFileSync('.github/workflows/daily-video.yml', 'utf8');

test('Daily Short checks out main and stages only social media and manifest', () => {
    assert.ok(workflow.includes('ref: main'), 'must check out main branch');
    assert.ok(workflow.includes('git add social/media social/daily.json'), 'must stage only social/media and social/daily.json');
});

test('Daily Short skips commit cleanly when nothing new is generated', () => {
    assert.ok(workflow.includes('if git diff --staged --quiet; then'));
    assert.ok(workflow.includes('nothing new to publish'));
    const guard = workflow.indexOf('if git diff --staged --quiet; then');
    const exit = workflow.indexOf('exit 0', guard);
    const push = workflow.indexOf('git push origin HEAD:main');
    assert.ok(exit > guard && exit < push, 'no-op guard must exit before push');
});

test('Daily Short rebases cleanly and never force-pushes to main', () => {
    assert.ok(workflow.includes('git pull --rebase origin main'));
    assert.ok(workflow.includes('git push origin HEAD:main'));
    assert.ok(!/git push[^\n]*--force/.test(workflow));
    assert.ok(!workflow.includes('git checkout -B'));
});
