<script setup lang="ts">
/**
 * DataTabView —— 数据展示 tab
 * 
 * 显示项目下已收集的实验运行数据：
 * - runs 列表（被试参与记录）
 * - 每个 run 的状态、时间、参与者
 * - 点击 run 查看详细数据（run_data + run_events）
 */

import { onMounted, ref, watch } from 'vue'

import { listRuns, getRunData, listRunEvents, type Run, type RunData, type RunEvent } from '@/api/runtime'
import { ApiError } from '@/lib/apiClient'
import Card from '@/components/ui/Card.vue'
import Spinner from '@/components/ui/Spinner.vue'
import EmptyState from '@/components/EmptyState.vue'

const props = defineProps<{
  projectId: string
}>()

// runs 列表
const runs = ref<Run[]>([])
const loadingRuns = ref<boolean>(false)
const runsError = ref<string>('')

// 选中的 run 详情
const selectedRun = ref<Run | null>(null)
const runData = ref<RunData[]>([])
const runEvents = ref<RunEvent[]>([])
const loadingDetail = ref<boolean>(false)
const detailError = ref<string>('')

async function loadRuns(): Promise<void> {
  loadingRuns.value = true
  runsError.value = ''
  try {
    const res = await listRuns(props.projectId)
    runs.value = res.runs
  } catch (err) {
    if (err instanceof ApiError) {
      runsError.value = err.message
    } else {
      runsError.value = (err as Error).message
    }
  } finally {
    loadingRuns.value = false
  }
}

async function selectRun(run: Run): Promise<void> {
  selectedRun.value = run
  loadingDetail.value = true
  detailError.value = ''
  
  try {
    const [dataRes, eventsRes] = await Promise.all([
      getRunData(props.projectId, run.id),
      listRunEvents(props.projectId, run.id),
    ])
    // getRunData 返回 RunData | RunData[]，统一转为数组
    const data = dataRes.data
    runData.value = Array.isArray(data) ? data : (data ? [data] : [])
    runEvents.value = eventsRes.events ?? []
  } catch (err) {
    if (err instanceof ApiError) {
      detailError.value = err.message
    } else {
      detailError.value = (err as Error).message
    }
  } finally {
    loadingDetail.value = false
  }
}

function formatStatus(status: string): string {
  const map: Record<string, string> = {
    active: '进行中',
    completed: '已完成',
    abandoned: '已放弃',
    error: '错误',
  }
  return map[status] || status
}

function formatDate(iso: string | null): string {
  if (!iso) return '-'
  try {
    return new Date(iso).toLocaleString('zh-CN', { hour12: false })
  } catch {
    return iso
  }
}

onMounted(loadRuns)

watch(() => props.projectId, loadRuns)
</script>

