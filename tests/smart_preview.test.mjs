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

function addToLine(env, ...cards) {
    const body = env.line();
    cards.forEach((card) => body.appendChild(card));
    return body.parentElement.parentElement;
}

function activePreview(env) {
    return [...env.document.querySelectorAll('.hws-smart-preview')].find((item) => item.style.height !== '0px') || null;
}

test('Lampa 3.x captures its non-bubbling hover:focus event on movie and series cards', () => {
    const env = createEnv({ version: '3.x', dom: true });
    const api = env.install();
    const movie = env.makeCard(cardData(3101, 'movie'));
    const series = env.makeCard(cardData(3102, 'tv'));

    addToLine(env, movie, series);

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
    const movie = env.makeCard(cardData(2301, 'movie'));
    const series = env.makeCard(cardData(2302, 'tv'));

    addToLine(env, movie, series);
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

    addToLine(env, movie);
    focusEvent(env, movie);

    assert.equal(api.smartPreview.state().started, false);
    assert.equal(api.smartPreview.state().focusedId, null);
    assert.equal(env.document.querySelectorAll('.smart-preview').length, 0);
    api.smartPreview.destroy();
});

test('large preview is inserted above the focused row after delay without a metadata panel', () => {
    const scheduled = [];
    let requests = 0;
    const env = createEnv({ version: '3.x', dom: true });
    const api = env.install({ timers: {
        set(fn, ms) { scheduled.push({ fn, ms }); return scheduled.length; },
        interval() { return 0; }
    }, fetch(path, ok, fail) { requests++; return fail('offline'); } });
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
    const row = addToLine(env, first, second);

    focusEvent(env, first);
    assert.equal(env.document.querySelector('.hws-smart-preview'), null);
    assert.ok(scheduled.some((item) => item.ms === 2000));

    focusEvent(env, second);
    scheduled.filter((item) => item.ms === 2000).slice(-1)[0].fn();
    const panel = activePreview(env);
    assert.ok(panel);
    assert.equal(panel.querySelector('.hws-smart-preview__title').textContent, 'Test series 3202');
    assert.equal(panel.nextElementSibling, row, 'preview is in normal flow directly above its card row');
    assert.equal(panel.querySelector('.hws-smart-preview__overview'), null);
    assert.equal(panel.querySelector('.hws-smart-preview__meta'), null);
    const stage = panel.querySelector('.hws-smart-preview__stage');
    assert.ok(Math.abs(parseFloat(stage.style.width) / parseFloat(stage.style.height) - 16 / 9) < 0.01);
    assert.equal(requests, 0, 'no extra TMDB metadata request is made');

    focusEvent(env, first);
    assert.equal(activePreview(env), null, 'previous preview collapses when focus moves');
    scheduled.filter((item) => item.ms === 2000).slice(-1)[0].fn();
    const updated = activePreview(env);
    assert.equal(updated.querySelector('.hws-smart-preview__title').textContent, '<Unsafe title>');
    assert.equal(updated.querySelector('.hws-smart-preview__title').children.length, 0);

    api.smartPreview.stop();
    assert.equal(env.document.querySelector('.hws-smart-preview'), null);
    assert.equal(env.document.querySelector('#hws-smart-preview-style'), null);
});

test('preview collapses and restores the original row when focus leaves on Lampa 2.3.0 and 3.x', async () => {
    for (const version of ['2.3.0', '3.x']) {
        const scheduled = [];
        const env = createEnv({ version, dom: true });
        const api = env.install({ timers: {
            set(fn, ms) { scheduled.push({ fn, ms }); return scheduled.length; },
            interval() { return 0; }
        } });
        const movie = env.makeCard(cardData(version === '3.x' ? 3210 : 2210, 'movie'));
        const row = addToLine(env, movie);

        if (version === '2.3.0') movie.classList.add('focus');
        else focusEvent(env, movie);
        if (version === '2.3.0') await env.tick();
        scheduled.filter((item) => item.ms === 2000).slice(-1)[0].fn();
        assert.ok(activePreview(env), version + ' preview appears');

        if (version === '2.3.0') movie.classList.remove('focus');
        else focusEvent(env, env.document.body);
        if (version === '2.3.0') await env.tick();

        const collapsed = env.document.querySelector('.hws-smart-preview');
        assert.equal(activePreview(env), null, version + ' preview collapses when focus leaves');
        assert.equal(collapsed.nextElementSibling, row, 'row stays in its original place in the DOM');
        scheduled.filter((item) => item.ms === 450).slice(-1)[0].fn();
        assert.equal(env.document.querySelector('.hws-smart-preview'), null, 'collapsed preview is removed');
        assert.equal(row.parentNode, env.document.querySelector('.activitys'));
        api.smartPreview.destroy();
    }
});

