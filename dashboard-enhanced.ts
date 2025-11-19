/*
  Enhanced task management system building on the conceptual model from input.ts.
  Goals: functional upgrades, performance improvements, maintainability, and innovation.
*/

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
  priority: number;
  dependencies: number[];
  subTasks: Task[];
  delay?: number;
};

export type TaskInput = Omit<Task, 'subTasks'> & { subTasks?: TaskInput[] };

export type SimulationOptions = {
  concurrency?: number;
  interval?: number;
  steps?: number;
};

export type TaskEvents = {
  statusChanged: { taskId: number; previousStatus: TaskStatus; snapshot: EnhancedTask };
  taskReady: { taskId: number; snapshot: EnhancedTask };
};

type TaskEventListener<K extends keyof TaskEvents> = (payload: TaskEvents[K]) => void;

type ListenerMap = {
  [K in keyof TaskEvents]: Set<TaskEventListener<K>>;
};

class TaskEventBus {
  private listeners = new Map<keyof TaskEvents, Set<TaskEventListener<keyof TaskEvents>>>();

  on<K extends keyof TaskEvents>(event: K, listener: TaskEventListener<K>): () => void {
    const existing = this.listeners.get(event) as Set<TaskEventListener<K>> | undefined;
    const bucket = existing ?? new Set<TaskEventListener<K>>();
    bucket.add(listener);
    this.listeners.set(event, bucket as Set<TaskEventListener<keyof TaskEvents>>);
    return () => {
      bucket.delete(listener);
      if (bucket.size === 0) this.listeners.delete(event);
    };
  }

  emit<K extends keyof TaskEvents>(event: K, payload: TaskEvents[K]): void {
    const bucket = this.listeners.get(event) as Set<TaskEventListener<K>> | undefined;
    if (!bucket) return;
    for (const listener of Array.from(bucket)) {
      listener(payload);
    }
  }
}

interface TaskInternal {
  id: number;
  userId: number;
  title: string;
  status: TaskStatus;
  priority: number;
  dependencies: Set<number>;
  subTaskIds: Set<number>;
  parentIds: Set<number>;
  delay?: number;
  remainingDelay: number;
}

export type EnhancedTask = Task & {
  remainingDelay: number;
  dependents: number[];
  parentIds: number[];
};

export type PriorityContext = {
  task: EnhancedTask;
  dependents: number;
  dependenciesRemaining: number;
  isReady: boolean;
};

export type PriorityStrategy = (context: PriorityContext) => number;

export type TaskManagerOptions = {
  autoStartUnlocked?: boolean;
  priorityStrategy?: PriorityStrategy;
};

const defaultPriorityStrategy: PriorityStrategy = (ctx) => {
  const readyBoost = ctx.isReady ? 5 : 0;
  const delayPenalty = ctx.task.remainingDelay > 0 ? 1 : 0;
  const dependencyPenalty = ctx.dependenciesRemaining * 1.5;
  const dependentBonus = ctx.dependents * 0.5;
  const statusBoost = ctx.task.status === 'InProgress' ? 2 : 0;
  return ctx.task.priority * 2 + readyBoost + statusBoost + dependentBonus - delayPenalty - dependencyPenalty;
};

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

class SnapshotCache {
  private cache = new Map<number, EnhancedTask>();
  private readonly limit: number;

  constructor(limit: number) {
    this.limit = limit;
  }

  get(id: number): EnhancedTask | undefined {
    return this.cache.get(id);
  }

  set(id: number, value: EnhancedTask): void {
    if (this.cache.size >= this.limit) {
      const firstKey = this.cache.keys().next().value;
      if (firstKey !== undefined) this.cache.delete(firstKey);
    }
    this.cache.set(id, value);
  }

  clear(): void {
    this.cache.clear();
  }
}

export class TaskManager {
  private tasks = new Map<number, TaskInternal>();
  private dependents = new Map<number, Set<number>>();
  private readyTasks = new Set<number>();
  private readonly events = new TaskEventBus();
  private readonly priorityStrategy: PriorityStrategy;
  private readonly autoStartUnlocked: boolean;
  private readonly snapshots = new SnapshotCache(200);

