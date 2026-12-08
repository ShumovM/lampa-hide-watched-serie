import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createEnv } = require('./harness.js');

function cardData(id, type) {
    if (type === 'tv') return { id, name: 'Test series ' + id, original_name: 'Series ' + id, first_air_date: '2020-01-01', source: 'tmdb' };

    return { id, title: 'Test movie ' + id, original_title: 'Movie ' + id, release_date: '2020-01-01', source: 'tmdb' };
}

function focusEvent(env, element) {
    const event = new env.window.Event('hover:focus', { bubbles: false });
    element.dispatchEvent(event);

    return event;
}

test('Lampa 3.x captures its non-bubbling hover:focus event on movie and series cards', () => {
    const env = createEnv({ version: '3.x', dom: true });
    const api = env.install();
    const movie = env.makeCard(cardData(3101, 'movie'));
    const series = env.makeCard(cardData(3102, 'tv'));

    env.document.querySelector('.activitys').appendChild(movie);
    env.document.querySelector('.activitys').appendChild(series);

    assert.equal(api.smartPreview.state().started, true);
    assert.equal(focusEvent(env, movie).bubbles, false);
    assert.equal(api.smartPreview.state().focusedId, 3101);

    focusEvent(env, series);
    assert.equal(api.smartPreview.state().focusedId, 3102);

    api.smartPreview.stop();
    focusEvent(env, movie);
    assert.equal(api.smartPreview.state().focusedId, null);

    api.smartPreview.start();
    focusEvent(env, movie);
    assert.equal(api.smartPreview.state().focusedId, 3101);
    api.smartPreview.destroy();
    assert.equal(api.smartPreview.state().destroyed, true);
});

test('Lampa 2.3.0 observes card focus class changes without polling', async () => {
    const env = createEnv({ version: '2.3.0', dom: true });
    const api = env.install();
    const activity = env.document.querySelector('.activitys');
    const movie = env.makeCard(cardData(2301, 'movie'));
    const series = env.makeCard(cardData(2302, 'tv'));

    activity.appendChild(movie);
    activity.appendChild(series);
    movie.classList.add('focus');
    await env.tick();
    assert.equal(api.smartPreview.state().focusedId, 2301);

    movie.classList.remove('focus');
    series.classList.add('focus');
    await env.tick();
    assert.equal(api.smartPreview.state().focusedId, 2302);

    api.smartPreview.stop();
    series.classList.remove('focus');
    movie.classList.add('focus');
    await env.tick();
    assert.equal(api.smartPreview.state().focusedId, null);
    api.smartPreview.destroy();
});

test('disabled Smart Preview installs no focus tracking and leaves catalog cards alone', () => {
    const env = createEnv({ version: '3.x', dom: true, settings: { hws_preview_enabled: false } });
    const api = env.install();
    const movie = env.makeCard(cardData(3103, 'movie'));

    env.document.querySelector('.activitys').appendChild(movie);
    focusEvent(env, movie);

    assert.equal(api.smartPreview.state().started, false);
    assert.equal(api.smartPreview.state().focusedId, null);
    assert.equal(env.document.querySelectorAll('.smart-preview').length, 0);
    api.smartPreview.destroy();
});
