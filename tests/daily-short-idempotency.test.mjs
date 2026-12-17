import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const workflow = readFileSync('.github/workflows/daily-video.yml', 'utf8');

test('Daily Short checks all PR states before any remote branch push', () => {
    const lookup = workflow.indexOf('gh pr list --head "$BRANCH" --state all');
    const branchCreate = workflow.indexOf('git checkout -b "$BRANCH"');
    const push = workflow.indexOf('git push -u origin "$BRANCH"');

    assert.ok(lookup >= 0, 'must query open and merged PRs for the date branch');
    assert.ok(branchCreate > lookup, 'PR lookup must happen before local branch creation');
    assert.ok(push > lookup, 'PR lookup must happen before pushing');
});

test('Daily Short reruns stop successfully when the date PR already exists', () => {
    assert.ok(workflow.includes('if [ -n "$EXISTING_PR" ]; then'));
    assert.ok(workflow.includes('refusing duplicate publication'));
    const guard = workflow.indexOf('if [ -n "$EXISTING_PR" ]; then');
    const exit = workflow.indexOf('exit 0', guard);
    const push = workflow.indexOf('git push -u origin "$BRANCH"');
    assert.ok(exit > guard && exit < push, 'existing PR guard must exit before push');
});

test('Daily Short never force-pushes or resets an existing local branch', () => {
    assert.ok(workflow.includes('git ls-remote --exit-code --heads origin "$BRANCH"'));
    assert.ok(workflow.includes('manual reconciliation required'));
    assert.ok(workflow.includes('git checkout -b "$BRANCH"'));
    assert.ok(!workflow.includes('git checkout -B "$BRANCH"'));
    assert.ok(!/git push[^\n]*--force/.test(workflow));
});
