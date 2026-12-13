<template>
  <section v-if="prompt" class="motionPrompt" aria-label="视频提示词">
    <div class="heading">
      <strong>视频提示词</strong>
      <button type="button" aria-label="复制视频提示词" @click="copyPrompt">
        <icon-check v-if="copied" :size="14" /><icon-copy v-else :size="14" />
        <span aria-live="polite">{{ copied ? "已复制" : "复制" }}</span>
      </button>
    </div>
    <div class="promptText">
      <div>{{ prompt.intro }}</div>
      <div v-for="shot in prompt.shots" :key="shot.time" class="beat"><b>{{ shot.time }}</b> {{ shot.text }}</div>
    </div>
    <small v-if="failed" role="status">复制失败，请选中上方文字手动复制</small>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";
import { IconCheck, IconCopy } from "@tabler/icons-vue";
import { writeClipboardText } from "@/lib/clipboard";
import { type Entry, presets } from "./catalog";
import { getMotionPrompt } from "./motionPrompts";

const props = defineProps<{ entry: Entry }>();
const prompt = computed(() => {
  const preset = presets.find(item => item.id === props.entry.id);
  return preset && getMotionPrompt(preset.title);
});
const copied = ref(false);
const failed = ref(false);
let timer: number | undefined;

async function copyPrompt() {
  if (!prompt.value) return;
  window.clearTimeout(timer);
  copied.value = failed.value = false;
  try {
    const { intro, shots } = prompt.value;
    await writeClipboardText([intro, ...shots.map(shot => shot.time + "　" + shot.text)].join("\n"));
    copied.value = true;
    timer = window.setTimeout(() => { copied.value = false; }, 1800);
  } catch {
    failed.value = true;
  }
}
onBeforeUnmount(() => window.clearTimeout(timer));
</script>

<style scoped lang="scss">
.motionPrompt {
  flex-shrink: 0;
  margin: 8px 0 22px;
  padding-top: 14px;
  border-top: 1px solid #ffffff14;
  .heading {
    position: sticky; top: 0; background: #171717; z-index: 1;
    display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap;
    strong { font-size: 14px; font-weight: 600; }
    button {
      display: inline-flex; align-items: center; gap: 5px; min-height: 28px; padding: 0 9px;
      border: 0; border-radius: 8px; cursor: pointer; background: #292929; color: #ddd;
      font: inherit; font-size: 12px;
      &:hover { background: #373737; color: white; }
      &:focus-visible { outline: 1px solid #64ceee; outline-offset: 2px; }
    }
  }
  .promptText {
    margin-top: 10px; color: #ccc; font-size: 14px; line-height: 1.65;
    user-select: text; cursor: text; overflow-wrap: anywhere;
    .beat {
      margin-top: 10px;
      b { margin-right: 4px; color: #f2f2f2; font-size: 13px; font-weight: 600; white-space: nowrap; font-variant-numeric: tabular-nums; }
    }
  }
  small { display: block; margin-top: 8px; color: #ffc4a8; }
}
</style>
