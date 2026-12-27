<template>
  <div class="shell" :class="{ 'nav-open': navOpen }">
    <aside class="sidebar">
      <DashboardLogo />
      <NavMenu @navigate="closeNav" />
      <div class="sidebar-foot">
        <UserProfile />
        <NavFooter />
      </div>
    </aside>

    <div class="shell-scrim" @click="closeNav"></div>

    <main class="main">
      <header class="topbar">
        <DashboardNavigator />
        <div class="top-actions">
          <button
            class="icon-btn nav-toggle"
            type="button"
            :aria-label="$t('shell_toggle_nav')"
            :aria-expanded="navOpen ? 'true' : 'false'"
            @click="toggleNav"
          >
            <i class="ph ph-list"></i>
          </button>
        </div>
      </header>

      <div class="content">
        <div v-if="sessionMode && sessionUnavailable" class="session-status panel" role="alert">
          <span>{{ sessionText.unavailable }}</span>
          <button type="button" class="btn" @click="retrySession">{{ sessionText.retry }}</button>
        </div>
        <router-view></router-view> <!-- ✅ Render the current route component here -->
      </div>
    </main>
  </div>
</template>

<script setup>
import { computed, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { useI18n } from "vue-i18n";
import { retrySession, sessionMode, sessionUnavailable } from "@api";
import { sessionMessages } from "../../session.mjs";

import DashboardLogo from "@/dashboard/components/header/DashboardLogo.vue";
import DashboardNavigator from "@/dashboard/components/header/DashboardNavigator.vue";
import UserProfile from "@/dashboard/components/header/UserProfile.vue";
import NavMenu from "@/dashboard/components/navigator/NavMenu.vue";
import NavFooter from "@/dashboard/components/navigator/NavFooter.vue";

const route = useRoute();
const { locale } = useI18n();
const sessionText = computed(() => sessionMessages[locale.value] || sessionMessages.en);

// ✅ Off-canvas sidebar state. Only reachable below the 760px breakpoint,
//    where the sidebar becomes a drawer (see style.css section 8).
const navOpen = ref(false);

const toggleNav = () => {
  navOpen.value = !navOpen.value;
};

const closeNav = () => {
  navOpen.value = false;
};

// ✅ Close the drawer whenever navigation happens
watch(route, closeNav);
</script>

<style scoped>
.session-status {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 16px;
  padding: 14px 16px;
}
</style>

<script>
export default {
  name: "DashboardApp",
};
</script>