test('removing the active Lampa row immediately tears down its preview observer and DOM', async () => {
    const scheduled = [];
    const env = createEnv({ version: '3.x', dom: true });
    const api = env.install({ timers: {
        set(fn, ms) { scheduled.push({ fn, ms }); return scheduled.length; },
        interval() { return 0; }
    } });
    const row = addToLine(env, env.makeCard(cardData(3211, 'movie')));
    focusEvent(env, row.querySelector('.card'));
    scheduled.filter((item) => item.ms === 2000).slice(-1)[0].fn();
    assert.ok(activePreview(env));

    row.parentNode.removeChild(row);
    await env.tick();
    assert.equal(env.document.querySelector('.hws-smart-preview'), null);
    assert.equal(api.smartPreview.state().focusedId, null);
    api.smartPreview.destroy();
});

test('Rutube trailer is searched and played muted inside the existing preview, then stops on focus change', () => {
    const scheduled = [];
    const requests = [];
    const playback = [];
    const env = createEnv({ version: '3.x', dom: true });
    env.window.HTMLMediaElement.prototype.play = function () { playback.push('play'); return Promise.resolve(); };
    env.window.HTMLMediaElement.prototype.pause = function () { playback.push('pause'); };
    env.window.HTMLMediaElement.prototype.load = function () {};
    const api = env.install({
        timers: {
            set(fn, ms) { scheduled.push({ fn, ms }); return scheduled.length; },
            interval() { return 0; }
        },
        fetchRutube(url, ok, fail) {
            requests.push(url);
            const id = 'a'.repeat(32);
            if (url.indexOf('/api/search/video/') >= 0) return ok({ results: [
                { id: 'b'.repeat(32), title: 'Unrelated movie 2020 trailer', duration: 150, embed_url: 'https://rutube.ru/video/' + 'b'.repeat(32) },
                { id, title: 'Test movie 3301 2020 трейлер', duration: 150, embed_url: 'https://rutube.ru/video/' + id }
            ] });
            if (url.indexOf('/api/play/options/' + id) >= 0) return ok({ video_balancer: { m3u8: 'https://rutube.ru/hls/' + id + '/master.m3u8' } });
            fail('unexpected Rutube URL');
        }
    });
    const movie = env.makeCard(cardData(3301, 'movie'));
    const next = env.makeCard(cardData(3302, 'movie'));
    addToLine(env, movie, next);
    focusEvent(env, movie);

    scheduled.filter((item) => item.ms === 2000).slice(-1)[0].fn();
    assert.ok(env.document.querySelector('.hws-smart-preview'));
    scheduled.filter((item) => item.ms === 3000).slice(-1)[0].fn();

    assert.equal(requests.length, 2);
    assert.equal(new URL(requests[0]).searchParams.get('query'), 'Test movie 3301 2020 трейлер');
    assert.equal(requests[1], 'https://rutube.ru/api/play/options/' + 'a'.repeat(32) + '/?format=json&no_404=true');
    const video = env.document.querySelector('.hws-smart-preview__video video');
    assert.ok(video);
    assert.equal(video.muted, true);
    assert.equal(video.playsInline, true);
    assert.match(video.src, /master\.m3u8$/);
    assert.equal(env.document.querySelector('script[src*="youtube"]'), null);
    assert.deepEqual(playback, ['play']);

    focusEvent(env, next);
    assert.deepEqual(playback.slice(-1), ['pause']);
    assert.equal(activePreview(env), null);
    api.smartPreview.destroy();
});

