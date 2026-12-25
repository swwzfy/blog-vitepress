<script setup lang="ts">
import { useLocale } from '@/composables/useLocale'
import IconRust from '~icons/simple-icons/rust'
import IconPython from '~icons/simple-icons/python'
import IconTypeScript from '~icons/simple-icons/typescript'
import IconVue from '~icons/simple-icons/vuedotjs'
import IconRobot from '~icons/mdi/robot'
import IconVitePress from '~icons/simple-icons/vitepress'
import IconLinux from '~icons/simple-icons/linux'
import IconDocker from '~icons/simple-icons/docker'

const { t } = useLocale()

// 单色品牌图标：品牌图形统一用 Simple Icons 的填充形状（AI Agent 用 MDI robot），
// 每个技术配浅/暗两档品牌色，按徽章底（#f6f6f7 / #202127）过非文本对比度 ≥4.5:1。
const stack = [
  { name: 'Rust', icon: IconRust, colorLight: '#B7410E', colorDark: '#FF8A65' },
  { name: 'Python', icon: IconPython, colorLight: '#3670A0', colorDark: '#6CB6FF' },
  { name: 'TypeScript', icon: IconTypeScript, colorLight: '#2C6FB8', colorDark: '#6BA8F0' },
  { name: 'Vue', icon: IconVue, colorLight: '#1F7A5C', colorDark: '#5FD3A6' },
  { name: 'AI Agent', icon: IconRobot, colorLight: '#7C3AED', colorDark: '#A79BFF' },
  { name: 'VitePress', icon: IconVitePress, colorLight: '#4F63D2', colorDark: '#8FA2FF' },
  { name: 'Linux', icon: IconLinux, colorLight: '#8A6A00', colorDark: '#FCC624' },
  { name: 'Docker', icon: IconDocker, colorLight: '#4C5FE0', colorDark: '#8C9BFF' }
]
</script>

<template>
  <div class="tech-stack">
    <p class="tech-stack-label">{{ t('techStackLabel') }}</p>
    <div class="tech-stack-badges">
      <span
        v-for="item in stack"
        :key="item.name"
        class="tech-badge"
        :style="{ '--tech-color-light': item.colorLight, '--tech-color-dark': item.colorDark }"
      >
        <component :is="item.icon" class="tech-badge-icon" aria-hidden="true" />
        <span class="tech-badge-name">{{ item.name }}</span>
      </span>
    </div>
  </div>
</template>

<style scoped>
.tech-stack {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 0 24px 8px;
}

.tech-stack-label {
  font-size: 13px;
  color: var(--vp-c-text-3);
  margin: 0;
  letter-spacing: 0.5px;
}

.tech-stack-badges {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
}

.tech-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 12px;
  font-size: 13px;
  font-weight: 500;
  color: var(--vp-c-text-2);
  background: var(--vp-c-bg-soft);
  border: 1px solid var(--vp-c-border);
  border-radius: 20px;
  transition: border-color 0.2s, color 0.2s;
}

.tech-badge:hover {
  border-color: var(--vp-c-brand-1);
  color: var(--vp-c-text-1);
}

.tech-badge-icon {
  width: 16px;
  height: 16px;
  flex: none;
  color: var(--tech-color-light);
  transition: color 0.2s;
}

:global(html.dark .tech-badge-icon) {
  color: var(--tech-color-dark);
}

.tech-badge-name {
  line-height: 1;
}
</style>
