<template>
  <div class="grid gap-2 text-sm">
    <label class="w-fit cursor-pointer rounded-md border border-blue-200 px-3 py-2 font-medium text-[#004aad] focus-within:ring-2"
           :class="{ 'opacity-50': disabled || files.length + retained.length >= 5 }">
      Joindre des fichiers
      <input type="file" multiple class="sr-only" accept=".jpg,.jpeg,.png,.gif,.webp,.pdf,.txt,.wav,.ogg,.mp3,.m4a,.mp4,.webm"
             :disabled="disabled || files.length + retained.length >= 5" @change="choose">
    </label>
    <ul v-if="files.length || retained.length" class="grid min-w-0 gap-1">
      <li v-for="item in retained" :key="item.id" class="flex gap-2 rounded bg-gray-50 p-2">
        <span class="min-w-0 flex-1 truncate">{{ item.name }}</span>
        <button type="button" :disabled="disabled" class="text-[#004aad] underline"
                :aria-label="`Retirer ${item.name}`" @click="$emit('remove-retained', item.id)">Retirer</button>
      </li>
      <li v-for="(file, index) in files" :key="index" class="flex items-center gap-2 rounded bg-gray-50 p-2">
        <img v-if="previews[index]" :src="previews[index]" alt="" class="size-9 shrink-0 rounded object-cover">
        <span class="min-w-0 flex-1 truncate">{{ file.name }}</span>
        <button type="button" :disabled="disabled" class="text-[#004aad] underline"
                :aria-label="`Retirer ${file.name}`" @click="$emit('update:files', files.filter((_, i) => i !== index))">Retirer</button>
      </li>
    </ul>
    <p v-if="error" role="alert" class="text-red-700">{{ error }}</p>
    <div v-if="progress !== null" class="grid gap-1" aria-live="polite">
      <progress :value="progress" max="100" class="w-full" aria-label="Téléversement des fichiers" />
      <span>{{ progress === 100 ? 'Enregistrement…' : `Téléversement · ${progress} %` }}</span>
    </div>
  </div>
</template>
<script setup lang="ts">
import { onUnmounted, ref, watch } from 'vue';
import type { MemoAttachment } from '@/service/MemoService';

const props = withDefaults(defineProps<{
  files: File[]; retained?: MemoAttachment[]; disabled?: boolean; progress?: number | null;
}>(), { retained: () => [], progress: null });
const emit = defineEmits<{ 'update:files': [File[]]; 'remove-retained': [string] }>();
const error = ref('');
const previews = ref<string[]>([]);
const release = () => previews.value.forEach(url => { if (url) URL.revokeObjectURL(url); });
watch(() => props.files, files => {
  release();
  previews.value = files.map(file => /^image\/(jpeg|png|gif|webp)$/.test(file.type) ? URL.createObjectURL(file) : '');
  error.value = '';
}, { immediate: true });
onUnmounted(release);
function choose(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = [...props.files, ...Array.from(input.files ?? [])];
  input.value = '';
  if (files.length + props.retained.length > 5 || files.some(file => !file.size || file.size > 10 * 1024 ** 2) ||
      files.reduce((sum, file) => sum + file.size, 0) > 25 * 1024 ** 2) {
    error.value = 'Maximum 5 fichiers, 10 Mo par fichier et 25 Mo par envoi.';
    return;
  }
  emit('update:files', files);
}
</script>
