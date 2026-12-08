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
    let detailRequests = 0;
    const env = createEnv({ version: '3.x', dom: true });
    const api = env.install({ timers: {
        set(fn, ms) { scheduled.push({ fn, ms }); return scheduled.length; },
        interval() { return 0; }
    }, fetch(path, ok, fail) { detailRequests++; return fail('offline'); } });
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
    assert.equal(detailRequests, 1, 'only the incomplete series should request TMDB details');

    api.smartPreview.stop();
    assert.equal(env.document.querySelector('.hws-smart-preview'), null);
    assert.equal(env.document.querySelector('#hws-smart-preview-style'), null);
});

test('trailer lookup prefers Lampa language, falls back to English, starts muted, and stops on focus change', () => {
    const scheduled = [];
    const requested = [];
    const playback = [];
    const env = createEnv({ version: '3.x', dom: true });
    env.win.YT = { Player: function (target, config) {
        this.stopVideo = () => playback.push('stop');
        this.destroy = () => playback.push('destroy');
        this.mute = () => playback.push('mute');
        this.unMute = () => playback.push('unmute');
        this.playVideo = () => playback.push('play');
        this.config = config;
        config.events.onReady({ target: this });
    } };
    const api = env.install({
        timers: {
            set(fn, ms) { scheduled.push({ fn, ms }); return scheduled.length; },
            interval() { return 0; }
        },
        fetch(path, ok, fail) {
            requested.push(path);
            if (path.indexOf('/videos?language=ru') >= 0) return ok({ results: [
                { site: 'YouTube', type: 'Clip', key: 'unrelated_clip', iso_639_1: 'ru', official: true },
                { site: 'YouTube', type: 'Trailer', key: 'english_only', iso_639_1: 'en', official: true }
            ] });
            if (path.indexOf('/videos?language=en-US') >= 0) return ok({ results: [
                { site: 'YouTube', type: 'Trailer', key: 'english_trailer', iso_639_1: 'en', official: true }
            ] });
            return fail('not found');
        }
    });
    const movie = env.makeCard(cardData(3301, 'movie'));
    const next = env.makeCard(cardData(3302, 'movie'));
    env.document.querySelector('.activitys').appendChild(movie);
    env.document.querySelector('.activitys').appendChild(next);
    focusEvent(env, movie);

    scheduled.filter((item) => item.ms === 2000).slice(-1)[0].fn();
    assert.ok(env.document.querySelector('.hws-smart-preview'));
    scheduled.filter((item) => item.ms === 3000).slice(-1)[0].fn();

    assert.deepEqual(requested.filter((path) => path.indexOf('/videos') >= 0), [
        'movie/3301/videos?language=ru',
        'movie/3301/videos?language=en-US'
    ]);
    assert.deepEqual(playback.slice(0, 2), ['mute', 'play']);
    assert.equal(env.document.querySelector('.hws-smart-preview__video iframe'), null);
    assert.ok(env.document.querySelector('.hws-smart-preview__player'));

    focusEvent(env, next);
    assert.deepEqual(playback.slice(-2), ['stop', 'destroy']);
    assert.equal(env.document.querySelector('.hws-smart-preview'), null);
    api.smartPreview.destroy();
});

test('no matching TMDB trailer does not load the YouTube API', () => {
    const scheduled = [];
    const requested = [];
    const env = createEnv({ version: '3.x', dom: true });
    const api = env.install({
        timers: {
            set(fn, ms) { scheduled.push({ fn, ms }); return scheduled.length; },
            interval() { return 0; }
        },
        fetch(path, ok, fail) {
            requested.push(path);
            if (path.indexOf('/videos') >= 0) return ok({ results: [{ site: 'YouTube', type: 'Teaser', key: 'not_a_trailer', iso_639_1: 'ru' }] });
            return fail('not found');
        }
    });
    const movie = env.makeCard(cardData(3303, 'movie'));
    env.document.querySelector('.activitys').appendChild(movie);
    focusEvent(env, movie);
    scheduled.filter((item) => item.ms === 2000).slice(-1)[0].fn();
    scheduled.filter((item) => item.ms === 3000).slice(-1)[0].fn();

    assert.equal(requested.filter((path) => path.indexOf('/videos') >= 0).length, 2);
    assert.equal(env.document.querySelector('script[src="https://www.youtube.com/iframe_api"]'), null);
    assert.equal(env.document.querySelector('.hws-smart-preview__video-status').textContent, 'Трейлер не найден');
    api.smartPreview.stop();
});

