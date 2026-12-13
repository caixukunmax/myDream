<template>
  <span class="guideArtwork" :class="{ lens: label === '相机' }" :style="swatch" aria-hidden="true">
    <svg v-if="!swatch && label !== '相机'" viewBox="0 0 32 24" fill="none">
      <g v-if="label === '风格'">
        <rect width="32" height="24" rx="5" fill="#94918f" />
        <path d="M3 2v20M29 2v20" stroke="#353230" stroke-width="3" stroke-dasharray="3 3"/>
        <g fill="#292724">
          <circle cx="12" cy="7" r="3.5"/><circle cx="19" cy="6" r="4.5"/>
          <rect x="9" y="10" width="12" height="8" rx="2"/>
          <path d="M20 13l5-3v8l-5-3zM14 17h3l2 6h-2l-1.5-4-2 4h-2z"/>
        </g>
      </g>
      <g v-else-if="label === '配色'">
        <rect width="32" height="24" rx="5" fill="#252525" />
        <circle cx="16" cy="9" r="5.5" fill="#962e42"/>
        <circle cx="13" cy="14" r="5.5" fill="#598626" opacity=".85"/>
        <circle cx="19" cy="14" r="5.5" fill="#4934ab" opacity=".85"/>
        <path d="M16 10q3 1 2 4h-4q-1-3 2-4" fill="#b6a390"/>
      </g>
      <g v-else-if="label === '构图'">
        <rect width="32" height="24" rx="5" fill="#6854a4"/>
        <path d="M0 21l8-9 6 6 6-9 12 12v3H0Z" fill="#392d68"/>
        <path d="M11 0v24M21 0v24M0 8h32M0 16h32" stroke="#242034" opacity=".65" />
        <path d="M4 8V4h5m14 0h5v4M4 16v4h5m14 0h5v-4" stroke="#17151e" stroke-width="2"/>
        <circle cx="11" cy="8" r="2" fill="#c1a4fe"/>
      </g>
      <g v-else>
        <rect width="32" height="24" rx="5" fill="#aa9633" />
        <g transform="rotate(10 16 12)" fill="#27241a">
          <path d="M12 2h5l5 19H7z"/><path d="M4 19h21v3H4z"/>
          <path d="M14 18l9-15" stroke="#171611" stroke-width="2"/>
          <path d="M7 3Q4 7 5 11m20 1q2-3 2-7" stroke="#514719" stroke-width="1.5" fill="none"/>
          <path d="M16 11l4 2 2-4-4-2z" fill="#e5ce61"/>
        </g>
      </g>
    </svg>
  </span>
</template>

<script setup lang="ts">
defineProps<{ label: "风格" | "配色" | "构图" | "节奏" | "相机"; swatch?: { background: string } }>();
</script>

<style scoped lang="scss">
.guideArtwork {
  display: grid;
  place-items: center;
  flex: none;
  width: 38px;
  height: 30px;
  box-sizing: border-box;
  padding: 3px;
  border-radius: 9px;
  background: linear-gradient(#191919, #111);
  box-shadow: inset 0 0 0 2px #0004, 0 1px 1px #fff1;
  overflow: hidden;
  svg { width: 100%; border-radius: 5px; }
  &.lens {
    width: 32px;
    margin-inline: 3px;
    border-radius: 50%;
    background:
      radial-gradient(circle at 43% 39%, #cfdbff 1%, #7684b7 4%, transparent 12%),
      radial-gradient(circle at 60% 62%, #566b87, transparent 16%),
      radial-gradient(circle, #151427 10%, #30374a 26%, #111 31%, #36333b 40%, #101010 45%, #252525 57%, #454545 61%, #151515 66%);
  }
}
</style>
