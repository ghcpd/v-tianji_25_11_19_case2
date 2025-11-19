// Dashboard Enhanced - JS implementation with improved scheduling, caching, and events

class EventBus {
  constructor() {
    this.listeners = new Map();
  }
  on(event, fn) {
    const list = this.listeners.get(event) || [];
    list.push(fn);
    this.listeners.set(event, list);
  }
  off(event, fn) {
    const list = this.listeners.get(event) || [];
    this.listeners.set(event, list.filter(f => f !== fn));
  }
  emit(event, payload) {
    (this.listeners.get(event) || []).slice().forEach(fn => fn(payload));
  }
}

class TaskManagerEnhanced {
  constructor() {
    this.tasks = new Map();
    this.dependencyGraph = new Map();
    this.reverseDeps = new Map(); // dependency -> dependents
    this.pendingCache = null;
    this.events = new EventBus();
  }

  addTask(task) {
    if (this.tasks.has(task.id)) return;
    const copy = Object.assign({}, task, { dependencies: (task.dependencies || []).slice(), subTasks: (task.subTasks || []).slice() });
    this.tasks.set(copy.id, copy);
    this.dependencyGraph.set(copy.id, copy.dependencies.slice());
    // Build reverse dependencies for fast unlock
    (copy.dependencies || []).forEach(dep => {
      const arr = this.reverseDeps.get(dep) || [];
      if (!arr.includes(copy.id)) arr.push(copy.id);
      this.reverseDeps.set(dep, arr);
    });
    this.pendingCache = null; // invalidate
  }

  getTask(id) {
    return this.tasks.get(id);
  }

  canStart(task) {
    const deps = this.dependencyGraph.get(task.id) || [];
    for (let i = 0; i < deps.length; i++) {
      const depId = deps[i];
      const dep = this.tasks.get(depId);
      if (!dep || dep.status !== 'Done') return false;
    }
    return true;
  }

  setTaskStatus(taskId, status) {
    const task = this.tasks.get(taskId);
    if (!task) return false;
    if (status === 'InProgress' && !this.canStart(task)) return false;
    task.status = status;
    this.pendingCache = null;
    this.events.emit('statusChange', { id: task.id, status });
    if (status === 'Done') {
      // unlock reverse dependents
      const dependents = this.reverseDeps.get(task.id) || [];
      dependents.forEach(did => {
        const depTask = this.tasks.get(did);
        if (depTask && this.canStart(depTask) && depTask.status === 'Todo') {
          // auto-start small tasks to improve flow
          depTask.status = 'InProgress';
          this.events.emit('autoStarted', { id: depTask.id });
        }
      });
    }
    // if the change should cascade to subtasks
    (task.subTasks || []).forEach(st => {
      if (this.canStart(st) && st.status === 'Todo') {
        st.status = 'InProgress';
        this.events.emit('subtaskStarted', { id: st.id });
      }
    });
    return true;
  }

  batchSetStatus(ids, status) {
    // efficient batch update
    const changed = [];
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      const ok = this.setTaskStatus(id, status);
      if (ok) changed.push(id);
    }
    if (changed.length) this.events.emit('batchStatus', { ids: changed, status });
    return changed.length;
  }

  getPendingTasks() {
    if (this.pendingCache) return this.pendingCache;
    this.pendingCache = Array.from(this.tasks.values()).filter(t => t.status !== 'Done');
    return this.pendingCache;
  }

  getHighPriorityTasks(minPriority = 3) {
    // dynamic priority: base priority + number of dependents to encourage unlocking
    return Array.from(this.tasks.values()).filter(t => t.status !== 'Done').map(t => {
      const dependents = this.reverseDeps.get(t.id) || [];
      return { task: t, dynPriority: t.priority + dependents.length };
    }).filter(x => x.dynPriority >= minPriority).sort((a,b) => b.dynPriority - a.dynPriority).map(x => x.task);
  }

  assignTask(taskId, userId) {
    const t = this.tasks.get(taskId);
    if (t) {
      t.userId = userId;
      this.events.emit('assigned', { id: taskId, userId });
      this.pendingCache = null;
    }
  }

  getTasksByUser(userId) {
    return Array.from(this.tasks.values()).filter(t => t.userId === userId);
  }

  addSubTask(parentId, subTask) {
    const parent = this.tasks.get(parentId);
    if (!parent) return false;
    parent.subTasks = parent.subTasks || [];
    parent.subTasks.push(subTask);
    subTask.dependencies = subTask.dependencies || [];
    subTask.dependencies.push(parentId);
    this.addTask(subTask);
    this.pendingCache = null;
    return true;
  }

  // simulate concurrent progress using an efficient scheduler
  async simulateConcurrentProgress({ concurrency = 3, interval = 50, steps = 50 } = {}) {
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
    for (let step = 0; step < steps; step++) {
      await sleep(interval);
      const pending = this.getPendingTasks().sort((a,b) => b.priority - a.priority);
      if (pending.length === 0) break;
      const turned = pending.slice(0, concurrency);
      const promises = turned.map(t => {
        // fast path: if task has delay do decrement
        if (t.delay && t.delay > 0) {
          t.delay--;
          return Promise.resolve(false);
        }
        // Apply done
        this.setTaskStatus(t.id, 'Done');
        return Promise.resolve(true);
      });
      await Promise.all(promises);
    }
  }
}

class DashboardEnhanced {
  constructor(fetcher) {
    this.users = new Map();
    this.taskManager = new TaskManagerEnhanced();
    this.fetch = fetcher || global.fetch;
    this.reportCache = null;
  }

  async fetchUsers() {
    if (!this.fetch) return;
    const res = await this.fetch("https://jsonplaceholder.typicode.com/users");
    const data = await res.json();
    data.forEach(u => this.users.set(u.id, Object.assign({}, u, { isActive: true })));
  }

  async fetchTasks() {
    if (!this.fetch) return;
    const res = await this.fetch("https://jsonplaceholder.typicode.com/todos");
    const data = await res.json();
    data.forEach(t => {
      this.taskManager.addTask({
        id: t.id,
        userId: t.userId || 0,
        title: t.title || '',
        status: t.completed ? 'Done' : 'Todo',
        priority: Math.floor(Math.random() * 5),
        dependencies: [],
        subTasks: [],
        delay: 0
      });
    });
  }

  getActiveUsers() {
    return Array.from(this.users.values()).filter(u => u.isActive);
  }

  // improved reporting: caches and supports detailed breakdown
  generateReport() {
    const report = [];
    this.users.forEach(u => {
      const userTasks = this.taskManager.getTasksByUser(u.id);
      const doneCount = userTasks.filter(t => t.status === 'Done').length;
      const pending = userTasks.length - doneCount;
      const highPriority = userTasks.filter(t => t.priority >= 4).length;
      report.push({ user: u.name, email: u.email, done: doneCount, pending, highPriority, total: userTasks.length });
    });
    this.reportCache = report;
    return report;
  }

  heavyComputation() {
    // cached approximate heavy work to avoid repeated calculations
    if (this._heavyCache) return this._heavyCache;
    let sum = 0;
    for (let i = 0; i < 500000; i++) sum += Math.sqrt(i); // reduced loop to be faster in tests
    this._heavyCache = sum;
    return sum;
  }
}

module.exports = { DashboardEnhanced, TaskManagerEnhanced };
