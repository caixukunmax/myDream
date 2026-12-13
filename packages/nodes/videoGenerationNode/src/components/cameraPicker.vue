<template>
  <section class="cameraPicker">
    <header>
      <strong>相机设置</strong>
      <button v-if="summary" @click="draft = {}"><icon-rotate-2 :size="15" /> 全部重置</button>
      <button aria-label="关闭相机设置" @click="emit('close')"><icon-x :size="16" /></button>
    </header>
    <div class="monitor">
      <div class="screen">
        <div class="scene" :style="{ ...grading, transform: 'scale(' + zoom + ')' }">
          <img :src="portrait" alt="道场人像取景预览" :style="{ filter: 'blur(' + blur + 'px)' }" />
          <img class="subject" :src="portrait" alt="" />
        </div>
        <small>模拟取景</small>
        <div class="readout"><span>16:9</span><span>{{ draft.焦距 || 'Auto' }}</span><span>{{ draft.光圈 || 'Auto' }}</span><span>ISO Auto</span><span>WB 5600K</span><span>BAT 100%</span></div>
      </div>
    </div>
    <div class="wheels">
      <div v-for="key in cameraKeys" :key="key" class="dial" @wheel.prevent="scroll(key, $event)">
        <button :aria-label="'上一档' + key" :disabled="!index(key)" @click="step(key,-1)"><icon-chevron-up :size="14" /></button>
        <label :class="{ chosen: draft[key] }">
          <span :key="draft[key]">
            <b v-if="key === '焦距' && draft[key]">{{ parseInt(draft[key]) }}</b>
            <component v-else :is="icons[key]" :size="26" stroke="1.5" />
            {{ key === '焦距' && draft[key] ? 'mm' : draft[key] || 'Auto' }}
          </span>
          <select :aria-label="key" :value="draft[key] || 'Auto'" @change="choose(key, ($event.target as HTMLSelectElement).value)">
            <option v-for="option in cameraOptions[key]" :key="option">{{ option }}</option>
          </select>
        </label>
        <button :aria-label="'下一档' + key" :disabled="index(key) >= cameraOptions[key].length-1" @click="step(key,1)"><icon-chevron-down :size="14" /></button>
        <strong>{{ key }}</strong>
      </div>
    </div>
    <footer><span>{{ summary }}</span><button @click="emit('choose', summary ? draft : undefined)">确认</button></footer>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { IconCamera, IconVideo, IconFocusCentered, IconAperture, IconChevronUp, IconChevronDown, IconRotate2, IconX } from "@tabler/icons-vue";
import { cameraOptions, cameraKeys, cameraLabel, type CameraKey, type CameraSettings } from "../guidance";
const props = defineProps<{ initial?: CameraSettings }>();
const emit = defineEmits<{ close: []; choose: [settings?: CameraSettings] }>();
const draft = ref<CameraSettings>({ ...props.initial });
const portrait = "/guidance/camera.png";
const summary = computed(() => cameraLabel(draft.value));
const icons = { 相机: IconCamera, 镜头: IconVideo, 焦距: IconFocusCentered, 光圈: IconAperture };
const index = (key: CameraKey) => Math.max(0, cameraOptions[key].indexOf(draft.value[key] || "Auto"));
const zoom = computed(() => [1.55, 1, 1.16, 1.36, 1.68, 2.15, 2.65, 3.55][index("焦距")]);
const blur = computed(() => [0, 3.6, 1.3, .15][index("光圈")]);
const grading = computed(() => {
  const camera = index("相机"), lens = index("镜头");
  const saturation = [1,1.08,.88,.95,1.17,1.05,.84,.8,1.12,1.06][camera];
  return { filter: "saturate(" + saturation + ") contrast(" + (1 + lens * .012) + ")" };
});
function choose(key: CameraKey, value: string) {
  if (value === "Auto") delete draft.value[key];
  else draft.value[key] = value;
}
function step(key: CameraKey, offset: number) {
  const next = cameraOptions[key][index(key) + offset];
  if (next) choose(key, next);
}
let lastScroll = -Infinity;
function scroll(key: CameraKey, event: WheelEvent) {
  if (!event.deltaY || event.timeStamp - lastScroll < 130) return;
  lastScroll = event.timeStamp;
  step(key, Math.sign(event.deltaY));
}
</script>

<style scoped lang="scss">
.cameraPicker {
  flex:1; display:flex; flex-direction:column; padding:16px; gap:14px; color:#efefef; overflow:auto;
  button { border:none; display:inline-flex; align-items:center; justify-content:center; gap:6px; color:#bbb; background:none; border-radius:10px; cursor:pointer;
    &:enabled:hover { color:white; background:#353535; }
    &:disabled { opacity:.38; cursor:default; }
  }
  header, footer { display:flex; align-items:center; gap:12px; flex-shrink:0; }
  header { padding:0 2px; strong { margin-right:auto; } button { height:26px; } }
  .monitor { margin:auto; width:min(450px, 62vh, 90%); padding:9px; background:black; border-radius:40px; flex-shrink:0;
    .screen { position:relative; aspect-ratio:16/9; border-radius:32px; overflow:hidden; }
    .scene { position:absolute; inset:0; transform-origin:50% 14%; transition:transform .28s ease, filter .25s;
      img { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; transition:filter .25s; }
      .subject { mask-image:radial-gradient(ellipse 11% 65% at 50% 52%, black 64%, transparent 96%); }
    }
    small { position:absolute; top:12px; left:20px; color:white; text-shadow:0 1px 3px #000; font-size:10px; }
    .readout { position:absolute; inset:auto 3% 4%; display:flex; justify-content:space-around; background:#1116; border:1px solid #fff2; border-radius:30px; padding:9px 0; font:600 10px monospace; }
  }
  .wheels { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); width:min(900px,100%); margin:0 auto; gap:10px; }
  .dial { display:flex; flex-direction:column; align-items:center; gap:12px;
    button { width:36px; height:19px; background:#232323; }
    label { position:relative; width:min(180px,93%); height:clamp(65px,12vh,92px); border-radius:80px; background:linear-gradient(#0f0f0f,#222); border:1px solid #696969; color:#aaa;
      span { display:flex; height:100%; flex-direction:column; align-items:center; justify-content:center; font-size:12px; gap:8px; text-align:center; }
      b { font-size:27px; }
      &.chosen, &:focus-within { border-color:#eee; color:white; }
      select { position:absolute; inset:0; width:100%; height:100%; opacity:0; cursor:pointer; color-scheme:dark; }
    }
    strong { margin-top:5px; font-size:14px; }
  }
  footer { color:#aaa; font-size:12px; button { margin-left:auto; color:#111; background:#fff; padding:10px 24px; font-size:14px; &:enabled:hover { color:#111; background:#ddd; } } }
  @media(max-width:640px) { .wheels { grid-template-columns:1fr 1fr; } }
}
</style>