test('Rutube search rejects unrelated and non-trailer videos and reports no match', () => {
    const scheduled = [];
    const queries = [];
    let streamRequests = 0;
    const env = createEnv({ version: '3.x', dom: true });
    const api = env.install({
        timers: {
            set(fn, ms) { scheduled.push({ fn, ms }); return scheduled.length; },
            interval() { return 0; }
        },
        searchTrailers(type, data, query, ok) {
            queries.push(query);
            ok({ results: [
                { id: 'c'.repeat(32), title: 'Test movie 3303 full movie', duration: 150, embed_url: 'https://rutube.ru/video/' + 'c'.repeat(32) },
                { id: 'd'.repeat(32), title: 'Another film 2020 official trailer', duration: 150, embed_url: 'https://rutube.ru/video/' + 'd'.repeat(32) },
                { id: 'e'.repeat(32), title: 'Test movie 3303 trailer', duration: 700, embed_url: 'https://rutube.ru/video/' + 'e'.repeat(32) },
                { id: '9'.repeat(32), title: 'Test movie 3303 2019 trailer', duration: 150, embed_url: 'https://rutube.ru/video/' + '9'.repeat(32) },
                { id: '8'.repeat(32), title: 'Trailer', duration: 150, embed_url: 'https://rutube.ru/video/' + '8'.repeat(32) }
            ] });
        },
        getTrailerStream() { streamRequests++; }
    });
    const movie = env.makeCard(cardData(3303, 'movie'));
    addToLine(env, movie);
    focusEvent(env, movie);
    scheduled.filter((item) => item.ms === 2000).slice(-1)[0].fn();
    scheduled.filter((item) => item.ms === 3000).slice(-1)[0].fn();

    assert.equal(queries.length, 3, 'tries Russian trailer, English trailer, then teaser terms');
    assert.equal(streamRequests, 0);
    assert.equal(env.document.querySelector('.hws-smart-preview__video-status').textContent, 'Трейлер Rutube не найден');
    api.smartPreview.stop();
});

test('late Rutube stream response does not create a player after focus changes', () => {
    const scheduled = [];
    let streamResponse;
    const env = createEnv({ version: '3.x', dom: true });
    const api = env.install({
        timers: {
            set(fn, ms) { scheduled.push({ fn, ms }); return scheduled.length; },
            interval() { return 0; }
        },
        searchTrailers(type, data, query, ok) {
            const id = 'f'.repeat(32);
            ok({ results: [{ id, title: 'Test movie 3304 2020 trailer', duration: 150, embed_url: 'https://rutube.ru/video/' + id }] });
        },
        getTrailerStream(id, ok) { streamResponse = ok; }
    });
    const movie = env.makeCard(cardData(3304, 'movie'));
    const next = env.makeCard(cardData(3305, 'movie'));
    addToLine(env, movie, next);
    focusEvent(env, movie);
    scheduled.filter((item) => item.ms === 2000).slice(-1)[0].fn();
    scheduled.filter((item) => item.ms === 3000).slice(-1)[0].fn();
    assert.equal(typeof streamResponse, 'function');

    focusEvent(env, next);
    streamResponse({ video_balancer: { m3u8: 'https://rutube.ru/hls/late/master.m3u8' } });
    assert.equal(env.document.querySelector('.hws-smart-preview__video video'), null);
    api.smartPreview.destroy();
});

