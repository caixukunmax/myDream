<template>
  <div class="paletteEditor">
    <div class="rules">
      <button type="button" v-for="name in rules" :key="name" :aria-pressed="rule === name" @click="setRule(name)">{{ name }}</button>
      <button type="button" :disabled="reading" @click="fileInput?.click()">{{ reading ? '取色中…' : '从图片创建' }}</button>
      <input ref="fileInput" hidden type="file" accept="image/jpeg,image/png,image/webp,image/avif" @change="extract" />
    </div>
    <div class="band"><i v-for="(color,i) in colors" :key="i" :style="{ backgroundColor:color }" /></div>
    <div class="chips">
      <label v-for="(color,i) in colors" :key="i">
        <input type="color" :value="color" :aria-label="i ? '色值 '+(i+1) : '主色'" @input="change(i, ($event.target as HTMLInputElement).value)" />
        <span>{{ i ? color.toUpperCase() : '主色 ' + color.toUpperCase() }}</span>
        <button v-if="i" type="button" :aria-label="'移除色块 '+(i+1)" @click.prevent="remove(i)">×</button>
      </label>
    </div>
    <button type="button" :disabled="colors.length >= 12" @click="add">＋ 添加颜色　{{ colors.length }} / 12</button>
    <p v-if="error" role="alert">{{ error }}</p>
  </div>
</template>

<script setup lang="ts">
import { ref } from "vue";
const colors = defineModel<string[]>({ required: true });
const rules = ["自定义", "临近色", "互补色", "三等分"] as const;
const rule = ref<typeof rules[number]>("自定义");
const fileInput = ref<HTMLInputElement>();
const error = ref(""), reading = ref(false);
const hex = (values: number[]) => "#" + values.map(c => Math.round(c).toString(16).padStart(2, "0")).join("");

function setRule(name: typeof rules[number]) {
  rule.value = name;
  if (name === "自定义") return;
  const base = colors.value[0]!;
  const [r, g, b] = base.slice(1).match(/../g)!.map(v => parseInt(v, 16) / 255) as [number, number, number];
  const high = Math.max(r,g,b), low = Math.min(r,g,b), delta = high-low;
  const hue = !delta ? 0 : 60 * (high === r ? (g-b)/delta : high === g ? (b-r)/delta+2 : (r-g)/delta+4);
  const light = (high+low)/2;
  const saturation = delta ? delta / (1-Math.abs(2*light-1)) : .5;
  const offsets = name === "临近色" ? [-30,-15,15,30] : name === "互补色" ? [0,180,180,0] : [120,240,120,240];
  colors.value = [base, ...offsets.map((offset,i) => {
    const l = Math.min(.9, Math.max(.1,light + [-.17,-.08,.1,.2][i]!));
    return hex([0,8,4].map(n => {
      const k = (n + (360+hue+offset)/30) % 12;
      return 255 * (l - saturation * Math.min(l,1-l) * Math.max(-1,Math.min(k-3,9-k,1)));
    }));
  })];
}
function change(index: number, value: string) {
  colors.value = colors.value.map((c,i) => index === i ? value : c);
  setRule(index ? "自定义" : rule.value);
}
function add() {
  rule.value = "自定义";
  colors.value = [...colors.value, "#808080"];
}
function remove(index: number) {
  rule.value = "自定义";
  colors.value = colors.value.filter((_,i) => i !== index);
}
async function extract(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  reading.value = true;
  error.value = "";
  let image: ImageBitmap | undefined;
  try {
    image = await createImageBitmap(file, { resizeWidth: 96, resizeHeight: 96 });
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 96;
    const context = canvas.getContext("2d")!;
    context.drawImage(image,0,0,96,96);
    const pixels = context.getImageData(0,0,96,96).data;
    const bins = new Map<number, { count: number; rgb: number[] }>();
    for (let i=0; i<pixels.length; i+=4) {
      if (pixels[i+3]! < 128) continue;
      const key = (pixels[i]! >> 5) * 64 + (pixels[i+1]! >> 5) * 8 + (pixels[i+2]! >> 5);
      const bin = bins.get(key) ?? { count:0, rgb:[0,0,0] };
      bin.count++;
      for (let j=0;j<3;j++) bin.rgb[j] = bin.rgb[j]! + pixels[i+j]!;
      bins.set(key, bin);
    }
    const result: number[][] = [];
    for (const bin of [...bins.values()].sort((a,b) => b.count-a.count)) {
      const rgb = bin.rgb.map(c => c/bin.count);
      if (result.every(other => Math.hypot(...rgb.map((c,i) => c-other[i]!)) > 42)) result.push(rgb);
      if (result.length === 5) break;
    }
    if (!result.length) throw new Error();
    rule.value = "自定义";
    colors.value = result.map(hex);
  } catch { error.value = "未能提取颜色，请选择可读取的非透明图片"; }
  finally { image?.close(); reading.value = false; }
}
</script>

<style scoped lang="scss">
.paletteEditor {
  color:#ccc; font-size:12px; margin-bottom:16px;
  button { border:0; border-radius:6px; background:#353535; color:inherit; cursor:pointer; padding:6px 9px; &:hover, &[aria-pressed=true] { background:#eee; color:#111; } &:disabled { opacity:.5; } }
  .rules, .chips, .band { display:flex; gap:5px; flex-wrap:wrap; margin-bottom:10px; }
  .rules { button:last-of-type { margin-left:auto; } input { display:none; } }
  .band { border-radius:8px; overflow:hidden; gap:0; i { flex:1; height:52px; } }
  .chips label { display:flex; align-items:center; background:#191919; border-radius:7px; padding:4px; gap:4px;
    input { width:24px; height:26px; padding:0; border:0; background:none; cursor:pointer; }
    button { background:none; padding:3px; }
  }
  p { color:#ffafa4; }
}
</style>
