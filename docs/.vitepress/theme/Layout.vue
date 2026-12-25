<script setup lang="ts">
import DefaultTheme from 'vitepress/theme'
import { useData } from 'vitepress'
import { ref, computed, onMounted, watch } from 'vue'
import { zhPosts, enPosts, byDateDesc, postRoutePath, wordsByRoutePath } from '@/utils/posts'
import { formatDate } from '@/utils/format'
import { useLocale } from '@/composables/useLocale'
import { statsAvailable, setupSearchBeacon } from '@/utils/stats'
import { setupSearchHotwords } from '@/utils/search-hotwords'
import ArticleQrCode from './components/ArticleQrCode.vue'
import IconEye from '~icons/lucide/eye'
import IconSquare from '~icons/lucide/square'
import IconVolume2 from '~icons/lucide/volume-2'

const { Layout } = DefaultTheme
const { frontmatter, page } = useData()
const { t, isEn } = useLocale()

const isArticle = computed(() => !!frontmatter.value.date)

// 字数与阅读时长来自构建期 posts-meta.json（utils/posts.ts 的 wordsByRoutePath）。
// 必须是 computed：SSR 渲染期即求值，产物 HTML 非 0 —— 若在 onMounted 里现算，
// 爬虫/无 JS 环境拿到的始终是「0 分钟阅读 · 0 字」（改前的病灶）。
const wordCount = computed(() => wordsByRoutePath.get(page.value.relativePath.replace(/\.md$/, '')) ?? 0)
const readingTime = computed(() => Math.max(1, Math.ceil(wordCount.value / 300)))

interface RelatedPost {
  title: string
  url: string
  date: string
  tags: string[]
}

const relatedPosts = ref<RelatedPost[]>([])

function findRelated() {
  const currentTags: string[] = frontmatter.value.tags || []
  const currentPath = page.value.relativePath.replace(/\.md$/, '')
  if (!currentTags.length) {
    relatedPosts.value = []
    return
  }
  const source = isEn.value ? enPosts : zhPosts
  relatedPosts.value = source
    .filter(p => {
      const relPath = postRoutePath(p.url)
      return relPath !== currentPath && p.tags.some(tg => currentTags.includes(tg))
    })
    .sort((a, b) => {
      const aScore = a.tags.filter(tg => currentTags.includes(tg)).length
      const bScore = b.tags.filter(tg => currentTags.includes(tg)).length
      return bScore - aScore || byDateDesc(a, b)
    })
    .slice(0, 3) as RelatedPost[]
}

interface AdjacentPost {
  title: string
  url: string
}

const prevPost = ref<AdjacentPost | null>(null)
const nextPost = ref<AdjacentPost | null>(null)

/**
 * 上一篇/下一篇：按日期相邻取。列表按新→旧排列，后一位是更早的（上一篇），
 * 前一位是更新的（下一篇）。VitePress 自带的 prev/next 依赖 sidebar 配置，
 * 本站无 sidebar 不会渲染，所以自己算。
 */
function findAdjacent() {
  const currentPath = page.value.relativePath.replace(/\.md$/, '')
  const sorted = [...(isEn.value ? enPosts : zhPosts)].sort(byDateDesc)
  const idx = sorted.findIndex(p => postRoutePath(p.url) === currentPath)
  if (idx === -1) {
    prevPost.value = null
    nextPost.value = null
    return
  }
  prevPost.value =
    idx + 1 < sorted.length ? { title: sorted[idx + 1].title, url: sorted[idx + 1].url } : null
  nextPost.value = idx > 0 ? { title: sorted[idx - 1].title, url: sorted[idx - 1].url } : null
}

function update() {
  if (!isArticle.value) return
  findRelated()
  findAdjacent()
}

// —— 文章朗读（借鉴友链 Leelaa 的 ToSpeech）——
// 浏览器原生 speechSynthesis，无外部依赖。Chrome 对超长 utterance 会在十几秒后静音，
// 按句子切块依次入队规避；generation 计数让"停止"能作废整个在途队列。
const canSpeak = ref(false)
const speaking = ref(false)
let speechGeneration = 0

function stopSpeech() {
  speechGeneration++
  window.speechSynthesis.cancel()
  speaking.value = false
}