  constructor(options: TaskManagerOptions = {}) {
    this.priorityStrategy = options.priorityStrategy ?? defaultPriorityStrategy;
    this.autoStartUnlocked = options.autoStartUnlocked ?? true;
  }

  addTask(task: TaskInput): void {
    this.addTaskInternal(task, new Set());
  }

  private addTaskInternal(task: TaskInput, parentChain: Set<number>): void {
    if (this.tasks.has(task.id)) {
      this.mergeTask(task, parentChain);
      return;
    }

    const dependencies = new Set(task.dependencies ?? []);
    for (const parentId of parentChain) dependencies.add(parentId);

    const internal: TaskInternal = {
      id: task.id,
      userId: task.userId,
      title: task.title,
      status: task.status ?? 'Todo',
      priority: task.priority ?? 0,
      dependencies,
      subTaskIds: new Set(),
      parentIds: new Set(parentChain),
      delay: task.delay,
      remainingDelay: task.delay ?? 0,
    };

    this.tasks.set(task.id, internal);
    this.snapshots.clear();

    for (const dep of dependencies) {
      this.registerDependent(dep, task.id);
    }

    if (task.subTasks?.length) {
      for (const sub of task.subTasks) {
        const chain = new Set(parentChain);
        chain.add(task.id);
        this.addTaskInternal({ ...sub, dependencies: [...new Set([...(sub.dependencies ?? []), task.id]) ] }, chain);
        internal.subTaskIds.add(sub.id);
      }
    }

    this.refreshReadiness(task.id);
  }

  private mergeTask(task: TaskInput, parentChain: Set<number>): void {
    const internal = this.tasks.get(task.id);
    if (!internal) return;

    if (task.title) internal.title = task.title;
    if (typeof task.priority === 'number') internal.priority = task.priority;
    if (typeof task.userId === 'number') internal.userId = task.userId;
    if (task.status && task.status !== internal.status) this.setTaskStatus(task.id, task.status);

    const existingDeps = new Set(internal.dependencies);
    for (const dep of task.dependencies ?? []) existingDeps.add(dep);
    for (const parentId of parentChain) existingDeps.add(parentId);
    internal.dependencies = existingDeps;

    if (typeof task.delay === 'number') {
      internal.delay = task.delay;
      if (internal.status !== 'Done') internal.remainingDelay = task.delay;
    }

    if (task.subTasks?.length) {
      for (const sub of task.subTasks) {
        const chain = new Set(parentChain);
        chain.add(task.id);
        this.addTaskInternal({ ...sub, dependencies: [...new Set([...(sub.dependencies ?? []), task.id]) ] }, chain);
        internal.subTaskIds.add(sub.id);
      }
    }

    this.snapshots.clear();
    this.refreshReadiness(task.id);
  }

  private registerDependent(dependencyId: number, taskId: number): void {
    const bucket = this.dependents.get(dependencyId) ?? new Set<number>();
    bucket.add(taskId);
    this.dependents.set(dependencyId, bucket);
  }

  private allDependenciesDone(task: TaskInternal): boolean {
    for (const depId of task.dependencies) {
      const dependency = this.tasks.get(depId);
      if (!dependency || dependency.status !== 'Done') return false;
    }
    return true;
  }

  private refreshReadiness(taskId: number): void {
    const task = this.tasks.get(taskId);
    if (!task) return;
    if (task.status === 'Done') {
      this.readyTasks.delete(taskId);
      return;
    }
    const wasReady = this.readyTasks.has(taskId);
    const isReady = this.allDependenciesDone(task);
    if (isReady) {
      this.readyTasks.add(taskId);
      if (!wasReady) this.events.emit('taskReady', { taskId, snapshot: this.snapshot(taskId) });
    } else {
      this.readyTasks.delete(taskId);
    }
  }