test('Rutube playback errors clean up the video and show a useful status', () => {
    const scheduled = [];
    const playback = [];
    const env = createEnv({ version: '3.x', dom: true });
    env.window.HTMLMediaElement.prototype.play = function () { playback.push('play'); return Promise.resolve(); };
    env.window.HTMLMediaElement.prototype.pause = function () { playback.push('pause'); };
    env.window.HTMLMediaElement.prototype.load = function () {};
    const api = env.install({
        timers: {
            set(fn, ms) { scheduled.push({ fn, ms }); return scheduled.length; },
            interval() { return 0; }
        },
        searchTrailers(type, data, query, ok) {
            const id = '1'.repeat(32);
            ok({ results: [{ id, title: 'Test movie 3306 2020 trailer', duration: 150, embed_url: 'https://rutube.ru/video/' + id }] });
        },
        getTrailerStream(id, ok) { ok({ video_balancer: { m3u8: 'https://rutube.ru/hls/video/master.m3u8' } }); }
    });
    const movie = env.makeCard(cardData(3306, 'movie'));
    addToLine(env, movie);
    focusEvent(env, movie);
    scheduled.filter((item) => item.ms === 2000).slice(-1)[0].fn();
    scheduled.filter((item) => item.ms === 3000).slice(-1)[0].fn();
    const video = env.document.querySelector('.hws-smart-preview__video video');
    video.onerror();

    assert.deepEqual(playback, ['play', 'pause']);
    assert.equal(env.document.querySelector('.hws-smart-preview__video video'), null);
    assert.equal(env.document.querySelector('.hws-smart-preview__video-status').textContent, 'Rutube не воспроизвёл трейлер');
    api.smartPreview.stop();
});
test('Smart Preview settings are registered separately and disable/re-enable its lifecycle', async () => {
    const scheduled = [];
    const env = createEnv({ version: '2.3.0', dom: true });
    const api = env.install({ timers: {
        set(fn, ms) { scheduled.push({ fn, ms }); return scheduled.length; },
        interval() { return 0; }
    } });
    const params = env.Lampa.SettingsApi.params.filter((item) => item.component === 'hide_watched_series_preview');
    const expected = [
        'hws_preview_enabled', 'hws_preview_info_enabled', 'hws_preview_trailer_enabled',
        'hws_preview_info_delay', 'hws_preview_trailer_delay', 'hws_preview_sound',
        'hws_preview_movies', 'hws_preview_series'
    ];

    assert.deepEqual(params.map((item) => item.param.name), expected);
    assert.equal(params.filter((item) => item.param.type === 'select').length, 2);
    assert.equal(params.find((item) => item.param.name === 'hws_preview_info_enabled').field.name, 'Название поверх видео');

    const enabled = params.find((item) => item.param.name === 'hws_preview_enabled');
    const delay = params.find((item) => item.param.name === 'hws_preview_info_delay');
    env.Lampa.Storage.set('hws_preview_enabled', false);
    enabled.onChange(false);
    assert.equal(api.smartPreview.state().started, false);
    assert.equal(env.document.querySelector('.hws-smart-preview'), null);

    env.Lampa.Storage.set('hws_preview_enabled', true);
    enabled.onChange(true);
    assert.equal(api.smartPreview.state().started, true);

    env.Lampa.Storage.set('hws_preview_info_delay', '1000');
    delay.onChange('1000');
    const movie = env.makeCard(cardData(3401, 'movie'));
    addToLine(env, movie);
    movie.classList.add('focus');
    await env.tick();
    assert.equal(api.smartPreview.state().focusedId, 3401);
    assert.ok(scheduled.some((item) => item.ms === 1000));
    scheduled.filter((item) => item.ms === 1000).slice(-1)[0].fn();
    assert.ok(env.document.querySelector('.hws-smart-preview'));

    env.Lampa.Storage.set('hws_preview_movies', false);
    params.find((item) => item.param.name === 'hws_preview_movies').onChange(false);
    assert.equal(api.smartPreview.state().focusedId, null);
    assert.equal(env.document.querySelector('.hws-smart-preview'), null);
    api.smartPreview.destroy();
});

test('opening a Lampa full card suspends Smart Preview', () => {
    const scheduled = [];
    const env = createEnv({ version: '3.x', dom: true });
    const api = env.install({ timers: {
        set(fn, ms) { scheduled.push({ fn, ms }); return scheduled.length; },
        interval() { return 0; }
    } });
    const movie = cardData(3402, 'movie');
    const element = env.makeCard(movie);
    addToLine(env, element);
    focusEvent(env, element);
    scheduled.filter((item) => item.ms === 2000).slice(-1)[0].fn();
    assert.ok(env.document.querySelector('.hws-smart-preview'));

    env.openFull(movie);
    assert.equal(env.document.querySelector('.hws-smart-preview'), null);
    assert.equal(api.smartPreview.state().focusedId, null);
    api.smartPreview.destroy();
});
