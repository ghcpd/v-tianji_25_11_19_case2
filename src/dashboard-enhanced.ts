import { EventEmitter } from 'events';

// Types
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
  priority: number; // 0..n, higher is more urgent
  dependencies: number[];
  subTasks: Task[];
  delay?: number; // ticks to completion once started
};

// Event typings
export type TaskEvents = {
  statusChanged: (task: Task, prev: TaskStatus) => void;
  unlocked: (task: Task) => void;
  taskAdded: (task: Task) => void;
};

// Utility: simple max-heap priority queue
class MaxHeap<T> {
  private data: T[] = [];
  constructor(private score: (v: T) => number) {}

  push(val: T) {
    this.data.push(val);
    this.bubbleUp(this.data.length - 1);
  }

  pop(): T | undefined {
    if (this.data.length === 0) return undefined;
    const top = this.data[0];
    const end = this.data.pop()!;
    if (this.data.length > 0) {
      this.data[0] = end;
      this.sinkDown(0);
    }
    return top;
  }

  size(): number {
    return this.data.length;
  }

  private bubbleUp(n: number) {
    const element = this.data[n];
    const score = this.score(element);
    while (n > 0) {
      const parentN = Math.floor((n + 1) / 2) - 1;
      const parent = this.data[parentN];
      if (score <= this.score(parent)) break;
      this.data[parentN] = element;
      this.data[n] = parent;
      n = parentN;
    }
  }

  private sinkDown(n: number) {
    const length = this.data.length;
    const element = this.data[n];
    const elemScore = this.score(element);
    while (true) {
      const rChild = (n + 1) * 2;
      const lChild = rChild - 1;
      let swap: number | null = null;
      if (lChild < length) {
        const left = this.data[lChild];
        const leftScore = this.score(left);
        if (leftScore > elemScore) swap = lChild;
      }
      if (rChild < length) {
        const right = this.data[rChild];
        const rightScore = this.score(right);
        if ((swap === null && rightScore > elemScore) || (swap !== null && rightScore > this.score(this.data[swap]))) {
          swap = rChild;
        }
      }
      if (swap === null) break;
      this.data[n] = this.data[swap];
      this.data[swap] = element;
      n = swap;
    }
  }
}

// Helpers
const defaultSleep = (ms: number) => new Promise<void>(res => setTimeout(res, ms));

type SleepFn = (ms: number) => Promise<void>;

export interface SimulateOptions {
  concurrency?: number;
  interval?: number;
  steps?: number;
  sleepFn?: SleepFn;
  dynamicPriority?: boolean;
  autoStartUnlocked?: boolean;
}

export interface SetStatusOptions {
  force?: boolean;
  allowDirectDone?: boolean;
  autoStartUnlocked?: boolean;
}

export class TaskManagerEnhanced {
  private tasks = new Map<number, Task>();
  private dependents = new Map<number, Set<number>>();
  private unresolvedDepsCount = new Map<number, number>();
  private tasksByUser = new Map<number, Set<number>>();
  private emitter = new EventEmitter();
  private waitAges = new Map<number, number>();

  on<K extends keyof TaskEvents>(event: K, listener: TaskEvents[K]): void {
    this.emitter.on(event, listener as any);
  }
  off<K extends keyof TaskEvents>(event: K, listener: TaskEvents[K]): void {
    this.emitter.off(event, listener as any);
  }

  private emit<K extends keyof TaskEvents>(event: K, ...args: Parameters<TaskEvents[K]>) {
    this.emitter.emit(event, ...args);
  }

  addTask(task: Task): void {
    if (this.tasks.has(task.id)) return;
    this.tasks.set(task.id, { ...task, dependencies: [...task.dependencies], subTasks: [...task.subTasks] });
    this.unresolvedDepsCount.set(task.id, this.countUnresolvedDeps(task.dependencies));
    // index dependents
    task.dependencies.forEach(depId => {
      if (!this.dependents.has(depId)) this.dependents.set(depId, new Set());
      this.dependents.get(depId)!.add(task.id);
    });
    // index user
    this.indexUser(task.userId, task.id);
    this.emit('taskAdded', this.tasks.get(task.id)!);
  }

  batchAddTasks(tasks: Task[]): void {
    tasks.forEach(t => this.addTask(t));
  }

  private indexUser(userId: number, taskId: number) {
    if (!this.tasksByUser.has(userId)) this.tasksByUser.set(userId, new Set());
    this.tasksByUser.get(userId)!.add(taskId);
  }

  private deindexUser(userId: number, taskId: number) {
    const set = this.tasksByUser.get(userId);
    if (set) set.delete(taskId);
  }

