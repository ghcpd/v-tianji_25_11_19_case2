import { EventEmitter } from 'events';

export type User = {
  id: number;
  name: string;
  email: string;
  isActive: boolean;
};

export type TaskStatus = 'Todo' | 'InProgress' | 'Done';

export type Task = {
  id: number;
  userId: number;
  title: string;
  status: TaskStatus;
  priority: number; // 0..5
  dependencies: number[]; // ids
  subTasks: Task[];
  delay?: number; // ticks before it can be executed
  _waitingTicks?: number; // internal
};

export class TaskManagerEnhanced extends EventEmitter {
  private tasks: Map<number, Task> = new Map();
  // reverse dependency graph: for a task id, list of tasks that depend on it
  private dependents: Map<number, Set<number>> = new Map();
  // remaining dependency count cache, to avoid repeated iterations over dependency arrays
  private remainingDeps: Map<number, number> = new Map();

  addTask(task: Task): void {
    if (this.tasks.has(task.id)) return;
    const t = { ...task, dependencies: task.dependencies.slice(), subTasks: (task.subTasks || []).slice(), _waitingTicks: 0 };
    this.tasks.set(t.id, t);
    // build dependents map and remaining count
    this.remainingDeps.set(t.id, t.dependencies.length);
    t.dependencies.forEach(dep => {
      if (!this.dependents.has(dep)) this.dependents.set(dep, new Set());
      this.dependents.get(dep)!.add(t.id);
    });
    this.emit('taskAdded', t);
  }

  getTask(taskId: number): Task | undefined {
    return this.tasks.get(taskId);
  }

  batchAddTasks(tasks: Task[]): void {
    // add multiple tasks while preparing dependency maps efficiently
    tasks.forEach(t => this.addTask(t));
  }

  private canStart(task: Task): boolean {
    // use remainingDeps cache
    return this.remainingDeps.get(task.id) === 0;
  }

  // set status in a transactional way with validation checks
  batchUpdateStatuses(updates: { taskId: number; status: TaskStatus }[]): void {
    // validation: all InProgress must have remainingDeps === 0
    for (const u of updates) {
      const t = this.tasks.get(u.taskId);
      if (!t) throw new Error(`Task ${u.taskId} not found`);
      if (u.status === 'InProgress' && !this.canStart(t)) {
        throw new Error(`Task ${t.id} cannot start due to unresolved dependencies`);
      }
    }

    // apply updates
    updates.forEach(u => this.setTaskStatus(u.taskId, u.status, true));
  }

  setTaskStatus(taskId: number, status: TaskStatus, silent = false): void {
    const task = this.tasks.get(taskId);
    if (!task) return;
    if (status === 'InProgress' && !this.canStart(task)) return;
    const prev = task.status;
    task.status = status;
    if (!silent) this.emit('taskStatusChanged', { taskId, prev, next: status });
    if (status === 'Done') {
      // notify dependents: decrement remainingDeps and start those with zero
      const deps = this.dependents.get(taskId);
      if (deps) {
        deps.forEach(depId => {
          const depTask = this.tasks.get(depId)!;
          const rem = (this.remainingDeps.get(depId) ?? 0) - 1;
          this.remainingDeps.set(depId, rem);
          if (rem <= 0) {
            // auto start
            this.setTaskStatus(depId, 'InProgress');
          }
        });
      }
    }
    // subtask auto-starts are based on their dependencies; we updated remainingDeps globally
    // If parent tasks exist, we ensure subtask remains consistent
  }

  getPendingTasks(): Task[] {
    return Array.from(this.tasks.values()).filter(t => t.status !== 'Done');
  }

  getHighPriorityTasks(minPriority: number = 3): Task[] {
    return Array.from(this.tasks.values()).filter(t => t.priority >= minPriority && t.status !== 'Done');
  }

  assignTask(taskId: number, userId: number): void {
    const task = this.tasks.get(taskId);
    if (task) {
      task.userId = userId;
      this.emit('taskAssigned', { taskId, userId });
    }
  }

  getTasksByUser(userId: number): Task[] {
    return Array.from(this.tasks.values()).filter(t => t.userId === userId);
  }

  addSubTask(parentId: number, subTask: Task): void {
    const parent = this.tasks.get(parentId);
    if (!parent) return;
    // attach
    parent.subTasks.push(subTask);
    // subtask depends on parent
    subTask.dependencies.push(parentId);
    this.addTask(subTask);
  }

  // dynamic priority boost for tasks that have been waiting too long
  private boostWaitingTasks(threshold: number = 3, boostAmount: number = 1) {
    this.tasks.forEach(t => {
      if (t.status === 'Todo') {
        t._waitingTicks = (t._waitingTicks ?? 0) + 1;
        if (t._waitingTicks >= threshold) {
          t.priority = Math.min(5, t.priority + boostAmount);
          t._waitingTicks = 0;
        }
      }
    });
  }

