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

test('information panel is delayed, renders card data as text, and follows the current focus', () => {
    const scheduled = [];
    const env = createEnv({ version: '3.x', dom: true });
    const api = env.install({ timers: {
        set(fn, ms) { scheduled.push({ fn, ms }); return scheduled.length; },
        interval() { return 0; }
    } });
    const first = env.makeCard({
        id: 3201,
        source: 'tmdb',
        title: '<Unsafe title>',
        original_title: 'Original title',
        release_date: '2022-06-01',
        vote_average: 8.2,
        runtime: 123,
        genres: [{ id: 1, name: 'Drama' }],
        overview: 'Description from card data'
    });
    const second = env.makeCard(cardData(3202, 'tv'));
    env.document.querySelector('.activitys').appendChild(first);
    env.document.querySelector('.activitys').appendChild(second);

    focusEvent(env, first);
    assert.equal(env.document.querySelector('.hws-smart-preview'), null);
    assert.ok(scheduled.some((item) => item.ms === 2000));

    focusEvent(env, second);
    scheduled.filter((item) => item.ms === 2000).forEach((item) => item.fn());
    const panel = env.document.querySelector('.hws-smart-preview');
    assert.ok(panel);
    assert.equal(panel.querySelector('.hws-smart-preview__title').textContent, 'Test series 3202');
    assert.equal(panel.querySelector('.hws-smart-preview__type').textContent, 'Сериал');

    focusEvent(env, first);
    assert.equal(env.document.querySelector('.hws-smart-preview'), null);
    scheduled.filter((item) => item.ms === 2000).slice(-1)[0].fn();
    const updated = env.document.querySelector('.hws-smart-preview');
    assert.equal(updated.querySelector('.hws-smart-preview__title').textContent, '<Unsafe title>');
    assert.equal(updated.querySelector('.hws-smart-preview__title').children.length, 0);
    assert.match(updated.querySelector('.hws-smart-preview__meta').textContent, /2022.*8\.2.*123 мин/);
    assert.equal(updated.querySelector('.hws-smart-preview__genres').textContent, 'Drama');
    assert.equal(updated.querySelector('.hws-smart-preview__overview').textContent, 'Description from card data');

    api.smartPreview.stop();
    assert.equal(env.document.querySelector('.hws-smart-preview'), null);
    assert.equal(env.document.querySelector('#hws-smart-preview-style'), null);
});
