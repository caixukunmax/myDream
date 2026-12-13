<template>
  <div class="generationStatus" :class="{ audio }">
    <div class="statusPanel">
      <span v-if="selected" class="history" title="生成中暂不可切换历史" aria-hidden="true"><icon-history :size="13" /></span>
      <div class="badge">
        <span role="status">{{ label }}</span>
        <button
          v-if="!readOnly"
          class="cancelButton nodrag nopan"
          type="button"
          title="停止本地等待，已提交的云端任务可能继续运行"
          :disabled="state.cancelling"
          @pointerdown.stop
          @mousedown.stop
          @dblclick.stop
          @keydown.stop
          @click.stop="state.cancel()">
          {{ state.cancelling ? "取消中…" : audio ? "取消" : "取消任务" }}
        </button>
      </div>
    </div>
    <span v-if="audio" class="play" aria-hidden="true"><icon-player-play :size="12" /></span>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { IconHistory, IconPlayerPlay } from "@tabler/icons-vue";

import type { MediaGenerationState } from "../useNodeGeneration";

const props = defineProps<{ state: MediaGenerationState; selected?: boolean; readOnly?: boolean }>();
const audio = computed(() => props.state.type === "audio");
const label = computed(() => {
  const { stage, progressPercent } = props.state;
  return stage || (progressPercent === undefined ? "生成中…" : `生成中 ${progressPercent}%…`);
});
</script>

<style scoped lang="scss">
.generationStatus {
  height: 100%;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  background: #2a2a2a;
  color: #f4f4f4;

  .statusPanel {
    position: relative;
    flex: 1;
    display: grid;
    place-items: center;
    background: #2a2a2a;
  }

  .history, .play {
    display: grid;
    place-items: center;
    width: 21px;
    height: 21px;
    border-radius: 7px;
  }

  .history {
    position: absolute;
    right: 6px;
    top: 5px;
    color: #747474;
    background: #202020;
  }

  .badge {
    display: flex;
    align-items: center;
    gap: 7px;
    border: 1px solid #666;
    border-radius: 5px;
    background: #181818;
    padding: 0 10px;
    font-size: 10px;
    line-height: 24px;
    font-weight: 600;
  }

  .cancelButton {
    position: absolute;
    bottom: 8px;
    left: 50%;
    transform: translateX(-50%);
    padding: 3px 10px;
    border: 0;
    background: transparent;
    font: inherit;
    color: #aaa;
    cursor: pointer;
    white-space: nowrap;

    &:hover, &:focus-visible { color: white; }
    &:disabled { opacity: .65; cursor: wait; }
  }

  &.audio {
    padding: 7px;
    gap: 7px;
    align-items: center;
    background: #202020;

    .statusPanel { align-self: stretch; border-radius: 6px; }
    .history { right: 0; top: 0; }
    .cancelButton { position: static; transform: none; padding: 0; }
    .play {
      border-radius: 50%;
      background: #303030;
      box-shadow: inset 0 0 0 1px #414141;
      color: #919191;
    }
  }
}
</style>
