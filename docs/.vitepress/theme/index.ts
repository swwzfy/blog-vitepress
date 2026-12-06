import DefaultTheme from 'vitepress/theme'
import { useRouter } from 'vitepress'
// JetBrains Mono 自托管（400/500，仅首页时钟卡使用）；替代大陆不可达的 Google Fonts
import '@fontsource/jetbrains-mono/400.css'
import '@fontsource/jetbrains-mono/500.css'
// 样式按域拆分在 styles/ 下。导入顺序 = 原 custom.css 的物理顺序，**不可重排**：
// 同特异性的规则靠先后决定胜负，调换顺序会造成静默的样式覆盖变化。
import './styles/tokens.css'
import './styles/base.css'
import './styles/home.css'
import './styles/about.css'
import './styles/a11y.css'
import './styles/notfound.css'
import './styles/article.css'
import './styles/footer.css'
import './styles/timeline.css'
import './styles/home-commands.css'
import './styles/friends.css'
import { onMounted, type App } from 'vue'
import Layout from './Layout.vue'
// markdown 页面里直接使用的站内组件，全局注册。
// 用静态 import：并入 theme chunk —— 它在每页 head 的 modulepreload 里，一次请求全到。
// 原先逐个 await import()：10 个组件是 10 个不在 modulepreload 里的独立 chunk，
// 而 VitePress 客户端要等 enhanceApp 结束才挂载，等于每次首屏先串行拉 10 个文件
import Tags from './Tags.vue'
import RecentPosts from './RecentPosts.vue'
import Stats from './Stats.vue'
import DateTimeWeather from './DateTimeWeather.vue'
import Archives from './Archives.vue'
import LifeList from './components/LifeList.vue'
import HomeBento from './HomeBento.vue'
import TechStack from './TechStack.vue'
import FriendsLinks from './components/FriendsLinks.vue'
import Shelf from './components/Shelf.vue'

export default {
  extends: DefaultTheme,
  Layout,
  setup() {
    // useRouter 必须在 setup 同步上下文调用（inject），钩子挂载延后到 onMounted
    const router = useRouter()
    onMounted(async () => {
      await import('./effects.js')
      const { initPageTransitions } = await import('./page-transitions.js')
      initPageTransitions(router)
    })
  },
  enhanceApp({ app }: { app: App }) {
    app.component('Tags', Tags)
    app.component('RecentPosts', RecentPosts)
    app.component('Stats', Stats)
    app.component('DateTimeWeather', DateTimeWeather)
    app.component('Archives', Archives)
    app.component('LifeList', LifeList)
    app.component('HomeBento', HomeBento)
    app.component('TechStack', TechStack)
    app.component('FriendsLinks', FriendsLinks)
    app.component('Shelf', Shelf)
  }
}