function toggleSpeech() {
  if (speaking.value) {
    stopSpeech()
    return
  }
  const doc = document.querySelector('.vp-doc')
  if (!doc) return
  // 代码块不进语音：朗读出来是一串符号
  const clone = doc.cloneNode(true) as HTMLElement
  clone.querySelectorAll('pre').forEach(el => el.remove())
  const text = (clone.textContent || '').replace(/\s+/g, ' ').trim()
  if (!text) return

  const sentences = text.split(/(?<=[。！？；.!?])\s*/)
  const chunks: string[] = []
  let current = ''
  for (const s of sentences) {
    if ((current + s).length > 180 && current) {
      chunks.push(current)
      current = s
    } else {
      current += s
    }
  }
  if (current) chunks.push(current)

  const voices = window.speechSynthesis.getVoices()
  const lang = isEn.value ? 'en' : 'zh'
  const voice = voices.find(v => v.lang.toLowerCase().startsWith(lang)) || null
  const generation = speechGeneration
  speaking.value = true
  for (const chunk of chunks) {
    const utter = new SpeechSynthesisUtterance(chunk)
    if (voice) utter.voice = voice
    utter.lang = isEn.value ? 'en-US' : 'zh-CN'
    utter.onend = () => {
      // 队列自然播完时复位；被 stopSpeech 打断时 generation 已变，跳过
      if (generation === speechGeneration && !window.speechSynthesis.speaking) {
        speaking.value = false
      }
    }
    window.speechSynthesis.speak(utter)
  }
}

/** 通用后退入口：history 可用就用，否则回首页。 */
function goBack() {
  if (typeof window === 'undefined') return
  if (window.history.length > 1) window.history.back()
  else window.location.href = '/'
}

// 客户端首次加载 live2d 白猫看板娘。脚本与模型已自托管 docs/public/live2d/（同源加载）。
// 原走 jsDelivr：unpkg 国内可达性差经常加载不出来，jsDelivr 也有方差，且
// 「脚本 → model.json → moc/贴图」是串行发现链，每跳 0.5s+，猫要 2s 开外才出现。
// webpack 拆包加载顺序：先 main (L2Dwidget.min.js) 再 manifest (L2Dwidget.0.min.js)，
// 反序会报 webpackJsonp is not defined。
// dialog.script 键名是 snake_case（tap_body），不是文档写的 'tap body'（带空格）。
// 移动端 < 768 关闭。调试可在控制台 `window.__DISABLE_LIVE2D__ = true`。
const L2D_AUTOLOAD = '/live2d/L2Dwidget.min.js'
const L2D_MANIFEST = '/live2d/L2Dwidget.0.min.js'
const L2D_MODEL = '/live2d/tororo/tororo.model.json'
let l2dLoaded = false

function loadLive2d() {
  if (l2dLoaded) return
  l2dLoaded = true
  const win = window as any
  if (win.__DISABLE_LIVE2D__) return
  if (win.innerWidth < 768) return

  // 资源预热：模型全家桶 URL 静态已知，挂载瞬间并行拉起，砍掉串行发现链。
  // 放在这里而不是 config.mts head —— 移动端/禁用看板娘时不白下载 ~760KB。
  // 三种模式都是实测踩出来的：moc/json/mtn 走 XHR（as=fetch）、贴图走 new Image()
  // 且 widget 给它设了 crossOrigin='anonymous'（as=image）—— 两者都必须带
  // crossorigin 才能和消费方模式对上，否则整个被二次请求；widget 脚本走
  // 无 crossorigin 的 <script>（as=script），恰好不能带，带了反而错配。
  const preloads: Array<[string, string]> = [
    [L2D_MODEL, 'fetch'],
    ['/live2d/tororo/moc/tororo.moc', 'fetch'],
    ['/live2d/tororo/moc/tororo.2048/texture_00.png', 'image'],
    ['/live2d/tororo/tororo.pose.json', 'fetch'],
    ['/live2d/tororo/mtn/00_idle.mtn', 'fetch']
  ]
  for (const [href, kind] of preloads) {
    const link = document.createElement('link')
    link.rel = 'preload'
    link.as = kind
    link.href = href
    if (kind !== 'script') link.crossOrigin = ''
    document.head.appendChild(link)
  }

  const main = document.createElement('script')
  main.src = L2D_AUTOLOAD
  main.async = false

  const manifest = document.createElement('script')
  manifest.src = L2D_MANIFEST
  manifest.async = false
  manifest.onload = () => {
    if (!win.L2Dwidget) return
    win.L2Dwidget.init({
      model: { jsonPath: L2D_MODEL },
      display: { position: 'left', width: 150, height: 200, hOffset: 0, vOffset: -20 },
      mobile: { show: false },
      react: { opacityDefault: 1, opacityOnhover: 0.3 },
      dialog: {
        enable: true,
        hitokoto: false,
        script: {
          tap_body: ['干嘛呢。', '别戳了，我趴着呢。', '嗯？']
        }
      }
    })
  }

  document.body.appendChild(main)
  document.body.appendChild(manifest)
}