  private ensureCanTransition(current: TaskStatus, next: TaskStatus): void {
    const order: Record<TaskStatus, number> = { Todo: 0, InProgress: 1, Done: 2 };
    if (order[next] < order[current]) {
      throw new Error(`Invalid status transition from ${current} to ${next}`);
    }
  }

  setTaskStatus(taskId: number, status: TaskStatus): void {
    const task = this.tasks.get(taskId);
    if (!task) throw new Error(`Task ${taskId} not found`);
    if (task.status === status) return;

    this.ensureCanTransition(task.status, status);
    if (status === 'InProgress' && !this.allDependenciesDone(task)) {
      throw new Error(`Cannot start task ${taskId} until dependencies are done`);
    }

    const previousStatus = task.status;
    task.status = status;
    if (status === 'Done') task.remainingDelay = 0;

    this.snapshots.clear();
    this.refreshReadiness(taskId);

    const dependents = this.dependents.get(taskId);
    if (dependents) {
      for (const dependentId of dependents) {
        this.refreshReadiness(dependentId);
        if (this.autoStartUnlocked) {
          const dependent = this.tasks.get(dependentId);
          if (dependent && dependent.status === 'Todo' && this.allDependenciesDone(dependent)) {
            this.transitionWithoutRecursion(dependentId, 'InProgress');
          }
        }
      }
    }

    this.events.emit('statusChanged', { taskId, previousStatus, snapshot: this.snapshot(taskId) });
  }

  private transitionWithoutRecursion(taskId: number, status: TaskStatus): void {
    const task = this.tasks.get(taskId);
    if (!task) return;
    if (task.status === status) return;
    this.ensureCanTransition(task.status, status);
    if (status === 'InProgress' && !this.allDependenciesDone(task)) return;
    const previousStatus = task.status;
    task.status = status;
    this.snapshots.clear();
    this.refreshReadiness(taskId);
    this.events.emit('statusChanged', { taskId, previousStatus, snapshot: this.snapshot(taskId) });
  }

  batchUpdateStatus(taskIds: number[], status: TaskStatus): void {
    for (const id of taskIds) {
      this.setTaskStatus(id, status);
    }
  }

  assignTask(taskId: number, userId: number): void {
    const task = this.tasks.get(taskId);
    if (!task) throw new Error(`Task ${taskId} not found`);
    task.userId = userId;
    this.snapshots.clear();
  }

  addSubTask(parentId: number, subTask: TaskInput): void {
    const parent = this.tasks.get(parentId);
    if (!parent) throw new Error(`Parent task ${parentId} not found`);
    const enriched: TaskInput = {
      ...subTask,
      dependencies: [...new Set([...(subTask.dependencies ?? []), parentId])],
      status: subTask.status ?? 'Todo',
      priority: subTask.priority ?? parent.priority,
      userId: subTask.userId ?? parent.userId,
    };
    this.addTaskInternal(enriched, new Set([...parent.parentIds, parentId]));
    parent.subTaskIds.add(enriched.id);
    this.snapshots.clear();
  }

  getPendingTasks(): EnhancedTask[] {
    const result: EnhancedTask[] = [];
    for (const task of this.tasks.values()) {
      if (task.status !== 'Done') result.push(this.snapshot(task.id));
    }
    return result;
  }

  getHighPriorityTasks(minPriority = 3): EnhancedTask[] {
    const result: EnhancedTask[] = [];
    for (const task of this.tasks.values()) {
      if (task.status !== 'Done' && task.priority >= minPriority) result.push(this.snapshot(task.id));
    }
    return result.sort((a, b) => b.priority - a.priority);
  }

  getTasksByUser(userId: number): EnhancedTask[] {
    const result: EnhancedTask[] = [];
    for (const task of this.tasks.values()) {
      if (task.userId === userId) result.push(this.snapshot(task.id));
    }
    return result;
  }

  getTask(taskId: number): EnhancedTask {
    return this.snapshot(taskId);
  }

