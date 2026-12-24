import { flushPromises, shallowMount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { reactive } from 'vue'
import { createStore } from 'vuex'

vi.mock('yt-player', () => ({
  default: class {
    constructor() { this.events = {} }
    on(event, callback) { this.events[event] = callback }
    setVolume() {}
    load(videoId) { this.videoId = videoId }
    destroy() {}
  },
}))
vi.mock('../../src/services/api/AnalyticsService', () => ({ default: { playedMedia: vi.fn() } }))
vi.mock('../../src/services/api/MediaService', () => ({
  getMediaByVideoIndex: vi.fn(async videoId => ({ data: { item: { title: `Title of ${videoId}` } } })),
}))
vi.mock('../../src/services/api/DiscoverService', () => ({ default: { getSimilarTracksByVideoId: vi.fn() } }))

import DiscoverTrackView from '../../src/components/views/DiscoverTrackView.vue'
import DiscoverService from '../../src/services/api/DiscoverService'
import manager from '../../src/services/YoutubePlayerManager'
import * as discover from '../../src/store/modules/discover'
import * as player from '../../src/store/modules/player'

const discoverKey = '/discover/track/seed'
// Discover's first item is the track itself, which is a Media record: `index`, not `videoId`.
const discoverItems = [
  { guid: 'd-seed', index: 'seed', media_id: 1 },
  { guid: 'd-one', videoId: 'one', mediaId: 2 },
  { guid: 'd-two', videoId: 'two', mediaId: 3 },
]
const collectionItems = (prefix = 'c') => ['seed', 'other', 'third']
  .map((index, id) => ({ guid: `${prefix}-${index}`, index, media_id: id + 1 }))

let store
const load = (guidIndexKey, mediaItems) => store.dispatch('player/updateGuidData', { guidIndexKey, mediaItems })
const click = guid => store.dispatch('player/playGuid', guid)
const songEnds = () => {
  manager.videoPlayerInstance.events.ended()
  return manager.getPlayingGuid()
}

beforeEach(() => {
  document.body.innerHTML = '<div id="downstream-video-container"></div>'
  manager.destroyPlayer()
  manager.setGuidIndex([])
  manager.guidVideoMap = {}
  manager.guidQueue = []
  window.history.replaceState({}, '', discoverKey)
  store = createStore({
    state: { auth: { user: { id: 1 }, token: 'token' } },
    mutations: { replaceUser: (state, user) => { state.auth.user = user } },
    actions: { setLoadingBarState: () => {} },
    modules: {
      player: { ...player, state: () => ({ guidIndexMap: {}, currentIndexKey: false }) },
      discover: { ...discover, state: () => ({ similarTracks: {}, errorMessage: false }) },
    },
  })
})

describe('player queue', () => {
  it('plays the next discovered track when the collection loaded after the page', async () => {
    await load(discoverKey, discoverItems)
    await load('/collection', collectionItems())
    await click('d-seed')
    expect(songEnds()).toBe('d-one')
    expect(songEnds()).toBe('d-two')
  })

  it('stays on the page queue when collecting the playing song reloads the collection', async () => {
    await load('/collection', collectionItems())
    await load(discoverKey, discoverItems)
    await click('d-seed')
    await load('/collection', collectionItems('refreshed'))
    expect(songEnds()).toBe('d-one')
  })

  it('switches queue when a song is picked on another page', async () => {
    await load(discoverKey, discoverItems)
    await click('d-seed')
    window.history.replaceState({}, '', '/collection?search=o')
    await load('/collection', collectionItems())
    await click('c-other')
    expect(songEnds()).toBe('c-third')
  })

  it('uses the collection queue for collection items shown on another page', async () => {
    await load('/collection', collectionItems())
    await load(discoverKey, discoverItems)
    window.history.replaceState({}, '', '/profile/me')
    await click('c-other')
    expect(songEnds()).toBe('c-third')
  })

  it('keeps its place when the playing list is refreshed with new guids', async () => {
    await load('/collection', collectionItems())
    await click('c-other')
    await load('/collection', collectionItems('refreshed'))
    expect(songEnds()).toBe('refreshed-third')
  })

  it('follows a shuffle or filter of the playing list', async () => {
    const [seed, other, third] = collectionItems()
    await load('/collection', [seed, other, third])
    await click('c-seed')
    await load('/collection?shuffled=1', [other, seed, third])
    expect(songEnds()).toBe('c-third')
  })

  it('does not play the same video again when a list contains it twice', async () => {
    await load(discoverKey, [discoverItems[0], { guid: 'd-copy', videoId: 'seed' }, discoverItems[1]])
    await click('d-seed')
    expect(songEnds()).toBe('d-one')
  })

  it('still repeats on request, wraps at the end, and loops a single song', async () => {
    await load(discoverKey, discoverItems)
    await click('d-two')
    manager.queueNextGuid('d-two')
    expect(songEnds()).toBe('d-two')
    expect(songEnds()).toBe('d-seed')
    await load(discoverKey, [discoverItems[0]])
    expect(songEnds()).toBe('d-seed')
  })
})

describe('discover page loading', () => {
  it('keeps tracks that arrive after the signed-in user was refreshed', async () => {
    let respond
    DiscoverService.getSimilarTracksByVideoId.mockReturnValueOnce(new Promise(resolve => { respond = resolve }))
    const request = store.dispatch('discover/getSimilarTracks', 'seed')
    store.commit('replaceUser', { id: 1 })
    respond({ data: { items: discoverItems } })
    await request
    expect(store.getters['discover/similarTracks']('seed')).toEqual(discoverItems)
  })

  it('loads the new track when navigating from one discover page to another', async () => {
    DiscoverService.getSimilarTracksByVideoId.mockResolvedValue({ data: { items: discoverItems } })
    const $route = reactive({ params: { videoId: 'seed' } })
    const wrapper = shallowMount(DiscoverTrackView, {
      global: {
        plugins: [store],
        mocks: { $route },
        stubs: Object.fromEntries(['VContainer', 'VRow', 'VCol', 'VLazy', 'VAlert', 'CardCol']
          .map(name => [name, { template: '<div><slot /></div>' }])),
      },
    })
    await flushPromises()
    $route.params = { videoId: 'one' }
    await flushPromises()
    expect(DiscoverService.getSimilarTracksByVideoId.mock.calls.map(([id]) => id).slice(-2)).toEqual(['seed', 'one'])
    expect(wrapper.text()).toContain('Title of one')
    expect(wrapper.text()).not.toContain('Finding similar content')
    wrapper.unmount()
  })
})