// 建站运行天数：以 git 首次提交日 2026-06-26 起算。SSR 期保持 null，
// onMounted 再算 —— 时间是运行时事实，静态渲染期写死必然 hydration mismatch
const FOUNDED_DATE = '2026-06-26'
const uptimeDays = ref<number | null>(null)

// —— 自建访客统计（server/stats.py + nginx 反代 /api/）——
// 只在生产域名下打点/拉数，本地开发不污染线上数据；
// 接口不可达时统计区整块隐藏，绝不挂"-"（评审问题 #2 的根治）
const siteStats = ref<{ uv: number; pv: number } | null>(null)
const postViews = ref<number | null>(null)
const postLikes = ref<number | null>(null)
const postReactions = ref<Record<string, number> | null>(null)
const myReactions = ref<string[]>([])
const liked = ref(false)

// 与 server/stats.py 的 REACT_EMOJIS 白名单保持一致
const REACT_EMOJIS = ['👍', '❤️', '😂', '🎉'] as const

async function refreshStats(path: string) {
  if (!statsAvailable()) return
  try {
    const res = await fetch(`/api/stats.json?url=${encodeURIComponent(path)}`)
    // 响应回来前路由又变了就丢弃，防止旧路径的阅读数串页
    if (!res.ok || window.location.pathname !== path) return
    const data = await res.json()
    siteStats.value = { uv: data.uv, pv: data.pv }
    postViews.value = typeof data.views === 'number' ? data.views : null
    postLikes.value = typeof data.likes === 'number' ? data.likes : null
    // 旧版后端无 reactions 字段 → null，反应行整体隐藏
    if (data.reactions && typeof data.reactions === 'object') {
      const counts: Record<string, number> = {}
      for (const e of REACT_EMOJIS) counts[e] = typeof data.reactions[e] === 'number' ? data.reactions[e] : 0
      postReactions.value = counts
    } else {
      postReactions.value = null
    }
  } catch {
    // 服务不在线时静默
  }
}

function syncReactionsState(path: string) {
  try {
    const saved = localStorage.getItem('reacted:' + path)
    myReactions.value = saved ? saved.split(',') : []
  } catch {
    myReactions.value = []
  }
}

// 反应：GET 打点式（无文本输入），服务端按 IP+路径+表情长期去重，可多选不同表情、无取消；
// localStorage 只记「我点过哪些」的 UI 态。行只在 postReactions 非 null（可用域且接口可达）时渲染
async function react(emoji: string) {
  const path = window.location.pathname
  if (myReactions.value.includes(emoji) || postReactions.value === null) return
  try {
    const res = await fetch(`/api/react?url=${encodeURIComponent(path)}&r=${encodeURIComponent(emoji)}`)
    if (!res.ok) return
    myReactions.value = [...myReactions.value, emoji]
    try {
      localStorage.setItem('reacted:' + path, myReactions.value.join(','))
    } catch {
      /* 隐私模式等存储不可用时只丢 UI 态，服务端已计数 */
    }
    // 响应期间路由变了就不动当前页的计数
    if (window.location.pathname === path && postReactions.value) {
      postReactions.value = { ...postReactions.value, [emoji]: (postReactions.value[emoji] || 0) + 1 }
    }
  } catch {
    // 服务不在线时静默
  }
}

function syncLikedState(path: string) {
  try {
    liked.value = localStorage.getItem('liked:' + path) === '1'
  } catch {
    liked.value = false
  }
}

// 点赞：GET 打点式（与 /api/hit 同构，无用户文本输入），服务端按 IP+路径长期去重；
// localStorage 只管「我赞过」的 UI 态。按钮只在 postLikes 非 null（即可用域且
// 接口可达）时渲染，所以这里不用再查 statsAvailable
async function likePost() {
  const path = window.location.pathname
  if (liked.value || postLikes.value === null) return
  try {
    const res = await fetch(`/api/like?url=${encodeURIComponent(path)}`)
    if (!res.ok) return
    liked.value = true
    try {
      localStorage.setItem('liked:' + path, '1')
    } catch {
      /* 隐私模式等存储不可用时只丢 UI 态，服务端已计数 */
    }
    // 响应期间路由变了就不动当前页的计数
    if (window.location.pathname === path) postLikes.value += 1
  } catch {
    // 服务不在线时静默
  }
}

