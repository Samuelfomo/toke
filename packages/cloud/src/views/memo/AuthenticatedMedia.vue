<template>
  <div class="grid w-full min-w-0 gap-1.5">
    <img v-if="url && mime.startsWith('image/')" :src="url" :alt="attachment.name"
         class="max-h-52 max-w-full rounded object-contain">
    <audio v-else-if="url && mime.startsWith('audio/')" :src="url" controls class="w-full" />
    <video v-else-if="url && mime.startsWith('video/')" :src="url" controls class="max-h-52 max-w-full rounded" />
    <button v-if="!url && /^(audio|video)\//.test(attachment.mime)" type="button" :disabled="loading"
            class="w-fit rounded border border-blue-200 px-2 py-1 text-sm text-[#004aad]" @click="load">Lire le média</button>
    <button type="button" :disabled="loading" class="w-fit max-w-full break-words text-left text-sm text-[#004aad] underline"
            @click="download">{{ loading ? 'Chargement…' : `Télécharger ${attachment.name}` }}</button>
    <p v-if="error" role="alert" class="text-sm text-red-700">{{ error }}</p>
  </div>
</template>

<script setup lang="ts">
import { onUnmounted, ref, watch } from 'vue';
import MemoService, { type MemoAttachment } from '@/service/MemoService';
import { useMemoStore } from '@/stores/memoStore';

const props = defineProps<{ guid: string; attachment: MemoAttachment }>();
const store = useMemoStore();
const url = ref('');
const mime = ref('');
const loading = ref(false);
const error = ref('');
let request: AbortController | undefined;
const reset = () => {
  request?.abort();
  request = undefined;
  if (url.value) URL.revokeObjectURL(url.value);
  url.value = '';
  mime.value = '';
  error.value = '';
  loading.value = false;
};
async function load() {
  if (url.value) return url.value;
  if (loading.value || !store.sessionKey) return '';
  const controller = new AbortController();
  request = controller;
  const scope = store.sessionKey;
  loading.value = true;
  error.value = '';
  try {
    const blob = await MemoService.media(props.guid, props.attachment.id, controller.signal);
    if (request !== controller || scope !== store.sessionKey) return '';
    if (blob.type === 'application/json' || blob.type === 'text/html') throw new Error();
    mime.value = blob.type;
    url.value = URL.createObjectURL(blob);
    return url.value;
  } catch {
    if (request === controller) error.value = 'Ce fichier est indisponible ou son accès a expiré.';
    return '';
  } finally {
    if (request === controller) loading.value = false;
  }
}
async function download() {
  const source = await load();
  if (!source || source !== url.value) return;
  const link = document.createElement('a');
  link.href = source;
  link.download = props.attachment.name;
  link.click();
}
watch([() => store.sessionKey, () => props.guid, () => props.attachment.id], () => {
  reset();
  if (props.attachment.mime.startsWith('image/')) void load();
}, { immediate: true, flush: 'sync' });
onUnmounted(reset);
</script>
