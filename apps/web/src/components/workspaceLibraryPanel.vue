<template>
  <section v-if="embedded" v-show="visible" v-bind="$attrs" class="embeddedLibrary" :aria-label="title"><slot /></section>
  <el-drawer v-else v-model="visible" v-bind="$attrs" :title="title" :withHeader="false" :modal="false" :modalPenetrable="true" :lockScroll="false" :closeOnClickModal="false" :destroyOnClose="false" size="calc(100vw - 32px)" appendToBody><slot /></el-drawer>
</template>

<script setup lang="ts">
import { ElDrawer } from "element-plus";
// 首页可直接打开资源库，不能依赖工作区路由先加载抽屉样式。
import "element-plus/es/components/drawer/style/css";
defineOptions({ inheritAttrs: false });
defineProps<{ embedded?: boolean; title: string }>();
const visible = defineModel<boolean>({ required: true });
</script>

<style scoped>
.embeddedLibrary { height: 100%; min-height: 0; overflow: hidden; }
</style>