<template>
  <div class="data-tab">
    <Card padding="lg">
      <h3 class="pane-title">收集的数据</h3>
      <p class="pane-desc">查看项目下所有实验运行记录和被试数据。</p>

      <!-- runs 列表 -->
      <div v-if="loadingRuns" class="loading">
        <Spinner size="sm" label="加载中…" />
      </div>
      
      <div v-else-if="runsError" class="error">{{ runsError }}</div>
      
      <EmptyState
        v-else-if="runs.length === 0"
        icon="📊"
        title="暂无数据"
        description="当被试完成实验后，运行记录会显示在这里。"
      />
      
      <div v-else class="runs-table-wrap">
        <table class="runs-table">
          <thead>
            <tr>
              <th>状态</th>
              <th>开始时间</th>
              <th>结束时间</th>
              <th>耗时</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="run in runs"
              :key="run.id"
              :class="{ 'selected': selectedRun?.id === run.id }"
              @click="selectRun(run)"
            >
              <td>
                <span :class="['status-badge', run.status]">{{ formatStatus(run.status) }}</span>
              </td>
              <td>{{ formatDate(run.started_at) }}</td>
              <td>{{ formatDate(run.ended_at) }}</td>
              <td>{{ run.ended_at ? Math.round((new Date(run.ended_at).getTime() - new Date(run.started_at).getTime()) / 1000) + 's' : '-' }}</td>
              <td>
                <button class="btn-link" @click.stop="selectRun(run)">查看详情</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </Card>

    <!-- run 详情 -->
    <Card v-if="selectedRun" padding="lg" class="detail-card">
      <div class="detail-header">
        <h3 class="pane-title">运行详情</h3>
        <button class="btn-close" @click="selectedRun = null">✕</button>
      </div>
      
      <div v-if="loadingDetail" class="loading">
        <Spinner size="sm" label="加载详情…" />
      </div>
      
      <div v-else-if="detailError" class="error">{{ detailError }}</div>
      
      <template v-else>
        <!-- run 基本信息 -->
        <div class="detail-info">
          <div><strong>Run ID:</strong> <code>{{ selectedRun.id }}</code></div>
          <div><strong>状态:</strong> <span :class="['status-badge', selectedRun.status]">{{ formatStatus(selectedRun.status) }}</span></div>
          <div><strong>开始:</strong> {{ formatDate(selectedRun.started_at) }}</div>
          <div><strong>结束:</strong> {{ formatDate(selectedRun.ended_at) }}</div>
        </div>

        <!-- run_data -->
        <div class="detail-section">
          <h4>数据 ({{ runData.length }} 条)</h4>
          <div v-if="runData.length === 0" class="empty-text">暂无数据</div>
          <table v-else class="data-table">
            <thead>
              <tr>
                <th>Key</th>
                <th>Value</th>
                <th>时间</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="d in runData" :key="d.id">
                <td><code>{{ d.key }}</code></td>
                <td class="value-cell">{{ typeof d.value === 'object' ? JSON.stringify(d.value) : d.value }}</td>
                <td>{{ formatDate(d.recorded_at) }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- run_events -->
        <div class="detail-section">
          <h4>事件 ({{ runEvents.length }} 条)</h4>
          <div v-if="runEvents.length === 0" class="empty-text">暂无事件</div>
          <div v-else class="events-list">
            <div v-for="e in runEvents" :key="e.id" class="event-item">
              <span class="event-kind">{{ e.kind }}</span>
              <span class="event-time">{{ formatDate(e.ts) }}</span>
              <span class="event-seq">#{{ e.seq }}</span>
            </div>
          </div>
        </div>
      </template>
    </Card>
  </div>
</template>

<style scoped>
.data-tab {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.pane-title {
  margin: 0 0 0.5rem;
  font-size: 1.1rem;
  font-weight: 600;
}

.pane-desc {
  color: #64748b;
  font-size: 0.9rem;
  margin: 0 0 1rem;
}

.loading {
  display: flex;
  justify-content: center;
  padding: 2rem;
}

.error {
  color: #dc2626;
  padding: 1rem;
  background: #fef2f2;
  border-radius: 6px;
}

.runs-table-wrap {
  overflow-x: auto;
}

.runs-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.9rem;
}

.runs-table th,
.runs-table td {
  padding: 0.75rem;
  text-align: left;
  border-bottom: 1px solid #e5e7eb;
}

.runs-table th {
  background: #f8fafc;
  font-weight: 600;
  color: #475569;
}

.runs-table tr {
  cursor: pointer;
  transition: background 0.12s;
}

.runs-table tr:hover {
  background: #f1f5f9;
}

.runs-table tr.selected {
  background: #eff6ff;
}

.status-badge {
  display: inline-block;
  padding: 0.2rem 0.5rem;
  border-radius: 4px;
  font-size: 0.8rem;
  font-weight: 500;
}

.status-badge.active {
  background: #dcfce7;
  color: #166534;
}

.status-badge.completed {
  background: #dbeafe;
  color: #1e40af;
}

.status-badge.abandoned {
  background: #fef3c7;
  color: #92400e;
}

.status-badge.error {
  background: #fee2e2;
  color: #991b1b;
}

.btn-link {
  background: none;
  border: none;
  color: #2563eb;
  cursor: pointer;
  padding: 0;
  font-size: 0.9rem;
}

.btn-link:hover {
  text-decoration: underline;
}

.detail-card {
  position: relative;
}

.detail-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.btn-close {
  background: none;
  border: none;
  font-size: 1.2rem;
  cursor: pointer;
  color: #64748b;
}

.detail-info {
  display: grid;
  gap: 0.5rem;
  margin-bottom: 1.5rem;
  font-size: 0.9rem;
}

.detail-section {
  margin-top: 1.5rem;
}

.detail-section h4 {
  margin: 0 0 0.75rem;
  font-size: 1rem;
  font-weight: 600;
  color: #334155;
}

.empty-text {
  color: #94a3b8;
  font-size: 0.9rem;
}

.data-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.85rem;
}

.data-table th,
.data-table td {
  padding: 0.5rem;
  text-align: left;
  border-bottom: 1px solid #e5e7eb;
}

.data-table th {
  background: #f8fafc;
  font-weight: 600;
}

.value-cell {
  max-width: 300px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: monospace;
  font-size: 0.8rem;
}

.events-list {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.event-item {
  display: flex;
  gap: 1rem;
  align-items: center;
  padding: 0.5rem;
  background: #f8fafc;
  border-radius: 4px;
  font-size: 0.85rem;
}

.event-kind {
  font-weight: 500;
  color: #334155;
}

.event-time {
  color: #64748b;
  font-size: 0.8rem;
}

.event-seq {
  color: #94a3b8;
  font-size: 0.8rem;
}
</style>
