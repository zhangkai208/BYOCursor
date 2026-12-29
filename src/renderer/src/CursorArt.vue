<script setup lang="ts">
defineProps<{ small?: boolean }>()
</script>

<template>
  <svg v-if="small" width="27" height="27" viewBox="0 0 28 28" aria-hidden="true">
    <rect width="28" height="28" rx="8" fill="#5159dc" />
    <path d="M7 6h3v2h3v2h3v2h3v2h3v2h-7v2h-2v2h-2v2H9v-7H8v-5H7z" fill="white" />
    <path d="M19 5v5m-2.5-2.5h5" stroke="white" stroke-width="1.5" />
  </svg>
  <svg v-else class="hero" viewBox="0 0 196 96" aria-hidden="true" fill="none">
    <defs>
      <pattern id="dots" width="8" height="8" patternUnits="userSpaceOnUse">
        <circle cx="3" cy="3" r="1" fill="#dce0fa" />
      </pattern>
      <path id="arrow" d="M0 0h7v5h7v5h7v5h7v5h7v5h7v5h7v5H29v5h-5v5h-5v5h-5v5H9V40H7V26H4V13H0Z" />
    </defs>
    <rect x="35" y="8" width="126" height="80" rx="33" fill="url(#dots)" />
    <path
      d="M20 63q32 12 45-8t-8-12q-20 16 20 24t48-10"
      stroke="#a1a8ed"
      stroke-width="1.6"
      stroke-dasharray="4 4"
    />
    <use href="#arrow" x="86" y="23" fill="#c2c6ff" stroke="#c2c6ff" stroke-width="6" />
    <use href="#arrow" x="82" y="18" fill="#fafbff" stroke="#353da4" stroke-width="6" />
    <use href="#arrow" x="82" y="18" fill="#6069ee" />
    <path d="M87 26h5v5h5v5h-5v-5h-5z" fill="#bdc8ff" />
    <path d="M131 10v17m-8-9h16M64 18v10m-5-5h10" stroke="#646be3" stroke-width="3" />
    <path d="M150 45v10m-5-5h10" stroke="#ffb852" stroke-width="3" />
  </svg>
</template>
