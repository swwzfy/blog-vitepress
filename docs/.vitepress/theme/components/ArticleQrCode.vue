<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { useRoute } from 'vitepress'
import { useLocale } from '@/composables/useLocale'

const route = useRoute()
const { t } = useLocale()
const qrDataUrl = ref('')

// 内容就是当前完整 URL，手机扫码后打开同一篇文章（靠响应式布局变成移动端阅读）。
// qrcode 库按需加载：只在文章页挂载后拉取，不进 theme 主 chunk；固定白底黑码，暗色模式不做反色。
async function generate() {
  if (typeof window === 'undefined') return
  const href = window.location.href
  qrDataUrl.value = ''
  try {
    const { toDataURL } = await import('qrcode')
    const url = await toDataURL(href, {
      width: 144,
      errorCorrectionLevel: 'M',
      margin: 4,
      color: { dark: '#111111', light: '#ffffff' }
    })
    // 异步生成期间路由已切换，丢弃过期结果
    if (window.location.href === href) qrDataUrl.value = url
  } catch {
    // 生成失败不影响正文，占位文案仍显示
  }
}

onMounted(generate)
watch(() => route.path, generate)
</script>

<template>
  <div class="article-qr">
    <img v-if="qrDataUrl" :src="qrDataUrl" :alt="t('qrScanMobile')" width="144" height="144" />
    <span class="article-qr__label">{{ t('qrScanMobile') }}</span>
  </div>
</template>

<style scoped>
.article-qr {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-2);
  margin-top: var(--space-4);
  padding: var(--space-3);
  border: 1px solid var(--vp-c-divider);
  border-radius: var(--radius-card);
  background-color: var(--vp-c-bg-soft);
}

.article-qr img {
  display: block;
  width: 144px;
  height: 144px;
  border-radius: var(--radius-sm);
}

.article-qr__label {
  color: var(--vp-c-text-3);
  font-size: 12px;
  line-height: 1.5;
  text-align: center;
}
</style>
