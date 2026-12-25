<script setup lang="ts">
import { computed } from 'vue'
import { zhPosts, enPosts, byDateDesc } from '@/utils/posts'
import { formatDate } from '@/utils/format'
import { useLocale } from '@/composables/useLocale'
import IconMemo from '~icons/fluent-emoji-flat/memo'
import IconArrowRight from '~icons/lucide/arrow-right'

const RECENT_LIMIT = 5

const { isEn, t } = useLocale()

const posts = computed(() => {
  const source = isEn.value ? enPosts : zhPosts
  return [...source]
    .sort(byDateDesc)
    .slice(0, RECENT_LIMIT)
})
</script>

<template>
  <div class="recent-posts">
    <h2 class="section-title">
      <IconMemo class="title-icon" aria-hidden="true" />
      {{ t('recentPosts') }}
      <a class="view-all" :href="isEn ? '/en/archives' : '/archives'">
        {{ t('viewAll') }}
        <IconArrowRight class="view-all-icon" aria-hidden="true" />
      </a>
    </h2>
    <div class="posts-list">
      <a v-for="post in posts" :key="post.url" :href="post.url" class="post-card">
        <div class="post-header">
          <h3 class="post-title">{{ post.title }}</h3>
          <time class="post-date">{{ formatDate(post.date) }}</time>
        </div>
        <p v-if="post.description" class="post-desc">{{ post.description }}</p>
        <div v-if="post.tags.length" class="post-tags">
          <span v-for="tag in post.tags" :key="tag" class="post-tag">{{ tag }}</span>
        </div>
      </a>
    </div>
  </div>
</template>

<style scoped>
.recent-posts {
  margin-top: 48px;
  padding-top: 32px;
  border-top: 1px solid var(--vp-c-divider);
}

.section-title {
  font-size: 24px;
  font-weight: 700;
  color: var(--vp-c-text-1);
  margin: 0 0 24px 0;
  display: flex;
  align-items: center;
  gap: 8px;
}

.title-icon {
  width: 28px;
  height: 28px;
  flex: none;
}

/* 标题行右侧的「全部文章 →」，压掉 .vp-doc a 的下划线/配色 */
.view-all {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
  font-size: 14px;
  font-weight: 500;
  color: var(--vp-c-text-3);
  text-decoration: none;
  transition: color 0.2s;
}

.view-all-icon {
  width: 14px;
  height: 14px;
  flex: none;
}

.view-all:hover {
  color: var(--vp-c-brand-1);
  text-decoration: none;
}

.posts-list {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.post-card {
  display: block;
  padding: 20px;
  background: var(--vp-c-bg-soft);
  border: 1px solid var(--vp-c-border);
  border-radius: 12px;
  text-decoration: none;
  transition: all 0.25s cubic-bezier(0.25, 0.46, 0.45, 0.94);
}

.post-card:hover {
  border-color: var(--vp-c-brand-1);
  box-shadow: 0 4px 16px var(--vp-c-brand-soft);
  transform: translateY(-2px);
}

.post-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}

.post-title {
  font-size: 18px;
  font-weight: 600;
  color: var(--vp-c-text-1);
  margin: 0;
  line-height: 1.4;
}

.post-date {
  font-size: 14px;
  color: var(--vp-c-text-3);
  flex-shrink: 0;
}

.post-desc {
  font-size: 14px;
  color: var(--vp-c-text-2);
  margin: 8px 0 0 0;
  line-height: 1.6;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.post-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 12px;
}

.post-tag {
  font-size: 12px;
  color: var(--vp-c-brand-1);
  background: var(--vp-c-brand-soft);
  padding: 2px 8px;
  border-radius: 4px;
}

@media (max-width: 768px) {
  .post-header {
    flex-direction: column;
    gap: 4px;
  }
}
</style>