test('YouTube API is loaded only for a chosen trailer and pending callback is cancelled on stop', () => {
    const scheduled = [];
    const env = createEnv({ version: '3.x', dom: true });
    const api = env.install({
        timers: {
            set(fn, ms) { scheduled.push({ fn, ms }); return scheduled.length; },
            interval() { return 0; }
        },
        fetch(path, ok, fail) {
            if (path.indexOf('/videos?language=ru') >= 0) return ok({ results: [{ site: 'YouTube', type: 'Trailer', key: 'youtube_key_1', iso_639_1: 'ru' }] });
            if (path.indexOf('/videos?language=en-US') >= 0) return ok({ results: [] });
            return fail('not found');
        }
    });
    const movie = env.makeCard(cardData(3304, 'movie'));
    env.document.querySelector('.activitys').appendChild(movie);
    focusEvent(env, movie);
    assert.equal(env.document.querySelector('script[src="https://www.youtube.com/iframe_api"]'), null);
    scheduled.filter((item) => item.ms === 2000).slice(-1)[0].fn();
    scheduled.filter((item) => item.ms === 3000).slice(-1)[0].fn();
    assert.ok(env.document.querySelector('script[src="https://www.youtube.com/iframe_api"]'));
    assert.equal(typeof env.win.onYouTubeIframeAPIReady, 'function');

    api.smartPreview.stop();
    let created = false;
    env.win.YT = { Player() { created = true; } };
    env.win.onYouTubeIframeAPIReady();
    assert.equal(created, false);
    assert.equal(env.document.querySelector('.hws-smart-preview'), null);
});

test('autoplay-blocked event stops and removes player with a clear status', () => {
    const scheduled = [];
    let playerEvents;
    const playback = [];
    const env = createEnv({ version: '3.x', dom: true });
    env.win.YT = { Player: function (target, config) {
        playerEvents = config.events;
        this.mute = () => playback.push('mute');
        this.playVideo = () => playback.push('play');
        this.stopVideo = () => playback.push('stop');
        this.destroy = () => playback.push('destroy');
        config.events.onReady({ target: this });
    } };
    const api = env.install({
        timers: {
            set(fn, ms) { scheduled.push({ fn, ms }); return scheduled.length; },
            interval() { return 0; }
        },
        fetch(path, ok, fail) {
            if (path.indexOf('/videos?language=ru') >= 0) return ok({ results: [{ site: 'YouTube', type: 'Trailer', key: 'youtube_key_2', iso_639_1: 'ru' }] });
            return fail('not found');
        }
    });
    const movie = env.makeCard(cardData(3305, 'movie'));
    env.document.querySelector('.activitys').appendChild(movie);
    focusEvent(env, movie);
    scheduled.filter((item) => item.ms === 2000).slice(-1)[0].fn();
    scheduled.filter((item) => item.ms === 3000).slice(-1)[0].fn();
    assert.deepEqual(playback.slice(0, 2), ['mute', 'play']);

    playerEvents.onAutoplayBlocked();
    assert.deepEqual(playback.slice(-2), ['stop', 'destroy']);
    assert.equal(env.document.querySelector('.hws-smart-preview__player'), null);
    assert.equal(env.document.querySelector('.hws-smart-preview__video-status').textContent, 'Автозапуск трейлера заблокирован');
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
    env.document.querySelector('.activitys').appendChild(movie);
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
    env.document.querySelector('.activitys').appendChild(element);
    focusEvent(env, element);
    scheduled.filter((item) => item.ms === 2000).slice(-1)[0].fn();
    assert.ok(env.document.querySelector('.hws-smart-preview'));

    env.openFull(movie);
    assert.equal(env.document.querySelector('.hws-smart-preview'), null);
    assert.equal(api.smartPreview.state().focusedId, null);
    api.smartPreview.destroy();
});
