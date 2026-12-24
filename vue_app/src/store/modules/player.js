import { getCurrentPathFromURL } from '@/services/GlobalFunctions'

import YoutubePlayerManager from '../../services/YoutubePlayerManager'

export const namespaced = true
export const state = {
  guidIndexMap: {},
  currentIndexKey: false,
  currentPlayingGuid: false,
}

// Each page has one queue; query strings (search, shuffle, playlist) only change its contents.
const pageKey = (path) => '/' + path.replace(/^\/+/, '').split(/[?#]/)[0]

export const mutations = {
  SET_CURRENT_INDEX_KEY(state, guidIndexKey) {
    state.currentIndexKey = guidIndexKey
  },
  UPDATE_GUID_INDEX(state, { guidIndexKey, guidIndex }) {
    state.guidIndexMap[guidIndexKey] = guidIndex
  },
}

export const actions = {
  playGuid({ state, dispatch }, guid) {
    // Continue through the page the song was picked from. Pages can show another
    // page's items (your own profile lists your collection), so fall back to those.
    const currentPage = pageKey(getCurrentPathFromURL())
    const guidIndexKey = [currentPage, ...Object.keys(state.guidIndexMap)].find(
      (key) => state.guidIndexMap[key]?.includes(guid)
    )

    if (guidIndexKey) {
      dispatch('activateQueue', guidIndexKey)
    }

    YoutubePlayerManager.playGuid(guid, null, 'click-to-play')
  },
  stop() {
    YoutubePlayerManager.stopPlayingGuid()
  },
  activateQueue({ state, commit }, guidIndexKey) {
    commit('SET_CURRENT_INDEX_KEY', guidIndexKey)
    YoutubePlayerManager.setGuidIndex(state.guidIndexMap[guidIndexKey])
  },
  updateGuidVideoMap({}, map) {
    YoutubePlayerManager.updateGuidVideoMap(map)
  },
  updateGuidData({ state, commit, dispatch }, { guidIndexKey, mediaItems }) {
    if (!mediaItems) {
      throw new Error('mediaItems are required')
    }

    let guidIndex = []

    // @ TODO we need to clean up this map or it'll build up with duplicate guids
    const guidVideoMap = YoutubePlayerManager.guidVideoMap

    mediaItems.forEach((item) => {
      guidIndex.push(item.guid)

      guidVideoMap[item.guid] = {
        videoId: item.index ?? item.videoId,
        title: item.title,
        thumbnail: item.thumbnail,
        id: item.id ?? item.media_id ?? item.mediaId,
      }
    })

    dispatch('updateGuidVideoMap', guidVideoMap)

    const key = pageKey(guidIndexKey)
    commit('UPDATE_GUID_INDEX', { guidIndexKey: key, guidIndex })

    // Lists also load in the background (the collection does on every page load and
    // after collecting a song), so they must not replace another page's playing queue.
    if (!YoutubePlayerManager.getPlayingGuid() || key === state.currentIndexKey) {
      dispatch('activateQueue', key)
    }
  },
}
