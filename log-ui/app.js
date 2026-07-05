const { createApp, computed, onMounted, reactive, ref } = Vue;

const app = createApp({
  setup() {
    const loading = ref(false);
    const items = ref([]);
    const selectedLog = ref(null);
    const lastQuery = ref("*");

    const filters = reactive({
      service: "demo-api",
      level: "",
      keyword: "",
      trace_id: "",
      range: getDefaultRange(),
      limit: 100
    });

    const statusText = computed(() => {
      if (loading.value) {
        return "正在查询日志...";
      }

      return `共 ${items.value.length} 条，LogsQL: ${lastQuery.value}`;
    });

    const detailSubtitle = computed(() => {
      if (!selectedLog.value) {
        return "选择一条日志查看完整字段";
      }

      const service = selectedLog.value.service || "-";
      const time = selectedLog.value._time || selectedLog.value.time;
      return `${service} · ${formatTime(time)}`;
    });

    const selectedLogJson = computed(() => {
      return selectedLog.value ? JSON.stringify(selectedLog.value, null, 2) : "";
    });

    async function searchLogs() {
      loading.value = true;
      selectedLog.value = null;

      try {
        const params = new URLSearchParams();
        appendParam(params, "service", filters.service);
        appendParam(params, "level", filters.level);
        appendParam(params, "keyword", filters.keyword);
        appendParam(params, "trace_id", filters.trace_id);
        appendParam(params, "limit", filters.limit);

        if (Array.isArray(filters.range) && filters.range.length === 2) {
          appendParam(params, "from", toIsoString(filters.range[0]));
          appendParam(params, "to", toIsoString(filters.range[1]));
        }

        const response = await fetch(`/api/logs?${params.toString()}`);
        const payload = await response.json();

        if (!response.ok) {
          throw new Error(payload.message || payload.error || "查询失败");
        }

        items.value = payload.items;
        lastQuery.value = payload.query;
        selectedLog.value = payload.items[0] || null;
      } catch (error) {
        items.value = [];
        lastQuery.value = "查询失败";
        ElementPlus.ElMessage.error(error.message || "查询失败");
      } finally {
        loading.value = false;
      }
    }

    function selectLog(row) {
      selectedLog.value = row || null;
    }

    async function copySelectedLog() {
      if (!selectedLog.value) {
        return;
      }

      await navigator.clipboard.writeText(JSON.stringify(selectedLog.value, null, 2));
      ElementPlus.ElMessage.success("已复制日志详情");
    }

    onMounted(searchLogs);

    return {
      filters,
      loading,
      items,
      selectedLog,
      selectedLogJson,
      statusText,
      detailSubtitle,
      searchLogs,
      selectLog,
      copySelectedLog,
      formatTime,
      levelTagType,
      normalizeLevel
    };
  }
});

app.use(ElementPlus);
app.mount("#app");

function appendParam(params, key, value) {
  if (value !== undefined && value !== null && String(value).trim() !== "") {
    params.set(key, String(value).trim());
  }
}

function getDefaultRange() {
  const to = new Date();
  const from = new Date(to.getTime() - 15 * 60 * 1000);
  return [from, to];
}

function toIsoString(value) {
  const date = value instanceof Date ? value : new Date(value);
  return date.toISOString();
}

function normalizeLevel(level) {
  return String(level || "unknown").toUpperCase();
}

function levelTagType(level) {
  const normalized = String(level || "").toLowerCase();
  if (normalized === "error") {
    return "danger";
  }
  if (normalized === "warn" || normalized === "warning") {
    return "warning";
  }
  if (normalized === "info") {
    return "primary";
  }
  if (normalized === "debug") {
    return "success";
  }
  return "info";
}

function formatTime(value) {
  if (!value) {
    return "-";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleString("zh-CN", {
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  });
}