  private countUnresolvedDeps(deps: number[]): number {
    let count = 0;
    for (const depId of deps) {
      const dep = this.tasks.get(depId);
      if (!dep || dep.status !== 'Done') count++;
    }
    return count;
  }

  canStart(taskOrId: Task | number): boolean {
    const task = typeof taskOrId === 'number' ? this.tasks.get(taskOrId) : taskOrId;
    if (!task) return false;
    return (this.unresolvedDepsCount.get(task.id) ?? 0) === 0;
  }

  setTaskStatus(taskId: number, status: TaskStatus, options: SetStatusOptions = {}): void {
    const task = this.tasks.get(taskId);
    if (!task) return;
    const prev = task.status;
    if (prev === status) return; // no-op

    const allowDirectDone = options.allowDirectDone ?? true;
    const valid = this.isValidTransition(prev, status, allowDirectDone, options.force);
    if (!valid) return;
    if (status === 'InProgress' && !this.canStart(task) && !options.force) return;

    task.status = status;
    this.emit('statusChanged', task, prev);

    if (status === 'Done') {
      // unlock dependents
      const deps = this.dependents.get(taskId);
      if (deps) {
        deps.forEach(depTaskId => {
          const cnt = (this.unresolvedDepsCount.get(depTaskId) ?? 0) - 1;
          this.unresolvedDepsCount.set(depTaskId, Math.max(0, cnt));
          if (cnt <= 0) {
            const depTask = this.tasks.get(depTaskId);
            if (depTask) {
              this.emit('unlocked', depTask);
              if (options.autoStartUnlocked ?? true) {
                if (depTask.status === 'Todo') this.setTaskStatus(depTask.id, 'InProgress', { ...options, allowDirectDone, autoStartUnlocked: true });
              }
            }
          }
        });
      }
    }
  }

  private isValidTransition(prev: TaskStatus, next: TaskStatus, allowDirectDone: boolean, force?: boolean): boolean {
    if (force) return true;
    if (prev === 'Todo' && next === 'InProgress') return true;
    if (prev === 'InProgress' && next === 'Done') return true;
    if (prev === 'Todo' && next === 'Done' && allowDirectDone) return true;
    return false;
  }

  getPendingTasks(): Task[] {
    return Array.from(this.tasks.values()).filter(t => t.status !== 'Done');
  }

  getReadyTasks(): Task[] {
    return Array.from(this.tasks.values()).filter(t => t.status === 'Todo' && this.canStart(t));
  }

  private getRunnableTasks(): Task[] {
    // tasks that are ready or already in progress
    return Array.from(this.tasks.values()).filter(t => t.status !== 'Done' && this.canStart(t));
  }

  getInProgressTasks(): Task[] {
    return Array.from(this.tasks.values()).filter(t => t.status === 'InProgress');
  }

  getHighPriorityTasks(minPriority = 3): Task[] {
    return Array.from(this.tasks.values()).filter(t => t.priority >= minPriority && t.status !== 'Done');
  }

  assignTask(taskId: number, userId: number): void {
    const task = this.tasks.get(taskId);
    if (!task) return;
    this.deindexUser(task.userId, taskId);
    task.userId = userId;
    this.indexUser(userId, taskId);
  }

  batchAssign(assignments: Array<{ taskId: number; userId: number }>): void {
    assignments.forEach(({ taskId, userId }) => this.assignTask(taskId, userId));
  }

  getTasksByUser(userId: number): Task[] {
    const ids = this.tasksByUser.get(userId);
    if (!ids) return [];
    return Array.from(ids).map(id => this.tasks.get(id)!).filter(Boolean);
  }

  addSubTask(parentId: number, subTask: Task): void {
    const parent = this.tasks.get(parentId);
    if (!parent) return;
    if (!subTask.dependencies.includes(parentId)) subTask.dependencies = [...subTask.dependencies, parentId];
    parent.subTasks.push(subTask);
    this.addTask(subTask);
  }

  resolveDependencies(): number[] {
    // Topological sort (Kahn) to validate DAG and return ordering
    const indegree = new Map<number, number>();
    this.tasks.forEach((t, id) => indegree.set(id, this.unresolvedDepsCount.get(id) ?? this.countUnresolvedDeps(t.dependencies)));
    const queue: number[] = [];
    indegree.forEach((deg, id) => { if (deg === 0) queue.push(id); });
    const order: number[] = [];
    while (queue.length > 0) {
      const id = queue.shift()!;
      order.push(id);
      const deps = this.dependents.get(id);
      if (!deps) continue;
      deps.forEach(depId => {
        const d = (indegree.get(depId) ?? 0) - 1;
        indegree.set(depId, d);
        if (d === 0) queue.push(depId);
      });
    }
    if (order.length !== this.tasks.size) {
      throw new Error('Cycle detected in dependency graph');
    }
    return order;
  }