  private snapshot(taskId: number, visited: Set<number> = new Set()): EnhancedTask {
    const cached = this.snapshots.get(taskId);
    if (cached) return cached;
    const task = this.tasks.get(taskId);
    if (!task) throw new Error(`Task ${taskId} not found`);
    if (visited.has(taskId)) {
      throw new Error('Circular reference detected');
    }
    visited.add(taskId);
    const snapshot: EnhancedTask = {
      id: task.id,
      userId: task.userId,
      title: task.title,
      status: task.status,
      priority: task.priority,
      dependencies: [...task.dependencies],
      subTasks: [...task.subTaskIds].map((subId) => this.snapshot(subId, new Set(visited))),
      delay: task.delay,
      remainingDelay: task.remainingDelay,
      dependents: [...(this.dependents.get(task.id) ?? new Set())],
      parentIds: [...task.parentIds],
    };
    this.snapshots.set(task.id, snapshot);
    return snapshot;
  }

  on<K extends keyof TaskEvents>(event: K, listener: TaskEventListener<K>): () => void {
    return this.events.on(event, listener);
  }

  async simulateConcurrentProgress(options: SimulationOptions = {}): Promise<void> {
    const concurrency = Math.max(1, options.concurrency ?? 3);
    const interval = Math.max(0, options.interval ?? 50);
    const maxSteps = options.steps ?? Number.POSITIVE_INFINITY;
    let currentStep = 0;

    while (currentStep < maxSteps && this.hasWorkRemaining()) {
      const runnable = this.getRunnableTasks(concurrency);
      if (runnable.length === 0) {
        if (interval > 0) await wait(interval);
        currentStep++;
        continue;
      }

      await Promise.all(runnable.map((task) => this.progressTask(task.id)));
      if (interval > 0) await wait(interval);
      currentStep++;
    }
  }

  private hasWorkRemaining(): boolean {
    for (const task of this.tasks.values()) {
      if (task.status !== 'Done') return true;
    }
    return false;
  }

  private getRunnableTasks(limit: number): TaskInternal[] {
    const candidates = new Map<number, TaskInternal>();
    for (const id of this.readyTasks) {
      const task = this.tasks.get(id);
      if (task && task.status !== 'Done') candidates.set(id, task);
    }
    for (const task of this.tasks.values()) {
      if (task.status === 'InProgress') candidates.set(task.id, task);
    }
    const scored = Array.from(candidates.values()).map((task) => {
      const context: PriorityContext = {
        task: this.snapshot(task.id),
        dependents: (this.dependents.get(task.id) ?? new Set()).size,
        dependenciesRemaining: this.countIncompleteDependencies(task),
        isReady: this.readyTasks.has(task.id) || task.status === 'InProgress',
      };
      return { task, score: this.priorityStrategy(context) };
    });
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit).map((entry) => entry.task);
  }

  private countIncompleteDependencies(task: TaskInternal): number {
    let remaining = 0;
    for (const depId of task.dependencies) {
      const dep = this.tasks.get(depId);
      if (!dep || dep.status !== 'Done') remaining++;
    }
    return remaining;
  }

  private async progressTask(taskId: number): Promise<void> {
    const task = this.tasks.get(taskId);
    if (!task) return;
    if (task.status === 'Todo') {
      if (!this.allDependenciesDone(task)) return;
      this.transitionWithoutRecursion(taskId, 'InProgress');
    }
    if (task.remainingDelay > 0) {
      task.remainingDelay--;
      this.snapshots.clear();
      return;
    }
    this.setTaskStatus(taskId, 'Done');
  }

  autoResolveDependencies(): void {
    for (const task of this.tasks.values()) {
      if (task.status === 'Todo' && this.allDependenciesDone(task)) {
        this.transitionWithoutRecursion(task.id, 'InProgress');
      }
    }
  }
}

export type UserReport = {
  userId: number;
  userName: string;
  email: string;
  totalTasks: number;
  doneTasks: number;
  inProgressTasks: number;
  todoTasks: number;
  highPriorityBacklog: number;
};

export type FetchResponseLike = {
  json(): Promise<unknown>;
};