  async simulateConcurrentProgress(concurrency: number = 3, interval: number = 300, steps: number = 20, dynamicPriorityBoost = true): Promise<void> {
    for (let step = 0; step < steps; step++) {
      await new Promise(res => setTimeout(res, interval));
      if (dynamicPriorityBoost) this.boostWaitingTasks();
      // choose tasks by priority then by smallest remainingDeps (to unblock more quickly)
      const pending = this.getPendingTasks().sort((a, b) => {
        if (b.priority !== a.priority) return b.priority - a.priority;
        return (this.remainingDeps.get(a.id) ?? 0) - (this.remainingDeps.get(b.id) ?? 0);
      });
      if (pending.length === 0) break;
      const tasksToRun = pending.slice(0, concurrency);
      tasksToRun.forEach(t => {
        if (t.delay && t.delay > 0) {
          t.delay!--;
        } else {
          this.setTaskStatus(t.id, 'Done');
        }
      });
    }
  }

  // find critical path length using DFS + memo
  getCriticalPathLength(taskId: number): number {
    const memo = new Map<number, number>();
    const dfs = (id: number): number => {
      if (memo.has(id)) return memo.get(id)!;
      const t = this.tasks.get(id);
      if (!t) return 0;
      let maxChild = 0;
      t.subTasks.forEach(st => {
        maxChild = Math.max(maxChild, 1 + dfs(st.id));
      });
      memo.set(id, maxChild);
      return maxChild;
    };
    return dfs(taskId);
  }

  // get a summary for reporting
  getProgressSummary(): { total: number; done: number; pending: number; highPriorityPending: number; perUser: Map<number, { total: number; done: number; pending: number }> } {
    const total = this.tasks.size;
    const done = Array.from(this.tasks.values()).filter(t => t.status === 'Done').length;
    const pending = total - done;
    const highPriorityPending = this.getHighPriorityTasks().length;
    const perUser = new Map<number, { total: number; done: number; pending: number }>();
    this.tasks.forEach(t => {
      const p = perUser.get(t.userId) ?? { total: 0, done: 0, pending: 0 };
      p.total++;
      if (t.status === 'Done') p.done++;
      else p.pending++;
      perUser.set(t.userId, p);
    });
    return { total, done, pending, highPriorityPending, perUser };
  }
}

export class DashboardEnhanced extends EventEmitter {
  private users: Map<number, User> = new Map();
  taskManager = new TaskManagerEnhanced();
  private heavyCache: Map<number, number> = new Map();

  constructor() {
    super();
    // proxy events
    this.taskManager.on('taskAdded', (t) => this.emit('taskAdded', t));
    this.taskManager.on('taskStatusChanged', (s) => this.emit('taskStatusChanged', s));
    this.taskManager.on('taskAssigned', (a) => this.emit('taskAssigned', a));
  }

  async fetchUsers(): Promise<void> {
    const res = await fetch('https://jsonplaceholder.typicode.com/users');
    const data: User[] = await res.json() as User[];
    data.forEach(u => this.users.set(u.id, { ...u }));
  }

  async fetchTasks(): Promise<void> {
    const res = await fetch('https://jsonplaceholder.typicode.com/todos');
    const data: any[] = await res.json() as any[];
    data.forEach(t => {
      this.taskManager.addTask({
        id: t.id,
        userId: t.userId,
        title: t.title,
        status: t.completed ? 'Done' : 'Todo',
        priority: Math.floor(Math.random() * 5),
        dependencies: [],
        subTasks: [],
        delay: 0,
      });
    });
  }

  getActiveUsers(): User[] {
    return Array.from(this.users.values()).filter(u => u.isActive);
  }

  printReport(): void {
    const summary = this.taskManager.getProgressSummary();
    this.users.forEach(u => {
      const udata = summary.perUser.get(u.id) ?? { total: 0, done: 0, pending: 0 };
      console.log(`${u.name} (${u.email}) - Done ${udata.done}/${udata.total} Pending ${udata.pending}`);
    });
  }

  heavyComputation(n: number = 5_000_000): number {
    if (this.heavyCache.has(n)) return this.heavyCache.get(n)!;
    // to keep correctness while improving perf, compute in blocks to reduce loop overhead
    const block = 10000;
    let sum = 0;
    for (let i = 0; i < n; i += block) {
      const end = Math.min(n, i + block);
      for (let j = i; j < end; j++) sum += Math.sqrt(j);
    }
    this.heavyCache.set(n, sum);
    return sum;
  }

  generateReport(): any {
    const summary = this.taskManager.getProgressSummary();
    const criticalPaths: { [key: number]: number } = {};
    this.taskManager.getPendingTasks().forEach(t => {
      criticalPaths[t.id] = this.taskManager.getCriticalPathLength(t.id);
    });
    return { summary, criticalPaths };
  }
}