function sendHit(path: string) {
  if (!statsAvailable()) return
  new Image().src = `/api/hit?url=${encodeURIComponent(path)}`
}

onMounted(() => {
  update()
  loadLive2d()
  canSpeak.value = 'speechSynthesis' in window
  uptimeDays.value = Math.max(1, Math.floor((Date.now() - new Date(FOUNDED_DATE).getTime()) / 86400000))
  setupSearchBeacon()
  setupSearchHotwords()
  sendHit(window.location.pathname)
  syncLikedState(window.location.pathname)
  syncReactionsState(window.location.pathname)
  void refreshStats(window.location.pathname)
})
watch(() => page.value.relativePath, () => {
  if (speaking.value) stopSpeech()
  update()
  sendHit(window.location.pathname)
  syncLikedState(window.location.pathname)
  syncReactionsState(window.location.pathname)
  void refreshStats(window.location.pathname)
})
</script>

<template>
  <Layout>
    <template #doc-before>
      <div v-if="isArticle" class="article-header">
        <button class="back-btn" @click="goBack">
          <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M19 12H5"></path>
            <polyline points="12 19 5 12 12 5"></polyline>
          </svg>
          <span>{{ t('back') }}</span>
        </button>
        <div class="article-meta">
          <time class="meta-date">{{ formatDate(frontmatter.date) }}</time>
          <span class="meta-dot">·</span>
          <span class="meta-reading">{{ readingTime }} {{ t('minRead') }}</span>
          <span class="meta-dot">·</span>
          <span class="meta-words">{{ wordCount }} {{ t('words') }}</span>
          <template v-if="postViews !== null">
            <span class="meta-dot">·</span>
            <span class="meta-views">
              <IconEye class="meta-icon" aria-hidden="true" />
              {{ postViews }} {{ t('reads') }}
            </span>
          </template>
          <template v-if="postLikes !== null">
            <span class="meta-dot">·</span>
            <button
              class="like-btn"
              :class="{ 'is-liked': liked }"
              type="button"
              :aria-label="t('likePost')"
              @click="likePost"
            >
              {{ liked ? '❤️' : '👍' }} {{ postLikes }}
            </button>
          </template>
          <template v-if="canSpeak">
            <span class="meta-dot">·</span>
            <button class="tts-btn" type="button" @click="toggleSpeech">
              <IconSquare v-if="speaking" class="meta-icon" aria-hidden="true" />
              <IconVolume2 v-else class="meta-icon" aria-hidden="true" />
              {{ speaking ? t('ttsStop') : t('ttsPlay') }}
            </button>
          </template>
        </div>
        <div v-if="postReactions !== null" class="reactions-row">
          <button
            v-for="e in REACT_EMOJIS"
            :key="e"
            class="reaction-btn"
            :class="{ 'is-mine': myReactions.includes(e) }"
            type="button"
            :aria-label="t('reactAria')"
            @click="react(e)"
          >
            {{ e }} <span class="reaction-count">{{ postReactions[e] || 0 }}</span>
          </button>
        </div>
        <div v-if="frontmatter.tags?.length" class="article-tags">
          <span v-for="tag in frontmatter.tags" :key="tag" class="tag">{{ tag }}</span>
        </div>
        <div v-if="frontmatter.tldr" class="tldr-block">
          <div class="tldr-label">{{ t('tldrLabel') }}</div>
          <p class="tldr-text">{{ frontmatter.tldr }}</p>
        </div>
      </div>
    </template>

    <template #doc-after>
      <div v-if="isArticle && relatedPosts.length" class="related-posts">
        <h3 class="related-title">{{ t('relatedPosts') }}</h3>
        <div class="related-grid">
          <a v-for="post in relatedPosts" :key="post.url" :href="post.url" class="related-card">
            <span class="related-date">{{ formatDate(post.date) }}</span>
            <span class="related-name">{{ post.title }}</span>
          </a>
        </div>
      </div>
      <div v-if="isArticle && (prevPost || nextPost)" class="post-nav">
        <a v-if="prevPost" :href="prevPost.url" class="post-nav-card">
          <span class="post-nav-label">← {{ t('prevPost') }}</span>
          <span class="post-nav-name">{{ prevPost.title }}</span>
        </a>
        <div v-else class="post-nav-card is-empty" aria-hidden="true"></div>
        <a v-if="nextPost" :href="nextPost.url" class="post-nav-card next">
          <span class="post-nav-label">{{ t('nextPost') }} →</span>
          <span class="post-nav-name">{{ nextPost.title }}</span>
        </a>
        <div v-else class="post-nav-card is-empty" aria-hidden="true"></div>
      </div>
      <!-- <Comment v-if="isArticle" /> --> <!-- 评论功能已下线 -->
    </template>

    <template #aside-outline-after>
      <ArticleQrCode v-if="isArticle" />
    </template>

    <template #not-found>
      <div class="not-found-page">
        <div class="not-found">
          <div class="not-found-bg">
            <div class="floating-star" style="--delay: 0s; --x: 20%; --y: 30%;"></div>
            <div class="floating-star" style="--delay: 1s; --x: 70%; --y: 20%;"></div>
            <div class="floating-star" style="--delay: 2s; --x: 40%; --y: 60%;"></div>
            <div class="floating-star" style="--delay: 3s; --x: 80%; --y: 70%;"></div>
            <div class="floating-star" style="--delay: 4s; --x: 15%; --y: 80%;"></div>
            <div class="floating-star" style="--delay: 5s; --x: 60%; --y: 40%;"></div>
          </div>
          <div class="not-found-content">
            <div class="error-code">
              <span class="digit">4</span>
              <span class="digit">0</span>
              <span class="digit">4</span>
            </div>
            <h1 class="error-title">{{ t('pageNotFound') }}</h1>
            <p class="error-desc">{{ t('pageNotFoundDesc') }}</p>
            <div class="not-found-actions">
              <button class="back-button" @click="goBack">
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M19 12H5"></path>
                  <polyline points="12 19 5 12 12 5"></polyline>
                </svg>
                {{ t('backPrev') }}
              </button>
              <a href="/" class="home-button">
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path>
                  <polyline points="9 22 9 12 15 12 15 22"></polyline>
                </svg>
                {{ t('backHome') }}
              </a>
            </div>
          </div>
        </div>
      </div>
    </template>

    <template #layout-bottom>
      <footer class="site-footer">
        <div class="footer-landscape-wrap" aria-hidden="true">
          <img class="footer-landscape footer-landscape-light" src="/footer-landscape.webp" alt="" loading="lazy" />
          <img class="footer-landscape footer-landscape-dark" src="/footer-landscape-dark.webp" alt="" loading="lazy" />
        </div>

        <div class="footer-inner">
          <div class="footer-main">
            <div class="footer-brand">Kiran's Blog</div>
            <p class="footer-desc">{{ t('footerDesc') }}</p>
            <nav class="footer-nav" :aria-label="t('footerMore')">
              <a :href="isEn ? '/en/tags' : '/tags'">{{ isEn ? 'Tags' : '标签' }}</a>
              <span class="footer-nav-dot">/</span>
              <a :href="isEn ? '/en/timeline' : '/timeline'">{{ isEn ? 'Timeline' : '时间线' }}</a>
              <span class="footer-nav-dot">/</span>
              <a :href="isEn ? '/en/shelf' : '/shelf'">{{ isEn ? 'Shelf' : '书影音' }}</a>
              <span class="footer-nav-dot">/</span>
              <a :href="isEn ? '/en/friends' : '/friends'">{{ isEn ? 'Friends' : '友链' }}</a>
            </nav>
            <p class="footer-meta">
              © 2026 Kiran. {{ t('rights') }}<br />
              Powered by VitePress
            </p>
            <div class="site-stats">
              <template v-if="siteStats">
                <span>{{ t('visit') }} {{ siteStats.uv }}</span>
                <span class="stats-dot">·</span>
                <span>{{ t('views') }} {{ siteStats.pv }}</span>
              </template>
              <template v-if="uptimeDays !== null">
                <span v-if="siteStats" class="stats-dot">·</span>
                <span>{{ t('uptime', { days: uptimeDays ?? 0 }) }}</span>
              </template>
            </div>
          </div>

          <div class="footer-aside">
            <div class="footer-qrcode">
              <img src="/joss-qrcode.jpg" alt="JOSS 实验室公众号二维码" loading="lazy" />
            </div>
            <div>
              <a v-if="isEn" href="/en/feed.rss" target="_blank" rel="noopener">RSS</a>
              <a v-else href="/feed.rss" target="_blank" rel="noopener">RSS</a>
              <span class="aside-dot">/</span>
              <a href="https://github.com/swwzfy" target="_blank" rel="noopener">GitHub</a>
              <span class="aside-dot">/</span>
              <a href="https://beian.miit.gov.cn/" target="_blank" rel="noopener">苏ICP备2026040107号-1</a>
            </div>
          </div>
        </div>
      </footer>
    </template>
  </Layout>
</template>