export type FetchLike = (url: string) => Promise<FetchResponseLike>;

export type DashboardOptions = {
  fetchImpl?: FetchLike;
};

const USERS_URL = 'https://jsonplaceholder.typicode.com/users';
const TASKS_URL = 'https://jsonplaceholder.typicode.com/todos';

class HeavyComputationCache {
  private cache = new Map<number, number>();
  private greatestComputed = 0;
  private greatestValue = 0;

  compute(limit: number): number {
    if (limit <= 0) return 0;
    if (this.cache.has(limit)) return this.cache.get(limit)!;

    let start = 1;
    let sum = 0;
    if (this.greatestComputed > 0 && this.greatestComputed < limit) {
      start = this.greatestComputed + 1;
      sum = this.greatestValue;
    }

    for (let i = start; i <= limit; i++) {
      sum += Math.sqrt(i);
    }

    this.greatestComputed = limit;
    this.greatestValue = sum;
    this.cache.set(limit, sum);
    return sum;
  }
}

export class Dashboard {
  readonly taskManager: TaskManager;
  private users = new Map<number, User>();
  private readonly fetcher?: FetchLike;
  private readonly heavyCache = new HeavyComputationCache();

  constructor(options: DashboardOptions = {}) {
    this.taskManager = new TaskManager();
    if (options.fetchImpl) {
      this.fetcher = options.fetchImpl;
    } else {
      const globalFetch = (globalThis as { fetch?: unknown }).fetch;
      if (typeof globalFetch === 'function') {
        this.fetcher = (globalFetch as FetchLike).bind(globalThis);
      }
    }
  }

  async fetchUsers(url: string = USERS_URL): Promise<void> {
    if (!this.fetcher) throw new Error('Fetch implementation not available');
    const res = await this.fetcher(url);
    const data = (await res.json()) as User[];
    this.setUsers(data);
  }

  async fetchTasks(url: string = TASKS_URL): Promise<void> {
    if (!this.fetcher) throw new Error('Fetch implementation not available');
    const res = await this.fetcher(url);
    const data = (await res.json()) as Array<Omit<Task, 'priority' | 'dependencies' | 'subTasks' | 'status'>>;
    data.forEach((item) => {
      this.taskManager.addTask({
        ...item,
        status: 'Todo',
        priority: Math.floor(Math.random() * 5),
        dependencies: [],
        subTasks: [],
      });
    });
  }

  setUsers(users: User[]): void {
    this.users.clear();
    users.forEach((user) => this.users.set(user.id, user));
  }

  loadTasks(tasks: TaskInput[]): void {
    tasks.forEach((task) => this.taskManager.addTask(task));
  }

  getActiveUsers(): User[] {
    return Array.from(this.users.values()).filter((user) => user.isActive);
  }

  generateUserReports(): UserReport[] {
    const reports: UserReport[] = [];
    for (const user of this.users.values()) {
      const tasks = this.taskManager.getTasksByUser(user.id);
      const total = tasks.length;
      const done = tasks.filter((t) => t.status === 'Done').length;
      const inProgress = tasks.filter((t) => t.status === 'InProgress').length;
      const todo = total - done - inProgress;
      const highPriorityBacklog = tasks.filter((t) => t.status !== 'Done' && t.priority >= 4).length;
      reports.push({
        userId: user.id,
        userName: user.name,
        email: user.email,
        totalTasks: total,
        doneTasks: done,
        inProgressTasks: inProgress,
        todoTasks: todo,
        highPriorityBacklog,
      });
    }
    return reports;
  }

  printReport(): void {
    const reports = this.generateUserReports();
    for (const report of reports) {
      const ratio = report.totalTasks === 0 ? '0/0' : `${report.doneTasks}/${report.totalTasks}`;
      console.log(`${report.userName} (${report.email}) - Done ${ratio} | High Priority Backlog: ${report.highPriorityBacklog}`);
    }
  }

  heavyComputation(limit = 5_000_000): number {
    return this.heavyCache.compute(limit);
  }
}
