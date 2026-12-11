<template>
  <section v-if="embedded" v-show="visible" v-bind="$attrs" class="embeddedLibrary" :aria-label="title"><slot /></section>
  <el-drawer v-else v-model="visible" v-bind="$attrs" :title="title" :withHeader="false" :modal="false" :modalPenetrable="true" :lockScroll="false" :closeOnClickModal="false" :destroyOnClose="false" size="calc(100vw - 32px)" appendToBody><slot /></el-drawer>
</template>

<script setup lang="ts">
import { ElDrawer } from "element-plus";
defineOptions({ inheritAttrs: false });
defineProps<{ embedded?: boolean; title: string }>();
const visible = defineModel<boolean>({ required: true });
</script>

<style scoped>
.embeddedLibrary { height: 100%; min-height: 0; overflow: hidden; }
</style>