  async simulateConcurrentProgress(options: SimulateOptions = {}): Promise<void> {
    const {
      concurrency = 3,
      interval = 300,
      steps = 20,
      sleepFn = defaultSleep,
      dynamicPriority = true,
      autoStartUnlocked = true,
    } = options;

    for (let step = 0; step < steps; step++) {
      await sleepFn(interval);
      const runnable = this.getRunnableTasks();
      if (runnable.length === 0) break;

      // compute wait ages for dynamic priority
      if (dynamicPriority) {
        runnable.forEach(t => this.waitAges.set(t.id, (this.waitAges.get(t.id) ?? 0) + 1));
      }

      const heap = new MaxHeap<Task>(t => this.computeEffectivePriority(t, dynamicPriority));
      runnable.forEach(t => heap.push(t));

      const tasksToRun: Task[] = [];
      for (let i = 0; i < concurrency && heap.size() > 0; i++) {
        const t = heap.pop()!;
        tasksToRun.push(t);
      }

      tasksToRun.forEach(t => {
        this.waitAges.delete(t.id);
        if (t.status === 'Todo') {
          this.setTaskStatus(t.id, 'InProgress', { autoStartUnlocked });
        }
        if (t.delay !== undefined && t.delay > 0) {
          t.delay!--;
        } else {
          this.setTaskStatus(t.id, 'Done', { allowDirectDone: true, autoStartUnlocked });
        }
      });
    }
  }

  private computeEffectivePriority(task: Task, dynamic: boolean): number {
    const ageBonus = dynamic ? this.waitAges.get(task.id) ?? 0 : 0;
    return task.priority + ageBonus;
  }
}

export interface Fetcher {
  (input: any, init?: any): Promise<any>;
}

async function ensureFetch(): Promise<Fetcher> {
  if (typeof fetch !== 'undefined') return fetch as any;
  const mod = await import('node-fetch');
  return (mod.default || mod) as any;
}

export class DashboardEnhanced {
  private users = new Map<number, User>();
  taskManager = new TaskManagerEnhanced();
  private heavyCache = new Map<string, number>();
  private heavyCalls: Record<string, number> = {};
  private fetchImpl?: Fetcher;

  constructor(fetchImpl?: Fetcher) {
    this.fetchImpl = fetchImpl;
  }

  async fetchUsers(): Promise<void> {
    const f = this.fetchImpl ?? await ensureFetch();
    const res = await f('https://jsonplaceholder.typicode.com/users');
    const data: User[] = await res.json();
    data.forEach(u => this.users.set(u.id, u));
  }

  async fetchTasks(): Promise<void> {
    const f = this.fetchImpl ?? await ensureFetch();
    const res = await f('https://jsonplaceholder.typicode.com/todos');
    const data: any[] = await res.json();
    const tasks: Task[] = data.map((t: any) => ({
      id: t.id,
      userId: t.userId,
      title: t.title,
      status: 'Todo',
      priority: Math.floor(Math.random() * 5),
      dependencies: [],
      subTasks: [],
      delay: undefined,
    }));
    this.taskManager.batchAddTasks(tasks);
  }

  getActiveUsers(): User[] {
    return Array.from(this.users.values()).filter(u => u.isActive);
  }

  generateReport(): string {
    const lines: string[] = [];
    this.users.forEach(u => {
      const userTasks = this.taskManager.getTasksByUser(u.id);
      const doneCount = userTasks.filter(t => t.status === 'Done').length;
      lines.push(`${u.name} (${u.email}) - Done ${doneCount}/${userTasks.length}`);
    });
    return lines.join('\n');
  }

  printReport(): void {
    console.log(this.generateReport());
  }

  summaryStats() {
    const stats: Record<string, any> = {
      byStatus: { Todo: 0, InProgress: 0, Done: 0 },
      byPriority: new Map<number, number>(),
    };
    this.taskManager.getPendingTasks().forEach(t => {
      stats.byStatus[t.status]++;
      stats.byPriority.set(t.priority, (stats.byPriority.get(t.priority) ?? 0) + 1);
    });
    return stats;
  }

  heavyComputation(key = 'default', iterations = 5_000_000): number {
    if (this.heavyCache.has(key)) return this.heavyCache.get(key)!;
    this.heavyCalls[key] = (this.heavyCalls[key] ?? 0) + 1;
    let sum = 0;
    for (let i = 0; i < iterations; i++) sum += Math.sqrt(i);
    this.heavyCache.set(key, sum);
    return sum;
  }

  heavyComputationCalls(key = 'default'): number {
    return this.heavyCalls[key] ?? 0;
  }
}

// Export default for convenience
export default {
  TaskManagerEnhanced,
  DashboardEnhanced,
};
