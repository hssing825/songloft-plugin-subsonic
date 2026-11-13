import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import { build } from 'esbuild'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const { outputFiles } = await build({
  entryPoints: [join(repoRoot, 'src', 'main.ts')],
  bundle: true,
  platform: 'neutral',
  format: 'iife',
  target: 'es2020',
  write: false,
})
const pluginBundle = outputFiles[0].text

const songs = [
  { id: 41, title: 'First', artist: 'Artist A', album: 'Morning', duration: 120, genre: 'Rock', added_at: '2026-01-01T00:00:00Z' },
  { id: 42, title: 'Second', artist: 'Artist A', album: 'Morning', duration: 180, genre: 'Rock' },
  { id: 51, title: 'Third', artist: 'Artist B', album: 'Evening', duration: 200, genre: 'Jazz' },
  { id: 52, title: 'Fourth', artist: 'Artist B', album: 'Evening', duration: 160, genre: 'Jazz' },
  { id: 61, title: 'Untagged', duration: 0 },
]

function loadPlugin(config = {}) {
  const context = vm.createContext({
    URLSearchParams,
    TextDecoder,
    console,
    Math: Object.create(Math, { random: { value: () => 0 } }),
    __go_crypto_md5: value => createHash('md5').update(value).digest('hex'),
    fetch: async () => ({
      ok: true,
      json: async () => ({ lyric: '[00:01.00]First line\n[00:02.00]Second line' }),
    }),
    songloft: {
      songs: {
        list: async () => [...songs],
        search: async query => songs.filter(song => song.title.includes(query)),
        getById: async id => songs.find(song => song.id === id) ?? null,
      },
      playlists: {
        getById: async () => ({ id: 7, name: 'Selected', created_at: '', updated_at: '' }),
        getSongs: async () => [songs[1]],
      },
      storage: {
        get: async key => key === 'subsonic_server_config'
          ? JSON.stringify({ enabled: true, username: 'test', password: 'fixture', ...config })
          : null,
      },
      plugin: {
        getToken: async () => 'fixture-host-token',
        getHostUrl: async () => 'http://127.0.0.1:58091',
      },
      log: { error() {}, info() {}, warn() {} },
    },
  })
  vm.runInContext(pluginBundle, context, { filename: 'subsonic-main.js' })

  const request = async (endpoint, params = {}, { auth = true, method = 'GET' } = {}) => {
    const query = new URLSearchParams({
      ...(auth ? { u: 'test', p: 'fixture' } : {}),
      v: '1.16.1', c: 'Music Assistant', f: 'json', ...params,
    }).toString()
    return context.onHTTPRequest({
      method,
      path: `/rest/${endpoint}`,
      query: method === 'POST' ? '' : query,
      headers: method === 'POST' ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {},
      body: method === 'POST' ? query : null,
    })
  }
  const json = async (...args) => {
    const response = await request(...args)
    assert.equal(response.statusCode, 200)
    const payload = JSON.parse(response.body)['subsonic-response']
    assert.equal(payload.status, 'ok', JSON.stringify(payload.error))
    return payload
  }
  return { request, json }
}

function assertAlbum(album) {
  // py-opensonic AlbumID3 requires these fields, including duration and created.
  assert.equal(typeof album.id, 'string')
  assert.equal(typeof album.name, 'string')
  assert.equal(typeof album.songCount, 'number')
  assert.equal(typeof album.duration, 'number')
  assert.equal(typeof album.created, 'string')
  assert.equal(Number.isInteger(album.duration), true)
  assert.equal(album.artistId, `ar-${album.artist}`)
}

test('Music Assistant can ping with token auth and discover supported extensions', async () => {
  const { json } = loadPlugin()
  const salt = 'client-salt'
  const token = createHash('md5').update(`fixture${salt}`).digest('hex')
  const ping = await json('ping.view', { u: 'test', t: token, s: salt }, { auth: false })
  assert.equal(ping.openSubsonic, true)

  for (const endpoint of ['getOpenSubsonicExtensions', 'getOpenSubsonicExtensions.view']) {
    const response = await json(endpoint, {}, { auth: false })
    assert.equal(response.openSubsonic, true)
    assert.deepEqual(response.openSubsonicExtensions, [
      { name: 'songLyrics', versions: [1] },
      { name: 'httpFormPost', versions: [1] },
    ])
  }
  await json('ping', {}, { method: 'POST' })
})

test('extension discovery supports XML and does not expose disabled server data', async () => {
  const { request } = loadPlugin({ enabled: false })
  const response = await request('getOpenSubsonicExtensions.view', { f: 'xml' }, { auth: false })
  assert.equal(response.statusCode, 200)
  assert.match(response.headers['Content-Type'], /^text\/xml/)
  assert.match(response.body, /<openSubsonicExtensions name="songLyrics">\s*<versions>1<\/versions>/)

  for (const endpoint of ['ping', 'search3', 'getAlbum', 'getSong', 'getLyricsBySongId', 'stream']) {
    const result = await request(endpoint, { id: '41' })
    assert.equal(JSON.parse(result.body)['subsonic-response'].error.code, 40)
  }
})

