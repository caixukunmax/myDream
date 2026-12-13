<template>
  <teleport to="body">
    <div v-if="visible" class="loadingPage" :class="{ finishing }" role="status" aria-label="正在加载项目">
      <img v-if="reducedMotion || failed" class="still" :src="icon" alt="" />
      <img v-else class="flight" :key="finishing ? 'ready' : 'loading'" :src="finishing ? flightReady : flightLoop" alt="" @error="failed = true" />
    </div>
  </teleport>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from "vue";
import icon from "@toonflow/assets/logo.iconset/icon_256x256.png";
import flightLoop from "@toonflow/assets/flightLoop.webp";
import flightReady from "@toonflow/assets/flightReady.webp";

const props = defineProps<{ active: boolean }>();
const visible = defineModel<boolean>("visible", { default: false });
const drawn = defineModel<boolean>("drawn", { default: false });
const finishing = ref(false);
const failed = ref(false);
const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
const reducedMotion = ref(motionPreference.matches);

function updateMotionPreference(event: MediaQueryListEvent) {
  reducedMotion.value = event.matches;
}
motionPreference.addEventListener("change", updateMotionPreference);
onBeforeUnmount(() => motionPreference.removeEventListener("change", updateMotionPreference));

// 首页等待 drawn 才进入工作区。即使图片加载失败或动画被禁用，也必须放行路由。
watch([() => props.active, reducedMotion, failed], ([active, reduced, unavailable], _, cleanup) => {
  const animate = !reduced && !unavailable;
  finishing.value = false;
  if (active) {
    visible.value = true;
    drawn.value = !animate;
    if (animate) {
      const timer = window.setTimeout(() => { drawn.value = true; }, 480);
      cleanup(() => window.clearTimeout(timer));
    }
  } else if (visible.value) {
    if (!animate || !drawn.value) {
      visible.value = false;
      return;
    }
    finishing.value = true;
    const timer = window.setTimeout(() => { visible.value = false; }, 420);
    cleanup(() => window.clearTimeout(timer));
  }
}, { immediate: true });
</script>

<style lang="scss" scoped>
.loadingPage {
  position: fixed;
  inset: 0;
  z-index: 1100;
  display: grid;
  place-items: center;
  background: radial-gradient(var(--el-border-color) 1px, transparent 1px) center / 20px 20px var(--el-bg-color);

  .flight {
    width: min(400px, 96vw);
    aspect-ratio: 5 / 2;
    filter: drop-shadow(0 8px 22px #0003);
  }
  .still { width: 92px; height: 92px; }

  @media (prefers-reduced-motion: no-preference) {
    &:not(.finishing) .flight { animation: takeOff 320ms cubic-bezier(.18,.78,.28,1) both; }
    &.finishing { animation: fadeOut 140ms ease-in 280ms forwards; }
  }
}

@keyframes takeOff {
  from { opacity: 0; transform: translateY(9px) scale(.96); }
  to { opacity: 1; transform: none; }
}
@keyframes fadeOut {
  to { opacity: 0; }
}
</style>