test('protected endpoints still require credentials after public discovery', async () => {
  const { request } = loadPlugin()
  for (const endpoint of ['ping', 'search3', 'getAlbum', 'getSong', 'getLyricsBySongId', 'stream']) {
    const result = await request(endpoint, { id: '41' }, { auth: false })
    assert.equal(JSON.parse(result.body)['subsonic-response'].error.code, 40)
  }
})

test('all ID3 album responses include the fields required by Music Assistant', async () => {
  const { json } = loadPlugin()
  const listed = (await json('getAlbumList2', { type: 'alphabeticalByArtist', size: '200' })).albumList2.album
  assert.equal(listed.length, 3)
  for (const album of listed) {
    assertAlbum(album)
    const detail = (await json('getAlbum', { id: album.id })).album
    assertAlbum(detail)
    assert.equal(detail.duration, album.duration)
    assert.equal(detail.songCount, album.songCount)
  }
  assert.equal(listed.find(album => album.id === 'al-41').duration, 300)
  assert.equal(listed.find(album => album.id === 'al-51').duration, 360)
  for (const album of (await json('getArtist', { id: 'ar-Artist A' })).artist.album) {
    assertAlbum(album)
  }
  for (const album of (await json('search3', { query: '' })).searchResult3.album) {
    assertAlbum(album)
  }
})

test('Music Assistant can synchronize paginated tracks, resolve albums and request playback', async () => {
  const { json, request } = loadPlugin()
  const synced = []
  for (let offset = 0; ; offset += 2) {
    const result = (await json('search3', {
      query: '', artistCount: '0', albumCount: '0', songCount: '2', songOffset: String(offset),
    })).searchResult3
    assert.deepEqual(result.artist, [])
    assert.deepEqual(result.album, [])
    if (!result.song.length) break
    for (const track of result.song) {
      // This is the lookup performed by Music Assistant get_library_tracks.
      const album = (await json('getAlbum', { id: track.albumId || track.parent })).album
      assert.equal(album.id, track.albumId)
      assert.equal(album.name, track.album)
      assert.equal(album.song.some(song => song.id === track.id), true)
      assert.equal(track.parent, track.albumId)
      assert.equal(track.artistId, `ar-${track.artist}`)
      assert.equal(track.isDir, false)
      assert.equal(track.isVideo, false)
      synced.push(track)
    }
  }
  assert.deepEqual(synced.map(track => track.id), songs.map(song => String(song.id)))
  assert.equal(synced[0].albumId, synced[1].albumId)
  assert.equal(synced[2].albumId, synced[3].albumId)
  assert.equal(synced[4].album, 'Unknown')
  assert.equal(synced[4].artist, 'Unknown')

  const song = (await json('getSong', { id: '42' })).song
  assert.equal(song.albumId, 'al-41')
  assert.equal(song.contentType, 'audio/mpeg')
  const stream = await request('stream.view', { id: song.id, format: 'raw', estimateContentLength: 'true' })
  assert.equal(stream.serveFile.songId, 42)

  const lyrics = (await json('getLyricsBySongId', { id: '42' })).lyricsList.structuredLyrics
  assert.equal(lyrics[0].synced, true)
  assert.deepEqual(lyrics[0].line, [
    { start: 1000, value: 'First line' },
    { start: 2000, value: 'Second line' },
  ])
})

test('filtered searches use the same album IDs and totals as the full library', async () => {
  const { json } = loadPlugin()
  const result = (await json('search3', { query: 'Second' })).searchResult3
  assert.equal(result.song.length, 1)
  assert.equal(result.song[0].albumId, 'al-41')
  assert.equal(result.album[0].id, 'al-41')
  assert.equal(result.album[0].songCount, 2)
  assert.equal(result.album[0].duration, 300)
  assertAlbum(result.album[0])
})

test('song references stay consistent across subset and browsing endpoints', async t => {
  const cases = [
    ['search2', { query: 'Second' }, response => response.searchResult2.song],
    ['getPlaylist', { id: '7' }, response => response.playlist.entry],
    ['getStarred', {}, response => response.starred.song],
    ['getStarred2', {}, response => response.starred2.song],
    ['getRandomSongs', { size: '5' }, response => response.randomSongs.song],
    ['getSongsByGenre', { genre: 'Rock' }, response => response.songsByGenre.song],
    ['getTopSongs', { artist: 'Artist A' }, response => response.topSongs.song],
    ['getMusicDirectory', { id: 'ar-Artist A' }, response => response.directory.child],
    ['getMusicDirectory', { id: 'al-41' }, response => response.directory.child],
  ]
  for (const [endpoint, params, select] of cases) {
    await t.test(`${endpoint} ${JSON.stringify(params)}`, async () => {
      const { json } = loadPlugin()
      const entries = select(await json(endpoint, params))
      assert.ok(entries.length > 0)
      for (const song of entries) {
        const expected = Number(song.id) < 50 ? 'al-41' : Number(song.id) < 60 ? 'al-51' : 'al-61'
        assert.equal(song.albumId, expected)
        assert.equal(song.parent, expected)
      }
    })
  }
})
